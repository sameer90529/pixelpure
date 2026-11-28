from __future__ import annotations

import math
import subprocess
import time
from pathlib import Path
from typing import Any, Callable

import cv2
import numpy as np
from PIL import Image, ImageEnhance, PngImagePlugin

from .config import FFMPEG_EXE, PROCESSED_DIR


def _filter_authorized_regions(
    detections: list[dict[str, Any]],
    selected_ids: list[str],
) -> tuple[list[dict[str, Any]], list[str]]:
    """
    Strictly enforce provenance & attribution policy on server side:
    Never process regions classified as provider_attribution or provenance_marker.
    """
    selected_set = set(selected_ids)
    authorized: list[dict[str, Any]] = []
    skipped_locked: list[str] = []

    for det in detections:
        if det["id"] not in selected_set:
            continue
        if det.get("locked") or det.get("classification") in ("provider_attribution", "provenance_marker"):
            skipped_locked.append(det["id"])
            continue
        authorized.append(det)
    return authorized, skipped_locked


def _clamp_bbox_pixels(bbox: dict[str, float], w: int, h: int) -> tuple[int, int, int, int]:
    x = max(0, min(w - 2, int(round(bbox["x"] * w))))
    y = max(0, min(h - 2, int(round(bbox["y"] * h))))
    bw = max(2, min(w - x, int(round(bbox["width"] * w))))
    bh = max(2, min(h - y, int(round(bbox["height"] * h))))
    return x, y, bw, bh


def _validate_safe_crop(
    safe_crop: dict[str, Any] | None,
    detections: list[dict[str, Any]],
    w: int,
    h: int,
) -> tuple[int, int, int, int] | None:
    if not safe_crop:
        return None
    cx = max(0.0, min(0.9, float(safe_crop.get("x", 0.0))))
    cy = max(0.0, min(0.9, float(safe_crop.get("y", 0.0))))
    cw = max(0.1, min(1.0 - cx, float(safe_crop.get("width", 1.0))))
    ch = max(0.1, min(1.0 - cy, float(safe_crop.get("height", 1.0))))

    # Ensure safe crop does not strip out locked provider attribution or provenance badges
    for det in detections:
        if det.get("locked") or det.get("classification") in ("provider_attribution", "provenance_marker"):
            b = det["bbox"]
            dx1, dy1 = b["x"], b["y"]
            dx2, dy2 = dx1 + b["width"], dy1 + b["height"]
            if dx1 < cx or dy1 < cy or dx2 > (cx + cw) or dy2 > (cy + ch):
                raise ValueError(
                    "Crop boundary rejected by policy: crop would remove a protected provider attribution or provenance region."
                )

    px = int(round(cx * w))
    py = int(round(cy * h))
    pw = max(16, int(round(cw * w)))
    ph = max(16, int(round(ch * h)))
    return px, py, min(w - px, pw), min(h - py, ph)


def process_image_file(
    item: dict[str, Any],
    src_path: Path,
    edit_config: dict[str, Any],
    preserve_metadata: bool = True,
    progress_cb: Callable[[int], None] | None = None,
) -> dict[str, Any]:
    if progress_cb:
        progress_cb(10)

    out_dir = PROCESSED_DIR / item["id"]
    out_dir.mkdir(parents=True, exist_ok=True)
    ext = src_path.suffix.lower()
    if ext not in (".png", ".jpg", ".jpeg", ".webp"):
        ext = ".png"
    clean_stem = Path(item.get("filename") or src_path.stem).stem
    out_filename = f"refined_{clean_stem}{ext}"
    out_path = out_dir / out_filename

    # Read original Pillow metadata so we can preserve EXIF, ICC, and PNG text/provenance chunks
    orig_exif: bytes | None = None
    orig_icc: bytes | None = None
    orig_png_info: dict[str, Any] = {}
    with Image.open(src_path) as orig_pil:
        orig_exif = orig_pil.info.get("exif")
        orig_icc = orig_pil.info.get("icc_profile")
        orig_mode = orig_pil.mode
        if ext == ".png":
            for k, v in orig_pil.info.items():
                if isinstance(v, str):
                    orig_png_info[k] = v

    img_bgr = cv2.imread(str(src_path), cv2.IMREAD_UNCHANGED)
    if img_bgr is None:
        with Image.open(src_path) as pil_fallback:
            arr = np.array(pil_fallback.convert("RGB"))
            img_bgr = cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)

    has_alpha = img_bgr.ndim == 3 and img_bgr.shape[2] == 4
    alpha_channel = img_bgr[:, :, 3].copy() if has_alpha else None
    bgr = img_bgr[:, :, :3].copy() if img_bgr.ndim == 3 else cv2.cvtColor(img_bgr, cv2.COLOR_GRAY2BGR)
    h, w = bgr.shape[:2]

    authorized_regions, skipped_locked = _filter_authorized_regions(
        item.get("detections", []),
        edit_config.get("selected_region_ids", []),
    )
    cleanup_method = edit_config.get("cleanup_method", "inpaint_telea")
    feather_px = max(0, min(20, int(edit_config.get("feather_px", 4))))

    if progress_cb:
        progress_cb(35)

    # 1. Authorized Overlay Cleanup (only on approved non-locked regions)
    if authorized_regions and cleanup_method != "none":
        mask = np.zeros((h, w), dtype=np.uint8)
        for reg in authorized_regions:
            rx, ry, rw, rh = _clamp_bbox_pixels(reg["bbox"], w, h)
            pad = min(4, max(1, feather_px // 2))
            x1, y1 = max(0, rx - pad), max(0, ry - pad)
            x2, y2 = min(w, rx + rw + pad), min(h, ry + rh + pad)
            mask[y1:y2, x1:x2] = 255

        if cleanup_method == "soft_blur":
            ksize = max(15, (min(w, h) // 25) | 1)
            blurred = cv2.GaussianBlur(bgr, (ksize, ksize), 0)
            alpha_mask = cv2.GaussianBlur(mask.astype(np.float32) / 255.0, (feather_px * 2 + 1, feather_px * 2 + 1), 0)
            alpha_3 = alpha_mask[:, :, None]
            bgr = np.clip(blurred.astype(np.float32) * alpha_3 + bgr.astype(np.float32) * (1.0 - alpha_3), 0, 255).astype(np.uint8)
        else:
            flag = cv2.INPAINT_NS if cleanup_method == "inpaint_ns" else cv2.INPAINT_TELEA
            inpaint_radius = max(3, min(12, feather_px + 2))
            repaired = cv2.inpaint(bgr, mask, inpaint_radius, flag)
            if feather_px > 0:
                alpha_mask = cv2.GaussianBlur(mask.astype(np.float32) / 255.0, (feather_px * 2 + 1, feather_px * 2 + 1), 0)
                alpha_3 = alpha_mask[:, :, None]
                bgr = np.clip(repaired.astype(np.float32) * alpha_3 + bgr.astype(np.float32) * (1.0 - alpha_3), 0, 255).astype(np.uint8)
            else:
                bgr = repaired

    if progress_cb:
        progress_cb(60)

    # 2. Denoise (if requested)
    denoise_val = max(0, min(10, int(edit_config.get("denoise", 0))))
    if denoise_val > 0:
        bgr = cv2.fastNlMeansDenoisingColored(bgr, None, float(denoise_val * 0.9), float(denoise_val * 0.9), 7, 21)

    # 3. Safe Crop (validated not to cut protected attribution)
    crop_rect = _validate_safe_crop(edit_config.get("safe_crop"), item.get("detections", []), w, h)
    if crop_rect:
        px, py, pw, ph = crop_rect
        bgr = bgr[py : py + ph, px : px + pw]
        if alpha_channel is not None:
            alpha_channel = alpha_channel[py : py + ph, px : px + pw]

    if progress_cb:
        progress_cb(80)

    # 4. Exposure / Contrast / Sharpness via Pillow for crisp tonal preservation
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    if alpha_channel is not None and orig_mode == "RGBA":
        rgba = np.dstack([rgb, alpha_channel])
        pil_out = Image.fromarray(rgba, mode="RGBA")
    else:
        pil_out = Image.fromarray(rgb, mode="RGB")

    exposure = float(edit_config.get("exposure", 0))  # -50..+50
    if abs(exposure) > 0.1:
        brightness_factor = max(0.3, 1.0 + (exposure / 100.0))
        pil_out = ImageEnhance.Brightness(pil_out).enhance(brightness_factor)

    contrast = float(edit_config.get("contrast", 1.0))  # 0.5..1.5
    if abs(contrast - 1.0) > 0.01:
        pil_out = ImageEnhance.Contrast(pil_out).enhance(max(0.4, min(1.8, contrast)))

    sharpness = float(edit_config.get("sharpness", 0.0))  # 0..2.0
    if sharpness > 0.01:
        pil_out = ImageEnhance.Sharpness(pil_out).enhance(1.0 + min(2.0, sharpness))

    save_kwargs: dict[str, Any] = {}
    if preserve_metadata:
        if orig_icc:
            save_kwargs["icc_profile"] = orig_icc
        if orig_exif and ext in (".jpg", ".jpeg", ".webp"):
            save_kwargs["exif"] = orig_exif
        if ext == ".png":
            pnginfo = PngImagePlugin.PngInfo()
            for k, v in orig_png_info.items():
                pnginfo.add_text(k, v)
            pnginfo.add_text("PIXELPURE_AI_AuthorizedEdit", f"regions={len(authorized_regions)};preserved_provenance=true")
            save_kwargs["pnginfo"] = pnginfo

    if ext in (".jpg", ".jpeg"):
        if pil_out.mode == "RGBA":
            pil_out = pil_out.convert("RGB")
        save_kwargs["quality"] = 95
        save_kwargs["subsampling"] = 0
    elif ext == ".webp":
        save_kwargs["quality"] = 94

    pil_out.save(out_path, **save_kwargs)

    if progress_cb:
        progress_cb(100)

    notes = []
    if authorized_regions:
        notes.append(f"Applied {cleanup_method} to {len(authorized_regions)} authorized overlay region(s).")
    if skipped_locked:
        notes.append(f"Policy preserved {len(skipped_locked)} protected attribution/provenance region(s).")
    if preserve_metadata:
        notes.append("Original EXIF/ICC/PNG provenance metadata preserved.")

    return {
        "output_filename": out_filename,
        "output_path": str(out_path),
        "output_size_bytes": out_path.stat().st_size,
        "output_width": pil_out.width,
        "output_height": pil_out.height,
        "processing_notes": notes,
    }


def process_video_file(
    item: dict[str, Any],
    src_path: Path,
    edit_config: dict[str, Any],
    preserve_metadata: bool = True,
    preserve_audio: bool = True,
    preserve_fps: bool = True,
    progress_cb: Callable[[int], None] | None = None,
) -> dict[str, Any]:
    if progress_cb:
        progress_cb(5)

    meta = item.get("metadata", {})
    w = int(meta.get("width") or 1280)
    h = int(meta.get("height") or 720)
    duration = float(meta.get("duration") or 0.0)
    fps = float(meta.get("fps") or 24.0)

    out_dir = PROCESSED_DIR / item["id"]
    out_dir.mkdir(parents=True, exist_ok=True)
    ext = src_path.suffix.lower()
    if ext not in (".mp4", ".mov", ".webm"):
        ext = ".mp4"
    clean_stem = Path(item.get("filename") or src_path.stem).stem
    out_filename = f"refined_{clean_stem}{ext}"
    out_path = out_dir / out_filename

    authorized_regions, skipped_locked = _filter_authorized_regions(
        item.get("detections", []),
        edit_config.get("selected_region_ids", []),
    )
    cleanup_method = edit_config.get("cleanup_method", "inpaint_telea")

    vf_parts: list[str] = []

    # Build real FFmpeg filtergraph for authorized overlay regions
    if authorized_regions and cleanup_method != "none":
        if cleanup_method == "soft_blur":
            # Chain feathered boxblur overlays via filter_complex if soft_blur selected,
            # or use delogo for clean spatial interpolation
            for reg in authorized_regions:
                rx, ry, rw, rh = _clamp_bbox_pixels(reg["bbox"], w, h)
                # Ensure FFmpeg delogo bounds stay strictly inside 1..(dim-2)
                rx = max(1, min(w - 4, rx))
                ry = max(1, min(h - 4, ry))
                rw = max(2, min(w - rx - 1, rw))
                rh = max(2, min(h - ry - 1, rh))
                vf_parts.append(f"delogo=x={rx}:y={ry}:w={rw}:h={rh}")
        else:
            for reg in authorized_regions:
                rx, ry, rw, rh = _clamp_bbox_pixels(reg["bbox"], w, h)
                rx = max(1, min(w - 4, rx))
                ry = max(1, min(h - 4, ry))
                rw = max(2, min(w - rx - 1, rw))
                rh = max(2, min(h - ry - 1, rh))
                vf_parts.append(f"delogo=x={rx}:y={ry}:w={rw}:h={rh}")

    # Authorized exposure / contrast / sharpness
    exposure = float(edit_config.get("exposure", 0))
    contrast = float(edit_config.get("contrast", 1.0))
    if abs(exposure) > 0.1 or abs(contrast - 1.0) > 0.01:
        brightness = max(-0.5, min(0.5, exposure / 100.0))
        c_val = max(0.5, min(1.8, contrast))
        vf_parts.append(f"eq=brightness={brightness:.3f}:contrast={c_val:.3f}")

    sharpness = float(edit_config.get("sharpness", 0.0))
    if sharpness > 0.05:
        luma_amount = min(1.5, sharpness * 0.75)
        vf_parts.append(f"unsharp=5:5:{luma_amount:.2f}:5:5:0.0")

    cmd: list[str] = [FFMPEG_EXE, "-y", "-hide_banner", "-i", str(src_path)]

    if vf_parts:
        cmd.extend(["-vf", ",".join(vf_parts)])

    if preserve_metadata:
        cmd.extend(["-map_metadata", "0"])

    if preserve_fps and fps > 0:
        cmd.extend(["-r", f"{fps:.3f}"])

    if ext == ".webm":
        cmd.extend(["-c:v", "libvpx-vp9", "-crf", "24", "-b:v", "0"])
        if preserve_audio and meta.get("has_audio"):
            cmd.extend(["-c:a", "libopus"])
        else:
            cmd.extend(["-an"])
    else:
        cmd.extend(["-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart"])
        if preserve_audio and meta.get("has_audio"):
            # Copy audio stream directly if compatible, otherwise encode AAC
            acodec = str(meta.get("audio_codec") or "").lower()
            if acodec in ("aac", "mp3", "alac"):
                cmd.extend(["-c:a", "copy"])
            else:
                cmd.extend(["-c:a", "aac", "-b:a", "192k"])
        elif not meta.get("has_audio"):
            cmd.extend(["-an"])

    cmd.extend(["-progress", "pipe:1", "-nostats", str(out_path)])

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1,
    )

    stderr_lines: list[str] = []
    if proc.stdout:
        for line in proc.stdout:
            line = line.strip()
            if line.startswith("out_time_us=") and duration > 0:
                try:
                    us = int(line.split("=", 1)[1])
                    pct = int(min(97, max(6, round((us / 1_000_000.0) / duration * 95.0) + 5)))
                    if progress_cb:
                        progress_cb(pct)
                except ValueError:
                    pass
            elif line == "progress=end" and progress_cb:
                progress_cb(99)

    ret = proc.wait()
    if proc.stderr:
        stderr_lines = proc.stderr.read().splitlines()

    if ret != 0 or not out_path.exists():
        tail = "\n".join(stderr_lines[-8:])
        raise RuntimeError(f"FFmpeg processing failed (exit {ret}): {tail}")

    if progress_cb:
        progress_cb(100)

    notes = []
    if authorized_regions:
        notes.append(f"Applied FFmpeg delogo to {len(authorized_regions)} authorized overlay region(s).")
    if skipped_locked:
        notes.append(f"Policy preserved {len(skipped_locked)} protected attribution/provenance region(s).")
    notes.append(f"Preserved {w}x{h} @ {fps:.2f}fps" + (" + original audio stream" if preserve_audio and meta.get("has_audio") else "") + ".")

    return {
        "output_filename": out_filename,
        "output_path": str(out_path),
        "output_size_bytes": out_path.stat().st_size,
        "output_width": w,
        "output_height": h,
        "processing_notes": notes,
    }


def extract_video_frame_at_time(src_path: Path, timestamp_sec: float, out_path: Path) -> Path:
    """Extract an exact frame at timestamp_sec as PNG/JPG."""
    cap = cv2.VideoCapture(str(src_path))
    if not cap.isOpened():
        raise RuntimeError("Could not open video for frame extraction.")
    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS)) or 24.0
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
        target_frame = max(0, min(max(0, total_frames - 1), int(round(timestamp_sec * fps))))
        cap.set(cv2.CAP_PROP_POS_FRAMES, target_frame)
        ok, frame = cap.read()
        if not ok or frame is None:
            raise RuntimeError(f"Failed to read frame at {timestamp_sec:.2f}s.")
        out_path.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(out_path), frame)
        return out_path
    finally:
        cap.release()
