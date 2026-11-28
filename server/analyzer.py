from __future__ import annotations

import math
import re
import subprocess
import uuid
from pathlib import Path
from typing import Any, Callable

import cv2
import numpy as np
from PIL import ExifTags, Image

from .config import (
    FFMPEG_EXE,
    PROCESSED_DIR,
    PROVIDER_ATTRIBUTION_KEYWORDS,
    PROVENANCE_SIGNATURES,
)


def _clamp(val: float, low: float, high: float) -> float:
    return max(low, min(high, val))


def _scan_raw_provenance_bytes(file_path: Path) -> dict[str, Any]:
    """Scan file header/tail bytes for real C2PA/JUMBF/XMP/IPTC provenance signatures and provider names."""
    size = file_path.stat().st_size
    read_head = min(size, 512 * 1024)
    chunks: list[bytes] = []
    with open(file_path, "rb") as f:
        chunks.append(f.read(read_head))
        if size > read_head:
            tail_size = min(size - read_head, 256 * 1024)
            f.seek(size - tail_size)
            chunks.append(f.read(tail_size))
    blob = b"".join(chunks)
    blob_lower = blob.lower()

    matched_signatures = [
        sig.decode("ascii", errors="ignore")
        for sig in PROVENANCE_SIGNATURES
        if sig.lower() in blob_lower
    ]
    matched_providers = [
        kw for kw in PROVIDER_ATTRIBUTION_KEYWORDS if kw.encode("utf-8") in blob_lower
    ]
    return {
        "matched_signatures": sorted(set(matched_signatures)),
        "matched_providers": sorted(set(matched_providers)),
    }


def extract_image_metadata(file_path: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    """Extract real image dimensions, format, EXIF, PNG text chunks, and provenance signals."""
    with Image.open(file_path) as img:
        width, height = img.size
        fmt = (img.format or file_path.suffix.lstrip(".")).upper()
        mode = img.mode
        has_icc = "icc_profile" in img.info and bool(img.info.get("icc_profile"))

        exif_dict: dict[str, str] = {}
        try:
            raw_exif = img.getexif()
            if raw_exif:
                for tag_id, value in raw_exif.items():
                    tag_name = ExifTags.TAGS.get(tag_id, str(tag_id))
                    text_val = str(value).strip()
                    if text_val and len(text_val) <= 300:
                        exif_dict[tag_name] = text_val
        except Exception:
            pass

        text_chunks: dict[str, str] = {}
        for k, v in img.info.items():
            if k in ("icc_profile", "exif"):
                continue
            if isinstance(v, (str, int, float)):
                s = str(v).strip()
                if s:
                    text_chunks[str(k)] = s[:400]

    raw_scan = _scan_raw_provenance_bytes(file_path)
    combined_meta_text = " ".join(
        list(exif_dict.values()) + list(text_chunks.values())
    ).lower()

    provider_hits = sorted(
        set(raw_scan["matched_providers"])
        | {kw for kw in PROVIDER_ATTRIBUTION_KEYWORDS if kw in combined_meta_text}
    )
    provenance_markers = list(raw_scan["matched_signatures"])
    for key in ("Software", "Artist", "Copyright", "CreatorTool", "parameters", "prompt", "workflow"):
        if key in exif_dict:
            provenance_markers.append(f"EXIF:{key}={exif_dict[key][:80]}")
        if key in text_chunks:
            provenance_markers.append(f"Chunk:{key}={text_chunks[key][:80]}")

    has_provenance = bool(provenance_markers or provider_hits)
    metadata = {
        "width": width,
        "height": height,
        "aspect_ratio": round(width / height, 4) if height else 1.0,
        "format": fmt,
        "color_mode": mode,
        "has_icc_profile": has_icc,
        "exif": exif_dict,
        "text_chunks": text_chunks,
    }
    provenance = {
        "has_provenance_metadata": has_provenance,
        "has_c2pa_or_xmp": any(
            s in raw_scan["matched_signatures"]
            for s in ("c2pa", "jumb", "jumbf", "digitalSourceType", "trainedAlgorithmicMedia", "com.adobe.xmp")
        ),
        "provider_signals": provider_hits,
        "markers": provenance_markers,
        "authenticity_status": (
            "Provenance / Attribution Metadata Detected (Preserved)"
            if has_provenance
            else "No Embedded Provenance Metadata Found"
        ),
    }
    return metadata, provenance


def _iou(a: dict[str, float], b: dict[str, float]) -> float:
    ax1, ay1, ax2, ay2 = a["x"], a["y"], a["x"] + a["width"], a["y"] + a["height"]
    bx1, by1, bx2, by2 = b["x"], b["y"], b["x"] + b["width"], b["y"] + b["height"]
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    iw, ih = max(0.0, ix2 - ix1), max(0.0, iy2 - iy1)
    inter = iw * ih
    if inter <= 0:
        return 0.0
    area_a = a["width"] * a["height"]
    area_b = b["width"] * b["height"]
    union = area_a + area_b - inter
    return inter / union if union > 0 else 0.0


def _merge_candidates(candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not candidates:
        return []
    ordered = sorted(candidates, key=lambda c: c["confidence"], reverse=True)
    merged: list[dict[str, Any]] = []
    for cand in ordered:
        matched = False
        for existing in merged:
            if _iou(existing["bbox"], cand["bbox"]) > 0.35:
                # Expand existing box slightly and keep higher confidence
                ex1 = min(existing["bbox"]["x"], cand["bbox"]["x"])
                ey1 = min(existing["bbox"]["y"], cand["bbox"]["y"])
                ex2 = max(
                    existing["bbox"]["x"] + existing["bbox"]["width"],
                    cand["bbox"]["x"] + cand["bbox"]["width"],
                )
                ey2 = max(
                    existing["bbox"]["y"] + existing["bbox"]["height"],
                    cand["bbox"]["y"] + cand["bbox"]["height"],
                )
                existing["bbox"] = {
                    "x": round(ex1, 4),
                    "y": round(ey1, 4),
                    "width": round(ex2 - ex1, 4),
                    "height": round(ey2 - ey1, 4),
                }
                existing["confidence"] = round(max(existing["confidence"], cand["confidence"]), 3)
                matched = True
                break
        if not matched:
            merged.append(cand)
    return merged


def _zone_name(nx: float, ny: float, nw: float, nh: float) -> str:
    cx = nx + nw / 2.0
    cy = ny + nh / 2.0
    vert = "top" if cy < 0.33 else ("bottom" if cy > 0.67 else "middle")
    horiz = "left" if cx < 0.33 else ("right" if cx > 0.67 else "center")
    return f"{vert}-{horiz}"


def _classify_detection(
    zone: str,
    method: str,
    provenance: dict[str, Any],
    aspect_ratio: float,
    area_ratio: float,
) -> tuple[str, bool, str, str]:
    """
    Classify a real CV-detected region into one of:
    - provider_attribution (locked)
    - provenance_marker (locked)
    - user_editable_overlay (authorized)
    """
    has_provider = bool(provenance.get("provider_signals"))
    has_c2pa = bool(provenance.get("has_c2pa_or_xmp"))
    is_corner = zone in ("bottom-right", "bottom-left", "top-right", "top-left")

    if method == "cv_periodic_grid":
        return (
            "provider_attribution",
            True,
            "Tiled / Repeating Provider Watermark Pattern",
            "Locked: repeating provider attribution grid cannot be removed or bypassed.",
        )

    if has_c2pa and is_corner and area_ratio < 0.04:
        return (
            "provenance_marker",
            True,
            "Authenticity / AI Provenance Badge",
            "Locked: provenance marker linked to embedded C2PA/XMP credentials.",
        )

    if has_provider and is_corner:
        providers = ", ".join(p.title() for p in provenance["provider_signals"][:2])
        return (
            "provider_attribution",
            True,
            f"Provider Attribution Overlay ({providers})",
            "Locked: provider attribution detected in metadata and corner zone; preserved per policy.",
        )

    if method == "cv_temporal_static_mask":
        return (
            "user_editable_overlay",
            False,
            f"Persistent Static Overlay ({zone})",
            "Authorized: persistent static region across video frames; verify ownership before cleanup.",
        )

    label_hint = "Draft Text / Overlay Banner" if aspect_ratio > 2.4 else "Localized Edge Overlay"
    return (
        "user_editable_overlay",
        False,
        f"{label_hint} ({zone})",
        "Authorized: user-editable overlay candidate (non-protected); toggle to include in authorized cleanup.",
    )


def detect_cv_overlays_in_bgr(
    bgr: np.ndarray,
    provenance: dict[str, Any],
    sensitivity: str = "balanced",
) -> list[dict[str, Any]]:
    """
    Real OpenCV multi-pass overlay/watermark candidate detection:
    1. Perimeter & corner morphological stroke clustering (Sobel + Otsu/Adaptive + Morph Close)
    2. Semi-transparent luminance residual vs median background estimate
    3. Periodic / tiled interior grid residual check
    Returns real bounding boxes & measured confidence scores (no dummy/simulated boxes).
    """
    orig_h, orig_w = bgr.shape[:2]
    if orig_h < 32 or orig_w < 32:
        return []

    # Normalize working resolution for deterministic speed & consistent morphology kernels
    max_dim = 960
    scale = min(1.0, max_dim / max(orig_h, orig_w))
    work_w = max(32, int(round(orig_w * scale)))
    work_h = max(32, int(round(orig_h * scale)))
    work = cv2.resize(bgr, (work_w, work_h), interpolation=cv2.INTER_AREA) if scale < 1.0 else bgr

    gray = cv2.cvtColor(work, cv2.COLOR_BGR2GRAY)
    gray_f = gray.astype(np.float32)

    # Sensitivity thresholds
    if sensitivity == "conservative":
        edge_pct = 91
        min_conf = 0.56
        res_thresh_mult = 2.6
    elif sensitivity == "high":
        edge_pct = 83
        min_conf = 0.40
        res_thresh_mult = 1.9
    else:  # balanced
        edge_pct = 87
        min_conf = 0.48
        res_thresh_mult = 2.2

    candidates: list[dict[str, Any]] = []

    # --- Pass 1: Corner & Perimeter Stroke Density via Sobel + Morphological Close ---
    gx = cv2.Sobel(gray_f, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray_f, cv2.CV_32F, 0, 1, ksize=3)
    grad_mag = cv2.magnitude(gx, gy)

    # Perimeter mask: outer 22% bands (where logos, timestamps, watermarks commonly sit)
    perim_mask = np.zeros((work_h, work_w), dtype=np.uint8)
    band_x = max(16, int(work_w * 0.24))
    band_y = max(16, int(work_h * 0.22))
    perim_mask[:band_y, :] = 255
    perim_mask[work_h - band_y :, :] = 255
    perim_mask[:, :band_x] = 255
    perim_mask[:, work_w - band_x :] = 255

    thresh_val = max(22.0, float(np.percentile(grad_mag, edge_pct)))
    strong_edges = ((grad_mag > thresh_val) & (perim_mask > 0)).astype(np.uint8) * 255

    # Horizontal text/logo stroke grouping
    kw = max(7, int(work_w * 0.022) | 1)
    kh = max(3, int(work_h * 0.010) | 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (kw, kh))
    closed = cv2.morphologyEx(strong_edges, cv2.MORPH_CLOSE, kernel)
    closed = cv2.dilate(closed, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)), iterations=1)

    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    img_area = float(work_w * work_h)

    for cnt in contours:
        x, y, w, h = cv2.boundingRect(cnt)
        box_area = w * h
        area_ratio = box_area / img_area
        if w < 14 or h < 8 or area_ratio < 0.0005 or area_ratio > 0.18:
            continue
        # Reject huge thin edge borders along the exact image boundary
        if (w > work_w * 0.85 and h < 12) or (h > work_h * 0.85 and w < 12):
            continue

        roi_edges = strong_edges[y : y + h, x : x + w]
        roi_grad = grad_mag[y : y + h, x : x + w]
        edge_density = float(np.count_nonzero(roi_edges)) / float(box_area)
        mean_grad = float(np.mean(roi_grad))

        # Check contrast uniformity inside box vs immediate surround
        pad = 6
        sy1, sy2 = max(0, y - pad), min(work_h, y + h + pad)
        sx1, sx2 = max(0, x - pad), min(work_w, x + w + pad)
        surround_grad = float(np.mean(grad_mag[sy1:sy2, sx1:sx2]))
        isolation = mean_grad / max(4.0, surround_grad)

        if edge_density < 0.08:
            continue

        conf = _clamp(
            0.34 + min(0.32, edge_density * 0.75) + min(0.22, (isolation - 0.8) * 0.25) + min(0.10, mean_grad / 160.0),
            0.30,
            0.94,
        )
        if conf < min_conf:
            continue

        nx, ny, nw, nh = x / work_w, y / work_h, w / work_w, h / work_h
        zone = _zone_name(nx, ny, nw, nh)
        cls, locked, label, reason = _classify_detection(
            zone, "cv_corner_morphology", provenance, w / max(1.0, h), area_ratio
        )
        candidates.append(
            {
                "id": f"reg_{uuid.uuid4().hex[:8]}",
                "classification": cls,
                "locked": locked,
                "editable": not locked,
                "label": label,
                "reason": reason,
                "confidence": round(conf, 3),
                "detection_method": "cv_corner_morphology",
                "zone": zone,
                "bbox": {
                    "x": round(nx, 4),
                    "y": round(ny, 4),
                    "width": round(nw, 4),
                    "height": round(nh, 4),
                },
                "pixel_bbox": {
                    "x": int(round(nx * orig_w)),
                    "y": int(round(ny * orig_h)),
                    "width": max(2, int(round(nw * orig_w))),
                    "height": max(2, int(round(nh * orig_h))),
                },
            }
        )

    # --- Pass 2: Luminance Residual (Semi-transparent watermark signature in margins/lower-third) ---
    blur_bg = cv2.GaussianBlur(gray_f, (25, 25), 0)
    residual = np.abs(gray_f - blur_bg)
    res_std = float(np.std(residual)) + 1e-5
    res_bin = ((residual > res_std * res_thresh_mult) & (perim_mask > 0)).astype(np.uint8) * 255
    res_closed = cv2.morphologyEx(res_bin, cv2.MORPH_CLOSE, kernel)
    res_contours, _ = cv2.findContours(res_closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    for cnt in res_contours:
        x, y, w, h = cv2.boundingRect(cnt)
        box_area = w * h
        area_ratio = box_area / img_area
        if w < 18 or h < 10 or area_ratio < 0.0008 or area_ratio > 0.16:
            continue
        roi_res = residual[y : y + h, x : x + w]
        snr = float(np.mean(roi_res)) / res_std
        fill_ratio = float(np.count_nonzero(res_bin[y : y + h, x : x + w])) / float(box_area)
        if fill_ratio < 0.10 or snr < 1.35:
            continue
        conf = _clamp(0.32 + min(0.35, (snr - 1.0) * 0.22) + min(0.25, fill_ratio * 0.65), 0.35, 0.92)
        if conf < min_conf:
            continue

        nx, ny, nw, nh = x / work_w, y / work_h, w / work_w, h / work_h
        zone = _zone_name(nx, ny, nw, nh)
        cls, locked, label, reason = _classify_detection(
            zone, "cv_contrast_residual", provenance, w / max(1.0, h), area_ratio
        )
        candidates.append(
            {
                "id": f"reg_{uuid.uuid4().hex[:8]}",
                "classification": cls,
                "locked": locked,
                "editable": not locked,
                "label": label,
                "reason": reason,
                "confidence": round(conf, 3),
                "detection_method": "cv_contrast_residual",
                "zone": zone,
                "bbox": {
                    "x": round(nx, 4),
                    "y": round(ny, 4),
                    "width": round(nw, 4),
                    "height": round(nh, 4),
                },
                "pixel_bbox": {
                    "x": int(round(nx * orig_w)),
                    "y": int(round(ny * orig_h)),
                    "width": max(2, int(round(nw * orig_w))),
                    "height": max(2, int(round(nh * orig_h))),
                },
            }
        )

    # --- Pass 3: Interior Periodic / Tiled Watermark Grid Check ---
    # Check if high-pass luminance residual has strong repeating grid symmetry across 4 quadrants
    hp = gray_f - cv2.GaussianBlur(gray_f, (15, 15), 0)
    cy, cx = work_h // 2, work_w // 2
    qh, qw = max(16, int(work_h * 0.35)), max(16, int(work_w * 0.35))
    q1 = hp[cy - qh : cy, cx - qw : cx]
    q2 = hp[cy - qh : cy, cx : cx + qw]
    q3 = hp[cy : cy + qh, cx - qw : cx]
    q4 = hp[cy : cy + qh, cx : cx + qw]
    if q1.shape == q2.shape == q3.shape == q4.shape and q1.size > 0:
        def _norm_corr(a: np.ndarray, b: np.ndarray) -> float:
            sa, sb = float(np.std(a)), float(np.std(b))
            if sa < 1.5 or sb < 1.5:
                return 0.0
            return float(np.mean(((a - np.mean(a)) / sa) * ((b - np.mean(b)) / sb)))

        grid_corr = max(
            abs(_norm_corr(q1, q2)),
            abs(_norm_corr(q1, q3)),
            abs(_norm_corr(q1, q4)),
            abs(_norm_corr(q2, q4)),
        )
        # Only flag if strong repeating interior pattern correlates across quadrants AND metadata hints provider
        if grid_corr > 0.36 and provenance.get("provider_signals"):
            cls, locked, label, reason = _classify_detection(
                "center", "cv_periodic_grid", provenance, 1.0, 0.49
            )
            candidates.append(
                {
                    "id": f"reg_{uuid.uuid4().hex[:8]}",
                    "classification": cls,
                    "locked": locked,
                    "editable": not locked,
                    "label": label,
                    "reason": reason,
                    "confidence": round(_clamp(0.55 + grid_corr * 0.4, 0.55, 0.95), 3),
                    "detection_method": "cv_periodic_grid",
                    "zone": "interior-grid",
                    "bbox": {"x": 0.15, "y": 0.15, "width": 0.70, "height": 0.70},
                    "pixel_bbox": {
                        "x": int(round(0.15 * orig_w)),
                        "y": int(round(0.15 * orig_h)),
                        "width": int(round(0.70 * orig_w)),
                        "height": int(round(0.70 * orig_h)),
                    },
                }
            )

    merged = _merge_candidates(candidates)
    # Keep top 8 strongest non-redundant regions
    return merged[:8]


def analyze_image_file(
    file_path: Path,
    sensitivity: str = "balanced",
    progress_cb: Callable[[int], None] | None = None,
) -> dict[str, Any]:
    if progress_cb:
        progress_cb(15)
    metadata, provenance = extract_image_metadata(file_path)
    if progress_cb:
        progress_cb(45)

    bgr = cv2.imread(str(file_path), cv2.IMREAD_COLOR)
    if bgr is None:
        # Fallback via Pillow for exotic webp/png variants
        with Image.open(file_path) as pil_img:
            rgb = pil_img.convert("RGB")
            bgr = cv2.cvtColor(np.array(rgb), cv2.COLOR_RGB2BGR)

    if progress_cb:
        progress_cb(70)
    detections = detect_cv_overlays_in_bgr(bgr, provenance, sensitivity=sensitivity)
    if progress_cb:
        progress_cb(100)

    return {
        "metadata": metadata,
        "provenance": provenance,
        "detections": detections,
        "frames": [],
    }


def _probe_video_streams(file_path: Path) -> dict[str, Any]:
    """Probe real codec/audio/container metadata by parsing ffmpeg -i stderr."""
    info: dict[str, Any] = {
        "video_codec": "unknown",
        "audio_codec": None,
        "has_audio": False,
        "container_tags": {},
    }
    try:
        proc = subprocess.run(
            [FFMPEG_EXE, "-hide_banner", "-i", str(file_path)],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=20,
        )
        stderr = proc.stderr or ""
        v_match = re.search(r"Stream #\d+:\d+.*?Video:\s*([^,\s(]+)", stderr)
        if v_match:
            info["video_codec"] = v_match.group(1)
        a_match = re.search(r"Stream #\d+:\d+.*?Audio:\s*([^,\s(]+)", stderr)
        if a_match:
            info["has_audio"] = True
            info["audio_codec"] = a_match.group(1)

        # Extract common container metadata tags (encoder, creation_time, comment)
        for tag in ("encoder", "creation_time", "comment", "artist", "copyright"):
            t_match = re.search(rf"^\s*{tag}\s*:\s*(.+)$", stderr, flags=re.IGNORECASE | re.MULTILINE)
            if t_match:
                info["container_tags"][tag] = t_match.group(1).strip()[:200]
    except Exception:
        pass
    return info


def analyze_video_file(
    item_id: str,
    file_path: Path,
    sensitivity: str = "balanced",
    progress_cb: Callable[[int], None] | None = None,
) -> dict[str, Any]:
    """
    Real video analysis:
    1. Probes resolution, FPS, frame_count, duration, codecs, container tags, and raw provenance bytes.
    2. Extracts 6 representative keyframes to processed/<id>/frames/.
    3. Computes temporal static-overlay persistence across extracted frames + corner morphology.
    """
    if progress_cb:
        progress_cb(10)

    cap = cv2.VideoCapture(str(file_path))
    if not cap.isOpened():
        raise RuntimeError("Unable to open video stream with OpenCV.")

    try:
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        fps = float(cap.get(cv2.CAP_PROP_FPS)) or 24.0
        frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        duration = round(frame_count / fps, 3) if frame_count > 0 and fps > 0 else 0.0

        stream_info = _probe_video_streams(file_path)
        raw_scan = _scan_raw_provenance_bytes(file_path)
        tag_text = " ".join(stream_info["container_tags"].values()).lower()
        provider_hits = sorted(
            set(raw_scan["matched_providers"])
            | {kw for kw in PROVIDER_ATTRIBUTION_KEYWORDS if kw in tag_text}
        )
        markers = list(raw_scan["matched_signatures"]) + [
            f"Tag:{k}={v}" for k, v in stream_info["container_tags"].items()
        ]
        has_provenance = bool(markers or provider_hits)
        provenance = {
            "has_provenance_metadata": has_provenance,
            "has_c2pa_or_xmp": any(
                s in raw_scan["matched_signatures"]
                for s in ("c2pa", "jumb", "jumbf", "digitalSourceType", "trainedAlgorithmicMedia")
            ),
            "provider_signals": provider_hits,
            "markers": markers,
            "authenticity_status": (
                "Video Provenance / Stream Tags Detected (Preserved)"
                if has_provenance
                else "No Embedded Video Provenance Tags Found"
            ),
        }

        if progress_cb:
            progress_cb(30)

        frames_dir = PROCESSED_DIR / item_id / "frames"
        frames_dir.mkdir(parents=True, exist_ok=True)

        sample_ratios = [0.05, 0.22, 0.40, 0.58, 0.76, 0.92]
        sampled_bgrs: list[np.ndarray] = []
        frames_meta: list[dict[str, Any]] = []

        total_frames = max(1, frame_count)
        for idx, ratio in enumerate(sample_ratios):
            target_idx = min(total_frames - 1, max(0, int(round(total_frames * ratio))))
            cap.set(cv2.CAP_PROP_POS_FRAMES, target_idx)
            ok, frame = cap.read()
            if not ok or frame is None:
                continue
            if width == 0 or height == 0:
                height, width = frame.shape[:2]
            ts = round(target_idx / fps, 3) if fps > 0 else 0.0
            frame_filename = f"frame_{idx}.jpg"
            frame_path = frames_dir / frame_filename
            cv2.imwrite(str(frame_path), frame, [cv2.IMWRITE_JPEG_QUALITY, 88])
            sampled_bgrs.append(frame)
            frames_meta.append(
                {
                    "index": idx,
                    "frame_number": target_idx,
                    "timestamp": ts,
                    "filename": frame_filename,
                }
            )
    finally:
        cap.release()

    if not sampled_bgrs:
        raise RuntimeError("Could not decode any frames from the uploaded video.")

    if progress_cb:
        progress_cb(65)

    # Temporal persistence analysis across extracted keyframes
    detections: list[dict[str, Any]] = []
    if len(sampled_bgrs) >= 2:
        max_dim = 640
        scale = min(1.0, max_dim / max(width, height))
        sw = max(32, int(round(width * scale)))
        sh = max(32, int(round(height * scale)))
        stack = np.stack(
            [cv2.resize(f, (sw, sh), interpolation=cv2.INTER_AREA).astype(np.float32) for f in sampled_bgrs],
            axis=0,
        )
        gray_stack = np.mean(stack, axis=3)
        scene_motion = float(np.mean(np.std(gray_stack, axis=0)))
        median_gray = np.median(gray_stack, axis=0)
        temporal_std = np.std(gray_stack, axis=0)

        gx = cv2.Sobel(median_gray, cv2.CV_32F, 1, 0, ksize=3)
        gy = cv2.Sobel(median_gray, cv2.CV_32F, 0, 1, ksize=3)
        med_grad = cv2.magnitude(gx, gy)

        # Static persistent edges across changing frames: strong gradient in median AND low temporal std
        if scene_motion > 4.5:
            grad_thresh = max(20.0, float(np.percentile(med_grad, 88)))
            std_thresh = max(3.5, scene_motion * 0.45)
            static_edge_mask = ((med_grad > grad_thresh) & (temporal_std < std_thresh)).astype(np.uint8) * 255
            kw = max(7, int(sw * 0.025) | 1)
            kh = max(3, int(sh * 0.012) | 1)
            closed = cv2.morphologyEx(
                static_edge_mask,
                cv2.MORPH_CLOSE,
                cv2.getStructuringElement(cv2.MORPH_RECT, (kw, kh)),
            )
            contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            area_total = float(sw * sh)
            for cnt in contours:
                x, y, w, h = cv2.boundingRect(cnt)
                area_ratio = (w * h) / area_total
                if w < 14 or h < 8 or area_ratio < 0.0007 or area_ratio > 0.16:
                    continue
                roi_std = float(np.mean(temporal_std[y : y + h, x : x + w]))
                roi_grad = float(np.mean(med_grad[y : y + h, x : x + w]))
                persistence = _clamp(1.0 - (roi_std / max(1.0, scene_motion * 1.3)), 0.0, 1.0)
                conf = _clamp(0.38 + persistence * 0.42 + min(0.15, roi_grad / 180.0), 0.40, 0.96)
                nx, ny, nw, nh = x / sw, y / sh, w / sw, h / sh
                zone = _zone_name(nx, ny, nw, nh)
                cls, locked, label, reason = _classify_detection(
                    zone, "cv_temporal_static_mask", provenance, w / max(1.0, h), area_ratio
                )
                detections.append(
                    {
                        "id": f"reg_{uuid.uuid4().hex[:8]}",
                        "classification": cls,
                        "locked": locked,
                        "editable": not locked,
                        "label": label,
                        "reason": reason,
                        "confidence": round(conf, 3),
                        "detection_method": "cv_temporal_static_mask",
                        "zone": zone,
                        "bbox": {
                            "x": round(nx, 4),
                            "y": round(ny, 4),
                            "width": round(nw, 4),
                            "height": round(nh, 4),
                        },
                        "pixel_bbox": {
                            "x": int(round(nx * width)),
                            "y": int(round(ny * height)),
                            "width": max(2, int(round(nw * width))),
                            "height": max(2, int(round(nh * height))),
                        },
                    }
                )

    # Also inspect representative middle frame for corner overlays if temporal yielded few
    mid_frame = sampled_bgrs[len(sampled_bgrs) // 2]
    spatial_dets = detect_cv_overlays_in_bgr(mid_frame, provenance, sensitivity=sensitivity)
    detections = _merge_candidates(detections + spatial_dets)[:8]

    if progress_cb:
        progress_cb(100)

    metadata = {
        "width": width,
        "height": height,
        "aspect_ratio": round(width / height, 4) if height else 1.0,
        "fps": round(fps, 3),
        "frame_count": frame_count,
        "duration": duration,
        "format": file_path.suffix.lstrip(".").upper(),
        "video_codec": stream_info["video_codec"],
        "audio_codec": stream_info["audio_codec"],
        "has_audio": stream_info["has_audio"],
        "container_tags": stream_info["container_tags"],
    }
    return {
        "metadata": metadata,
        "provenance": provenance,
        "detections": detections,
        "frames": frames_meta,
    }
