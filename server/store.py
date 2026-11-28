from __future__ import annotations

import threading
import time
from typing import Any


DEFAULT_SETTINGS: dict[str, Any] = {
    "sensitivity": "balanced",  # "conservative" | "balanced" | "high"
    "default_cleanup_method": "inpaint_telea",  # "inpaint_telea" | "inpaint_ns" | "soft_blur"
    "preserve_metadata": True,
    "preserve_audio": True,
    "preserve_fps": True,
    "max_workers": 2,
}

DEFAULT_EDIT_CONFIG: dict[str, Any] = {
    "selected_region_ids": [],
    "cleanup_method": "inpaint_telea",
    "feather_px": 4,
    "exposure": 0,      # -50 to 50
    "contrast": 1.0,    # 0.5 to 1.5
    "sharpness": 0.0,   # 0.0 to 2.0
    "denoise": 0,       # 0 to 10
    "safe_crop": None,  # Optional {"x": float, "y": float, "width": float, "height": float}
}


class SessionStore:
    """Thread-safe in-memory session store backed by local temporary files (no DB)."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._items: dict[str, dict[str, Any]] = {}
        self._order: list[str] = []
        self._settings: dict[str, Any] = dict(DEFAULT_SETTINGS)

    def add_item(self, item: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            item_id = item["id"]
            self._items[item_id] = item
            if item_id not in self._order:
                self._order.insert(0, item_id)
            return self._snapshot(item)

    def get_item(self, item_id: str) -> dict[str, Any] | None:
        with self._lock:
            item = self._items.get(item_id)
            return self._snapshot(item) if item else None

    def get_raw_item_ref(self, item_id: str) -> dict[str, Any] | None:
        with self._lock:
            return self._items.get(item_id)

    def update_item(self, item_id: str, **updates: Any) -> dict[str, Any] | None:
        with self._lock:
            item = self._items.get(item_id)
            if not item:
                return None
            item.update(updates)
            item["updated_at"] = time.time()
            return self._snapshot(item)

    def list_items(self) -> list[dict[str, Any]]:
        with self._lock:
            return [self._snapshot(self._items[i]) for i in self._order if i in self._items]

    def remove_item(self, item_id: str) -> dict[str, Any] | None:
        with self._lock:
            item = self._items.pop(item_id, None)
            if item_id in self._order:
                self._order.remove(item_id)
            return item

    def clear(self) -> list[dict[str, Any]]:
        with self._lock:
            removed = list(self._items.values())
            self._items.clear()
            self._order.clear()
            return removed

    def get_settings(self) -> dict[str, Any]:
        with self._lock:
            return dict(self._settings)

    def update_settings(self, patch: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            for key in DEFAULT_SETTINGS:
                if key in patch:
                    self._settings[key] = patch[key]
            return dict(self._settings)

    def get_queue_stats(self) -> dict[str, Any]:
        with self._lock:
            items = [self._items[i] for i in self._order if i in self._items]
            total = len(items)
            counts = {
                "uploaded": 0,
                "analysing": 0,
                "detection_complete": 0,
                "ready_for_review": 0,
                "processing": 0,
                "completed": 0,
                "failed": 0,
            }
            progress_sum = 0.0
            for it in items:
                st = it.get("status", "Uploaded")
                key = st.lower().replace(" ", "_")
                if key in counts:
                    counts[key] += 1
                if st == "Completed":
                    progress_sum += 100.0
                elif st == "Processing":
                    progress_sum += 50.0 + (float(it.get("process_progress", 0)) * 0.5)
                elif st in ("Ready for Review", "Detection Complete"):
                    progress_sum += 50.0
                elif st == "Analysing":
                    progress_sum += float(it.get("analysis_progress", 0)) * 0.5
                elif st == "Failed":
                    progress_sum += 0.0
            overall = round(progress_sum / total, 1) if total > 0 else 0.0
            return {
                "total": total,
                "counts": counts,
                "successful": counts["completed"],
                "failed": counts["failed"],
                "ready": counts["ready_for_review"] + counts["detection_complete"],
                "active": counts["uploaded"] + counts["analysing"] + counts["processing"],
                "overall_progress": overall,
            }

    @staticmethod
    def _snapshot(item: dict[str, Any]) -> dict[str, Any]:
        # Shallow/safe copy excluding internal file paths from public serialization if desired
        copy = dict(item)
        if "detections" in item:
            copy["detections"] = [dict(d) for d in item["detections"]]
        if "edit_config" in item:
            copy["edit_config"] = dict(item["edit_config"])
        if "frames" in item:
            copy["frames"] = [dict(f) for f in item["frames"]]
        return copy


store = SessionStore()
