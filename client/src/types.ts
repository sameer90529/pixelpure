export type MediaType = 'image' | 'video';

export type MediaStatus =
  | 'Uploaded'
  | 'Analysing'
  | 'Detection Complete'
  | 'Ready for Review'
  | 'Processing'
  | 'Completed'
  | 'Failed';

export type DetectionClassification =
  | 'provider_attribution'
  | 'provenance_marker'
  | 'user_editable_overlay';

export interface NormalizedBBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetectionRegion {
  id: string;
  classification: DetectionClassification;
  locked: boolean;
  editable: boolean;
  user_created?: boolean;
  label: string;
  reason: string;
  confidence: number;
  detection_method: string;
  zone: string;
  bbox: NormalizedBBox;
  pixel_bbox: NormalizedBBox;
}

export interface MediaMetadata {
  width?: number;
  height?: number;
  aspect_ratio?: number;
  format?: string;
  color_mode?: string;
  has_icc_profile?: boolean;
  exif?: Record<string, string>;
  text_chunks?: Record<string, string>;
  fps?: number;
  frame_count?: number;
  duration?: number;
  video_codec?: string;
  audio_codec?: string | null;
  has_audio?: boolean;
  container_tags?: Record<string, string>;
}

export interface ProvenanceInfo {
  has_provenance_metadata?: boolean;
  has_c2pa_or_xmp?: boolean;
  provider_signals?: string[];
  markers?: string[];
  authenticity_status?: string;
}

export interface VideoFrameInfo {
  index: number;
  frame_number: number;
  timestamp: number;
  filename: string;
}

export interface EditConfig {
  selected_region_ids: string[];
  cleanup_method: 'inpaint_telea' | 'inpaint_ns' | 'soft_blur' | 'none';
  feather_px: number;
  exposure: number;
  contrast: number;
  sharpness: number;
  denoise: number;
  safe_crop: NormalizedBBox | null;
}

export interface EngineCapabilities {
  implemented_locally: string[];
  requires_ai_model: string[];
}

export interface MediaItem {
  id: string;
  filename: string;
  relative_path: string;
  media_type: MediaType;
  format: string;
  size_bytes: number;
  status: MediaStatus;
  analysis_progress: number;
  process_progress: number;
  error: string | null;
  last_failed_stage: string | null;
  created_at: number;
  updated_at: number;
  output_filename: string | null;
  output_size_bytes: number | null;
  output_width: number | null;
  output_height: number | null;
  processing_notes: string[];
  metadata: MediaMetadata;
  provenance: ProvenanceInfo;
  detections: DetectionRegion[];
  frames: VideoFrameInfo[];
  edit_config: EditConfig;
  engine_capabilities?: EngineCapabilities;
}

export interface QueueStats {
  total: number;
  counts: {
    uploaded: number;
    analysing: number;
    detection_complete: number;
    ready_for_review: number;
    processing: number;
    completed: number;
    failed: number;
  };
  successful: number;
  failed: number;
  ready: number;
  active: number;
  overall_progress: number;
}

export interface AppSettings {
  sensitivity: 'conservative' | 'balanced' | 'high';
  default_cleanup_method: 'inpaint_telea' | 'inpaint_ns' | 'soft_blur';
  preserve_metadata: boolean;
  preserve_audio: boolean;
  preserve_fps: boolean;
  max_workers: number;
}

export interface PendingUploadItem {
  tempId: string;
  filename: string;
  relativePath: string;
  sizeBytes: number;
  format: string;
  progress: number;
  error?: string;
}

export type NavTab = 'dashboard' | 'processing' | 'history' | 'settings' | 'workspace';
