from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

from .analyzer import analyze_image_file, analyze_video_file
from .processor import process_image_file, process_video_file
from .store import DEFAULT_EDIT_CONFIG, store


class QueueManager:
    def __init__(self, max_workers: int = 2) -> None:
        self._executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="pixelpure")

    def enqueue_analysis(self, item_id: str) -> None:
        self._executor.submit(self._run_analysis, item_id)

    def enqueue_processing(self, item_id: str) -> None:
        self._executor.submit(self._run_processing, item_id)

    def _run_analysis(self, item_id: str) -> None:
        item = store.get_item(item_id)
        if not item:
            return
        src_path = Path(item["upload_path"])
        settings = store.get_settings()
        sensitivity = str(settings.get("sensitivity", "balanced"))

        store.update_item(
            item_id,
            status="Analysing",
            analysis_progress=5,
            error=None,
            last_failed_stage=None,
        )

        def on_progress(pct: int) -> None:
            store.update_item(item_id, analysis_progress=pct)

        try:
            if item["media_type"] == "image":
                result = analyze_image_file(src_path, sensitivity=sensitivity, progress_cb=on_progress)
            else:
                result = analyze_video_file(item_id, src_path, sensitivity=sensitivity, progress_cb=on_progress)

            store.update_item(
                item_id,
                status="Detection Complete",
                analysis_progress=100,
                metadata=result["metadata"],
                provenance=result["provenance"],
                detections=result["detections"],
                frames=result["frames"],
            )

            # Automatically pre-select ONLY authorized user_editable_overlay regions?
            # Wait: let user review and decide, or pre-populate defaults cleanly in Ready for Review.
            edit_cfg = dict(DEFAULT_EDIT_CONFIG)
            edit_cfg["cleanup_method"] = settings.get("default_cleanup_method", "inpaint_telea")
            edit_cfg["selected_region_ids"] = []

            store.update_item(
                item_id,
                status="Ready for Review",
                edit_config=edit_cfg,
            )
        except Exception as exc:
            store.update_item(
                item_id,
                status="Failed",
                error=str(exc),
                last_failed_stage="analysis",
            )

    def _run_processing(self, item_id: str) -> None:
        item = store.get_item(item_id)
        if not item:
            return
        src_path = Path(item["upload_path"])
        settings = store.get_settings()
        edit_config = item.get("edit_config") or dict(DEFAULT_EDIT_CONFIG)

        store.update_item(
            item_id,
            status="Processing",
            process_progress=5,
            error=None,
            last_failed_stage=None,
        )

        def on_progress(pct: int) -> None:
            store.update_item(item_id, process_progress=pct)

        try:
            if item["media_type"] == "image":
                res = process_image_file(
                    item,
                    src_path,
                    edit_config,
                    preserve_metadata=bool(settings.get("preserve_metadata", True)),
                    progress_cb=on_progress,
                )
            else:
                res = process_video_file(
                    item,
                    src_path,
                    edit_config,
                    preserve_metadata=bool(settings.get("preserve_metadata", True)),
                    preserve_audio=bool(settings.get("preserve_audio", True)),
                    preserve_fps=bool(settings.get("preserve_fps", True)),
                    progress_cb=on_progress,
                )

            store.update_item(
                item_id,
                status="Completed",
                process_progress=100,
                output_filename=res["output_filename"],
                output_path=res["output_path"],
                output_size_bytes=res["output_size_bytes"],
                output_width=res["output_width"],
                output_height=res["output_height"],
                processing_notes=res["processing_notes"],
            )
        except Exception as exc:
            store.update_item(
                item_id,
                status="Failed",
                error=str(exc),
                last_failed_stage="processing",
            )


queue_manager = QueueManager(max_workers=2)
