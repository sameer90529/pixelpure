from __future__ import annotations

import os
from pathlib import Path
import imageio_ffmpeg

BASE_DIR = Path(__file__).resolve().parent.parent
UPLOADS_DIR = BASE_DIR / "uploads"
PROCESSED_DIR = BASE_DIR / "processed"
CLIENT_DIST_DIR = BASE_DIR / "client" / "dist"

UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}
VIDEO_EXTENSIONS = {".mp4", ".mov", ".webm"}
ALLOWED_EXTENSIONS = IMAGE_EXTENSIONS | VIDEO_EXTENSIONS

FFMPEG_EXE = imageio_ffmpeg.get_ffmpeg_exe()

# Known provider & AI provenance keywords checked in real file metadata / XMP / C2PA chunks
PROVIDER_ATTRIBUTION_KEYWORDS = [
    "adobe",
    "firefly",
    "midjourney",
    "openai",
    "dall-e",
    "dalle",
    "google",
    "imagen",
    "synthid",
    "runway",
    "stability",
    "stable diffusion",
    "comfyui",
    "automatic1111",
    "shutterstock",
    "getty",
    "istock",
    "alamy",
    "dreamstime",
    "123rf",
    "depositphotos",
    "canva",
    "sora",
    "veo",
    "kling",
    "luma",
    "pika",
]

PROVENANCE_SIGNATURES = [
    b"c2pa",
    b"jumb",
    b"jumbf",
    b"digitalSourceType",
    b"trainedAlgorithmicMedia",
    b"compositeWithTrainedAlgorithmicMedia",
    b"iptcExt",
    b"com.adobe.xmp",
    b"ai_generated",
]

ENGINE_CAPABILITIES = {
    "implemented_locally": [
        "Real image & video decoding (Pillow, OpenCV, FFmpeg)",
        "Real EXIF, PNG text/iTXt, XMP, and C2PA/JUMBF byte-signature provenance inspection",
        "Computer-vision corner/edge stroke density & semi-transparent contrast residual detection",
        "Video temporal static-overlay persistence analysis across extracted keyframes",
        "Authorized cleanup via OpenCV Telea/Navier-Stokes inpainting, feathered blur, and FFmpeg delogo/boxblur",
        "Real FFmpeg video encoding preserving audio streams, FPS, aspect ratio, resolution, and metadata",
        "Live background worker queue, error recovery, frame extraction, and ZIP archive export",
    ],
    "requires_ai_model": [
        "Semantic OCR text reading of arbitrary watermark brand names inside pixels (currently relies on metadata signals + CV geometry)",
        "Deep neural segmentation of complex curved/blended overlays without user bounding-box refinement",
        "Generative diffusion inpainting for reconstructing complex occluded textures over large regions",
    ],
}
