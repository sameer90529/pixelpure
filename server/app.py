from __future__ import annotations

import io
import os
import shutil
import time
import uuid
import zipfile
from pathlib import Path
from typing import Any

import cv2
from flask import Flask, Response, jsonify, request, send_file, send_from_directory
from flask_cors import CORS
from werkzeug.utils import secure_filename

from .config import (
    ALLOWED_EXTENSIONS,
    CLIENT_DIST_DIR,
    ENGINE_CAPABILITIES,
    FFMPEG_EXE,
    IMAGE_EXTENSIONS,
    PROCESSED_DIR,
    UPLOADS_DIR,
)
from .processor import extract_video_frame_at_time
from .queue_manager import queue_manager
from .store import DEFAULT_EDIT_CONFIG, store


def _public_item(item: dict[str, Any]) -> dict[str, Any]:
    """Strip internal filesystem paths before returning JSON to the client."""
    out = dict(item)
    out.pop("upload_path", None)
    out.pop("output_path", None)
    return out


def create_app() -> Flask:
    app = Flask(
        __name__,
        static_folder=str(CLIENT_DIST_DIR) if CLIENT_DIST_DIR.exists() else None,
        static_url_path="/",
    )
    app.config["MAX_CONTENT_LENGTH"] = 1024 * 1024 * 1024  # 1 GB local session cap
    CORS(app)

    @app.get("/api/health")
    def health() -> Response:
        return jsonify(
            {
                "status": "ok",
                "service": "PIXELPURE AI Flask Backend",
                "opencv_version": cv2.__version__,
                "ffmpeg_available": Path(FFMPEG_EXE).exists(),
                "storage_mode": "local_temporary_no_db",
                "engine_capabilities": ENGINE_CAPABILITIES,
            }
        )

    @app.get("/api/state")
    def get_state() -> Response:
        items = [_public_item(it) for it in store.list_items()]
        return jsonify(
            {
                "items": items,
                "stats": store.get_queue_stats(),
                "settings": store.get_settings(),
                "engine_capabilities": ENGINE_CAPABILITIES,
            }
        )

    @app.post("/api/upload")
    def upload_media() -> tuple[Response, int]:
        uploaded_files = request.files.getlist("files")
        if not uploaded_files:
            return jsonify({"error": "No files provided in upload request."}), 400

        rel_paths = request.form.getlist("relative_paths")
        created_items: list[dict[str, Any]] = []
        rejected_files: list[dict[str, str]] = []

        for idx, storage in enumerate(uploaded_files):
            raw_name = storage.filename or f"media_{idx}"
            clean_name = secure_filename(Path(raw_name).name) or f"file_{idx}"
            ext = Path(clean_name).suffix.lower()

            if ext not in ALLOWED_EXTENSIONS:
                rejected_files.append(
                    {
                        "filename": raw_name,
                        "reason": f"Unsupported file format '{ext or 'unknown'}'. Supported: PNG, JPG, JPEG, WEBP, MP4, MOV, WEBM.",
                    }
                )
                continue

            item_id = uuid.uuid4().hex[:12]
            rel_path = rel_paths[idx] if idx < len(rel_paths) and rel_paths[idx] else clean_name
            save_path = UPLOADS_DIR / f"{item_id}_{clean_name}"
            storage.save(save_path)
            size_bytes = save_path.stat().st_size

            if size_bytes == 0:
                save_path.unlink(missing_ok=True)
                rejected_files.append({"filename": raw_name, "reason": "Uploaded file is empty (0 bytes)."})
                continue

            media_type = "image" if ext in IMAGE_EXTENSIONS else "video"
            now = time.time()
            item = {
                "id": item_id,
                "filename": clean_name,
                "relative_path": rel_path,
                "media_type": media_type,
                "format": ext.lstrip(".").upper(),
                "size_bytes": size_bytes,
                "status": "Uploaded",
                "analysis_progress": 0,
                "process_progress": 0,
                "error": None,
                "last_failed_stage": None,
                "created_at": now,
                "updated_at": now,
                "upload_path": str(save_path),
                "output_filename": None,
                "output_path": None,
                "output_size_bytes": None,
                "output_width": None,
                "output_height": None,
                "processing_notes": [],
                "metadata": {},
                "provenance": {},
                "detections": [],
                "frames": [],
                "edit_config": dict(DEFAULT_EDIT_CONFIG),
                "engine_capabilities": ENGINE_CAPABILITIES,
            }
            stored = store.add_item(item)
            created_items.append(_public_item(stored))
            queue_manager.enqueue_analysis(item_id)

        if not created_items and rejected_files:
            return (
                jsonify(
                    {
                        "error": rejected_files[0]["reason"],
                        "rejected": rejected_files,
                    }
                ),
                400,
            )

        return (
            jsonify(
                {
                    "items": created_items,
                    "rejected": rejected_files,
                    "stats": store.get_queue_stats(),
                }
            ),
            201,
        )

    @app.get("/api/media/<item_id>")
    def get_media(item_id: str) -> tuple[Response, int] | Response:
        item = store.get_item(item_id)
        if not item:
            return jsonify({"error": "Media item not found in current session."}), 404
        return jsonify({"item": _public_item(item)})

    @app.delete("/api/media/<item_id>")
    def delete_media(item_id: str) -> tuple[Response, int] | Response:
        removed = store.remove_item(item_id)
        if not removed:
            return jsonify({"error": "Media item not found."}), 404

        upload_path = Path(removed.get("upload_path", ""))
        if upload_path.exists():
            upload_path.unlink(missing_ok=True)
        proc_dir = PROCESSED_DIR / item_id
        if proc_dir.exists():
            shutil.rmtree(proc_dir, ignore_errors=True)
        return jsonify({"deleted": item_id, "stats": store.get_queue_stats()})

    @app.post("/api/media/<item_id>/regions")
    def add_custom_region(item_id: str) -> tuple[Response, int] | Response:
        """
        Allow user to mark a custom user-editable overlay region (verified as user-owned).
        Rejects overlapping locked provider_attribution or provenance_marker regions.
        """
        item = store.get_item(item_id)
        if not item:
            return jsonify({"error": "Media item not found."}), 404

        payload = request.get_json(silent=True) or {}
        action = payload.get("action", "add")

        detections = list(item.get("detections", []))
        if action == "remove":
            reg_id = payload.get("region_id")
            target = next((d for d in detections if d["id"] == reg_id), None)
            if not target:
                return jsonify({"error": "Region not found."}), 404
            if target.get("locked") or not target.get("user_created"):
                return jsonify({"error": "Only user-created regions can be removed from detection list."}), 403
            detections = [d for d in detections if d["id"] != reg_id]
            updated = store.update_item(item_id, detections=detections)
            return jsonify({"item": _public_item(updated)})  # type: ignore[arg-type]

        bbox = payload.get("bbox")
        if not isinstance(bbox, dict):
            return jsonify({"error": "Missing normalized bbox {x, y, width, height}."}), 400

        nx = max(0.0, min(0.98, float(bbox.get("x", 0.0))))
        ny = max(0.0, min(0.98, float(bbox.get("y", 0.0))))
        nw = max(0.01, min(1.0 - nx, float(bbox.get("width", 0.1))))
        nh = max(0.01, min(1.0 - ny, float(bbox.get("height", 0.1))))

        # Policy check: ensure custom box does not overlap a locked provider/provenance region
        for det in detections:
            if det.get("locked"):
                b = det["bbox"]
                ix1 = max(nx, b["x"])
                iy1 = max(ny, b["y"])
                ix2 = min(nx + nw, b["x"] + b["width"])
                iy2 = min(ny + nh, b["y"] + b["height"])
                if ix2 > ix1 and iy2 > iy1:
                    return (
                        jsonify(
                            {
                                "error": "Custom editable region cannot overlap a locked provider attribution or provenance marker."
                            }
                        ),
                        403,
                    )

        meta = item.get("metadata", {})
        w = int(meta.get("width") or 1000)
        h = int(meta.get("height") or 1000)
        new_reg = {
            "id": f"usr_{uuid.uuid4().hex[:8]}",
            "classification": "user_editable_overlay",
            "locked": False,
            "editable": True,
            "user_created": True,
            "label": str(payload.get("label") or "User-Marked Overlay Region")[:80],
            "reason": "Authorized: manually marked by user for authorized cleanup.",
            "confidence": 1.0,
            "detection_method": "user_annotation",
            "zone": "custom",
            "bbox": {
                "x": round(nx, 4),
                "y": round(ny, 4),
                "width": round(nw, 4),
                "height": round(nh, 4),
            },
            "pixel_bbox": {
                "x": int(round(nx * w)),
                "y": int(round(ny * h)),
                "width": max(2, int(round(nw * w))),
                "height": max(2, int(round(nh * h))),
            },
        }
        detections.append(new_reg)
        edit_cfg = dict(item.get("edit_config") or DEFAULT_EDIT_CONFIG)
        sel = list(edit_cfg.get("selected_region_ids", []))
        sel.append(new_reg["id"])
        edit_cfg["selected_region_ids"] = sel
        updated = store.update_item(item_id, detections=detections, edit_config=edit_cfg)
        return jsonify({"item": _public_item(updated), "region": new_reg})  # type: ignore[arg-type]

    @app.post("/api/media/<item_id>/process")
    def process_media(item_id: str) -> tuple[Response, int] | Response:
        item = store.get_item(item_id)
        if not item:
            return jsonify({"error": "Media item not found."}), 404
        if item["status"] in ("Analysing", "Processing"):
            return jsonify({"error": f"Item is currently {item['status']}."}), 409

        payload = request.get_json(silent=True) or {}
        edit_cfg = dict(item.get("edit_config") or DEFAULT_EDIT_CONFIG)
        for key in (
            "selected_region_ids",
            "cleanup_method",
            "feather_px",
            "exposure",
            "contrast",
            "sharpness",
            "denoise",
            "safe_crop",
        ):
            if key in payload:
                edit_cfg[key] = payload[key]

        # Policy validation: reject explicit request to modify locked regions
        locked_ids = {
            d["id"]
            for d in item.get("detections", [])
            if d.get("locked") or d.get("classification") in ("provider_attribution", "provenance_marker")
        }
        requested_ids = set(edit_cfg.get("selected_region_ids") or [])
        forbidden = requested_ids & locked_ids
        if forbidden:
            return (
                jsonify(
                    {
                        "error": "Policy violation: provider attribution and AI provenance markers cannot be removed or bypassed.",
                        "locked_region_ids": list(forbidden),
                    }
                ),
                403,
            )

        updated = store.update_item(item_id, edit_config=edit_cfg, status="Processing", process_progress=2, error=None)
        queue_manager.enqueue_processing(item_id)
        return jsonify({"item": _public_item(updated)})  # type: ignore[arg-type]

    @app.post("/api/media/<item_id>/reset")
    def reset_media(item_id: str) -> tuple[Response, int] | Response:
        item = store.get_item(item_id)
        if not item:
            return jsonify({"error": "Media item not found."}), 404

        out_path_str = item.get("output_path")
        if out_path_str:
            Path(out_path_str).unlink(missing_ok=True)

        settings = store.get_settings()
        fresh_cfg = dict(DEFAULT_EDIT_CONFIG)
        fresh_cfg["cleanup_method"] = settings.get("default_cleanup_method", "inpaint_telea")
        updated = store.update_item(
            item_id,
            status="Ready for Review",
            process_progress=0,
            output_filename=None,
            output_path=None,
            output_size_bytes=None,
            output_width=None,
            output_height=None,
            processing_notes=[],
            edit_config=fresh_cfg,
            error=None,
        )
        return jsonify({"item": _public_item(updated)})  # type: ignore[arg-type]

    @app.post("/api/media/<item_id>/retry")
    def retry_media(item_id: str) -> tuple[Response, int] | Response:
        item = store.get_item(item_id)
        if not item:
            return jsonify({"error": "Media item not found."}), 404
        stage = item.get("last_failed_stage") or ("analysis" if not item.get("metadata") else "processing")
        if stage == "analysis":
            updated = store.update_item(item_id, status="Uploaded", analysis_progress=0, error=None)
            queue_manager.enqueue_analysis(item_id)
        else:
            updated = store.update_item(item_id, status="Processing", process_progress=0, error=None)
            queue_manager.enqueue_processing(item_id)
        return jsonify({"item": _public_item(updated)})  # type: ignore[arg-type]

    @app.get("/api/media/<item_id>/original")
    def serve_original(item_id: str) -> tuple[Response, int] | Response:
        item = store.get_item(item_id)
        if not item:
            return jsonify({"error": "Media item not found."}), 404
        path = Path(item["upload_path"])
        if not path.exists():
            return jsonify({"error": "Original file missing from local temporary storage."}), 404
        return send_file(path, conditional=True)

    @app.get("/api/media/<item_id>/processed")
    def serve_processed(item_id: str) -> tuple[Response, int] | Response:
        item = store.get_item(item_id)
        if not item or not item.get("output_path"):
            return jsonify({"error": "Processed output not available yet."}), 404
        path = Path(item["output_path"])
        if not path.exists():
            return jsonify({"error": "Processed file missing from local storage."}), 404
        return send_file(path, conditional=True)

    @app.get("/api/media/<item_id>/download")
    def download_media(item_id: str) -> tuple[Response, int] | Response:
        item = store.get_item(item_id)
        if not item:
            return jsonify({"error": "Media item not found."}), 404
        which = request.args.get("type", "processed")
        if which == "original" or not item.get("output_path"):
            path = Path(item["upload_path"])
            dl_name = item["filename"]
        else:
            path = Path(item["output_path"])
            dl_name = item["output_filename"] or f"refined_{item['filename']}"
        if not path.exists():
            return jsonify({"error": "Requested file does not exist."}), 404
        return send_file(path, as_attachment=True, download_name=dl_name)

    @app.get("/api/media/<item_id>/frames/<frame_name>")
    def serve_video_frame(item_id: str, frame_name: str) -> tuple[Response, int] | Response:
        safe_frame = secure_filename(frame_name)
        frame_path = PROCESSED_DIR / item_id / "frames" / safe_frame
        if not frame_path.exists():
            return jsonify({"error": "Extracted frame not found."}), 404
        return send_file(frame_path, mimetype="image/jpeg")

    @app.get("/api/media/<item_id>/extract-frame")
    def extract_on_demand_frame(item_id: str) -> tuple[Response, int] | Response:
        item = store.get_item(item_id)
        if not item or item["media_type"] != "video":
            return jsonify({"error": "Video item not found."}), 404
        try:
            t_sec = max(0.0, float(request.args.get("time", "0")))
        except ValueError:
            t_sec = 0.0
        download = request.args.get("download") == "1"
        src = request.args.get("source", "original")
        video_path = (
            Path(item["output_path"])
            if src == "processed" and item.get("output_path") and Path(item["output_path"]).exists()
            else Path(item["upload_path"])
        )
        out_path = PROCESSED_DIR / item_id / "frames" / f"scrub_{int(round(t_sec * 1000))}_{src}.png"
        try:
            extract_video_frame_at_time(video_path, t_sec, out_path)
            return send_file(
                out_path,
                mimetype="image/png",
                as_attachment=download,
                download_name=f"{Path(item['filename']).stem}_frame_{t_sec:.2f}s.png",
            )
        except Exception as exc:
            return jsonify({"error": str(exc)}), 500

    @app.post("/api/bulk/process")
    def bulk_process() -> Response:
        payload = request.get_json(silent=True) or {}
        auto_select_authorized = bool(payload.get("auto_select_authorized", True))
        queued_ids: list[str] = []
        for it in store.list_items():
            if it["status"] in ("Ready for Review", "Detection Complete", "Completed"):
                edit_cfg = dict(it.get("edit_config") or DEFAULT_EDIT_CONFIG)
                if auto_select_authorized and not edit_cfg.get("selected_region_ids"):
                    edit_cfg["selected_region_ids"] = [
                        d["id"] for d in it.get("detections", []) if not d.get("locked") and d.get("editable")
                    ]
                store.update_item(it["id"], edit_config=edit_cfg, status="Processing", process_progress=2, error=None)
                queue_manager.enqueue_processing(it["id"])
                queued_ids.append(it["id"])
        return jsonify({"queued": queued_ids, "stats": store.get_queue_stats()})

    @app.post("/api/bulk/retry")
    def bulk_retry() -> Response:
        retried: list[str] = []
        for it in store.list_items():
            if it["status"] == "Failed":
                stage = it.get("last_failed_stage") or ("analysis" if not it.get("metadata") else "processing")
                if stage == "analysis":
                    store.update_item(it["id"], status="Uploaded", analysis_progress=0, error=None)
                    queue_manager.enqueue_analysis(it["id"])
                else:
                    store.update_item(it["id"], status="Processing", process_progress=0, error=None)
                    queue_manager.enqueue_processing(it["id"])
                retried.append(it["id"])
        return jsonify({"retried": retried, "stats": store.get_queue_stats()})

    @app.get("/api/bulk/download-zip")
    def bulk_download_zip() -> tuple[Response, int] | Response:
        completed = [
            it
            for it in store.list_items()
            if it["status"] == "Completed" and it.get("output_path") and Path(it["output_path"]).exists()
        ]
        if not completed:
            return jsonify({"error": "No completed authorized edits available to archive."}), 400

        buf = io.BytesIO()
        used_arcnames: set[str] = set()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for it in completed:
                out_path = Path(it["output_path"])
                rel = it.get("relative_path") or it["filename"]
                rel_parent = str(Path(rel).parent)
                arcname = (
                    f"{rel_parent}/{it['output_filename']}"
                    if rel_parent and rel_parent != "."
                    else it["output_filename"]
                )
                # Ensure unique archive path
                if arcname in used_arcnames:
                    arcname = f"{it['id']}_{arcname}"
                used_arcnames.add(arcname)
                zf.write(out_path, arcname=arcname)

        buf.seek(0)
        return send_file(
            buf,
            mimetype="application/zip",
            as_attachment=True,
            download_name="pixelpure_ai_authorized_edits.zip",
        )

    @app.route("/api/settings", methods=["GET", "PUT"])
    def handle_settings() -> Response:
        if request.method == "PUT":
            patch = request.get_json(silent=True) or {}
            updated = store.update_settings(patch)
            return jsonify({"settings": updated})
        return jsonify({"settings": store.get_settings()})

    @app.post("/api/session/clear")
    def clear_session() -> Response:
        removed = store.clear()
        for it in removed:
            up = Path(it.get("upload_path", ""))
            if up.exists():
                up.unlink(missing_ok=True)
            proc = PROCESSED_DIR / it["id"]
            if proc.exists():
                shutil.rmtree(proc, ignore_errors=True)
        return jsonify({"cleared": len(removed), "stats": store.get_queue_stats()})

    # Serve built Vite SPA if present
    @app.get("/")
    def serve_index() -> tuple[Response, int] | Response:
        if CLIENT_DIST_DIR.exists() and (CLIENT_DIST_DIR / "index.html").exists():
            return send_from_directory(str(CLIENT_DIST_DIR), "index.html")
        return jsonify({"message": "PIXELPURE AI Flask API running. Start Vite dev server or build client/dist."}), 200

    return app


app = create_app()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="127.0.0.1", port=port, debug=False, threaded=True)
