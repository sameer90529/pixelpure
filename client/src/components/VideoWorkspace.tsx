import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Film,
  Lock,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  addCustomRegion,
  getDownloadUrl,
  getExtractFrameUrl,
  getFrameUrl,
  getOriginalUrl,
  getProcessedUrl,
  processMediaItem,
  removeCustomRegion,
  resetMediaItem,
} from '../api';
import type { EditConfig, MediaItem, NormalizedBBox } from '../types';
import { formatBytes, formatDuration, getClassificationMeta } from '../utils';
import { StatusBadge } from './StatusBadge';

interface VideoWorkspaceProps {
  item: MediaItem;
  onItemUpdated: (updated: MediaItem) => void;
  onBack: () => void;
}

type VideoViewMode = 'split' | 'original' | 'edited';

export function VideoWorkspace({ item, onItemUpdated, onBack }: VideoWorkspaceProps) {
  const hasProcessed = item.status === 'Completed' && Boolean(item.output_filename);
  const [viewMode, setViewMode] = useState<VideoViewMode>(hasProcessed ? 'split' : 'original');
  const [splitPos, setSplitPos] = useState(50);
  const [isSliding, setIsSliding] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(item.metadata?.duration || 0);
  const [showOverlays, setShowOverlays] = useState(true);
  const [drawMode, setDrawMode] = useState(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [drawDraft, setDrawDraft] = useState<NormalizedBBox | null>(null);

  const [config, setConfig] = useState<EditConfig>(item.edit_config);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const origVideoRef = useRef<HTMLVideoElement>(null);
  const procVideoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const fps = item.metadata?.fps || 24;

  useEffect(() => {
    setConfig(item.edit_config);
    if (item.metadata?.duration) setDuration(item.metadata.duration);
    if (item.status === 'Completed' && item.output_filename) {
      setViewMode((prev) => (prev === 'original' ? 'split' : prev));
    }
  }, [item.id, item.status, item.output_filename, item.edit_config, item.metadata?.duration]);

  const togglePlay = () => {
    const v1 = origVideoRef.current;
    const v2 = procVideoRef.current;
    if (!v1) return;
    if (v1.paused) {
      v1.play().catch(() => {});
      if (v2 && hasProcessed) {
        v2.currentTime = v1.currentTime;
        v2.play().catch(() => {});
      }
      setIsPlaying(true);
    } else {
      v1.pause();
      v2?.pause();
      setIsPlaying(false);
    }
  };

  const seekTo = (t: number) => {
    const clamped = Math.max(0, Math.min(duration || 0, t));
    setCurrentTime(clamped);
    if (origVideoRef.current) origVideoRef.current.currentTime = clamped;
    if (procVideoRef.current) procVideoRef.current.currentTime = clamped;
  };

  const stepFrame = (delta: number) => {
    if (origVideoRef.current && !origVideoRef.current.paused) {
      origVideoRef.current.pause();
      procVideoRef.current?.pause();
      setIsPlaying(false);
    }
    seekTo(currentTime + delta / fps);
  };

  const toggleRegion = (regionId: string, locked: boolean) => {
    if (locked) return;
    setConfig((prev) => {
      const exists = prev.selected_region_ids.includes(regionId);
      return {
        ...prev,
        selected_region_ids: exists
          ? prev.selected_region_ids.filter((id) => id !== regionId)
          : [...prev.selected_region_ids, regionId],
      };
    });
  };

  const getNormalizedPoint = (clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!drawMode) return;
    e.preventDefault();
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    setDrawStart(pt);
    setDrawDraft({ x: pt.x, y: pt.y, width: 0, height: 0 });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isSliding && stageRef.current) {
      const rect = stageRef.current.getBoundingClientRect();
      const pct = Math.max(2, Math.min(98, ((e.clientX - rect.left) / rect.width) * 100));
      setSplitPos(pct);
      return;
    }
    if (drawMode && drawStart) {
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      setDrawDraft({
        x: Math.min(drawStart.x, pt.x),
        y: Math.min(drawStart.y, pt.y),
        width: Math.abs(pt.x - drawStart.x),
        height: Math.abs(pt.y - drawStart.y),
      });
    }
  };

  const handleMouseUp = async () => {
    if (isSliding) setIsSliding(false);
    if (drawMode && drawStart && drawDraft) {
      const box = drawDraft;
      setDrawStart(null);
      setDrawDraft(null);
      setDrawMode(false);
      if (box.width >= 0.015 && box.height >= 0.015) {
        try {
          setActionError(null);
          const updated = await addCustomRegion(item.id, box, 'User-Marked Static Overlay');
          onItemUpdated(updated);
        } catch (err) {
          setActionError(err instanceof Error ? err.message : 'Could not add custom overlay.');
        }
      }
    }
  };

  const handleProcessVideo = async () => {
    try {
      setBusy(true);
      setActionError(null);
      const updated = await processMediaItem(item.id, config);
      onItemUpdated(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to start FFmpeg processing.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    try {
      setBusy(true);
      setActionError(null);
      const updated = await resetMediaItem(item.id);
      onItemUpdated(updated);
      setViewMode('original');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setBusy(false);
    }
  };

  const origUrl = getOriginalUrl(item.id);
  const procUrl = getProcessedUrl(item.id, Math.floor(item.updated_at * 1000));
  const width = item.metadata?.width;
  const height = item.metadata?.height;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
      {/* Top Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Queue
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2 className="truncate font-[var(--font-display)] text-base font-semibold text-[var(--text-primary)]">
                {item.filename}
              </h2>
              <StatusBadge status={item.status} />
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2.5 font-[var(--font-mono)] text-[11px] text-[var(--text-muted)]">
              <span>{width && height ? `${width}×${height}` : 'Probing...'}</span>
              <span>·</span>
              <span>{fps.toFixed(2)} FPS</span>
              <span>·</span>
              <span>{formatDuration(duration)}</span>
              <span>·</span>
              <span>{formatBytes(item.size_bytes)}</span>
              {item.metadata?.has_audio && (
                <>
                  <span>·</span>
                  <span className="text-emerald-400">Audio: {item.metadata.audio_codec || 'preserved'}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={getExtractFrameUrl(item.id, currentTime, viewMode === 'edited' && hasProcessed ? 'processed' : 'original', true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
          >
            <Camera className="h-3.5 w-3.5 text-blue-400" />
            Extract Frame (PNG)
          </a>
          {hasProcessed && (
            <a
              href={getDownloadUrl(item.id, 'processed')}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-950/40 transition-opacity hover:opacity-95"
            >
              <Download className="h-3.5 w-3.5" />
              Download Video
            </a>
          )}
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_370px]">
        <div className="flex flex-col gap-4">
          {/* Dominant Video Player Panel */}
          <div className="glass-panel flex flex-col overflow-hidden rounded-3xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-2.5">
              <div className="flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5">
                {(['original', ...(hasProcessed ? ['split', 'edited'] : [])] as VideoViewMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setViewMode(m)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                      viewMode === m
                        ? 'bg-violet-600 text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {m === 'split' ? 'Split Compare' : m}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawMode((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    drawMode
                      ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  {drawMode ? 'Drag Static Overlay...' : 'Mark Static Overlay'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowOverlays((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {showOverlays ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  Overlays
                </button>
              </div>
            </div>

            {/* Video Stage */}
            <div
              className="studio-canvas-bg relative flex min-h-[430px] items-center justify-center p-5 lg:min-h-[500px]"
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
            >
              <div
                ref={stageRef}
                onMouseDown={handleMouseDown}
                className={`relative inline-block max-h-[56vh] max-w-full overflow-hidden rounded-xl border border-white/10 shadow-2xl ${
                  drawMode ? 'cursor-crosshair' : ''
                }`}
              >
                <video
                  ref={origVideoRef}
                  src={origUrl}
                  playsInline
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) setDuration(dur);
                  }}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onEnded={() => setIsPlaying(false)}
                  className={`block max-h-[56vh] max-w-full ${
                    viewMode === 'edited' && hasProcessed ? 'opacity-0' : 'opacity-100'
                  }`}
                />

                {hasProcessed && (
                  <video
                    ref={procVideoRef}
                    src={procUrl}
                    muted
                    playsInline
                    style={
                      viewMode === 'split'
                        ? { clipPath: `inset(0 0 0 ${splitPos}%)` }
                        : viewMode === 'original'
                          ? { opacity: 0, pointerEvents: 'none' }
                          : undefined
                    }
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                  />
                )}

                {viewMode === 'split' && hasProcessed && (
                  <>
                    <div
                      style={{ left: `${splitPos}%` }}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setIsSliding(true);
                      }}
                      className="absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 cursor-ew-resize bg-white/90 shadow-lg"
                    >
                      <div className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/80 bg-zinc-900/90 text-[10px] font-bold text-white">
                        ↔
                      </div>
                    </div>
                    <span className="pointer-events-none absolute top-3 left-3 z-10 rounded-full bg-black/65 px-2.5 py-0.5 text-[10px] font-medium text-white">
                      Original
                    </span>
                    <span className="pointer-events-none absolute top-3 right-3 z-10 rounded-full bg-violet-950/75 px-2.5 py-0.5 text-[10px] font-medium text-violet-200">
                      Refined (FFmpeg)
                    </span>
                  </>
                )}

                {showOverlays &&
                  item.detections.map((det) => {
                    const meta = getClassificationMeta(det.classification);
                    const isSelected = config.selected_region_ids.includes(det.id);
                    return (
                      <button
                        key={det.id}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleRegion(det.id, det.locked);
                        }}
                        style={{
                          left: `${det.bbox.x * 100}%`,
                          top: `${det.bbox.y * 100}%`,
                          width: `${det.bbox.width * 100}%`,
                          height: `${det.bbox.height * 100}%`,
                        }}
                        className={`absolute z-10 border-2 ${meta.border} ${
                          isSelected ? meta.fill : 'bg-transparent'
                        }`}
                      >
                        <span
                          className={`absolute -top-5 left-0 inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 font-[var(--font-mono)] text-[9px] font-medium backdrop-blur-md ${meta.badgeBg} ${meta.badgeText}`}
                        >
                          {det.locked ? <Lock className="h-2.5 w-2.5" /> : isSelected ? <Check className="h-2.5 w-2.5" /> : null}
                          {meta.shortTitle} · {Math.round(det.confidence * 100)}%
                        </span>
                      </button>
                    );
                  })}

                {drawDraft && (
                  <div
                    style={{
                      left: `${drawDraft.x * 100}%`,
                      top: `${drawDraft.y * 100}%`,
                      width: `${drawDraft.width * 100}%`,
                      height: `${drawDraft.height * 100}%`,
                    }}
                    className="pointer-events-none absolute z-30 border-2 border-dashed border-emerald-400 bg-emerald-400/15"
                  />
                )}
              </div>

              {item.status === 'Processing' && (
                <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/60 backdrop-blur-sm">
                  <div className="glass-panel w-80 rounded-2xl p-5 text-center">
                    <Sparkles className="mx-auto mb-2 h-6 w-6 animate-pulse text-blue-400" />
                    <p className="text-sm font-medium text-white">FFmpeg Encoding in Progress</p>
                    <p className="mt-1 text-[11px] text-zinc-400">
                      Preserving audio, resolution, aspect ratio &amp; FPS
                    </p>
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 transition-all duration-300"
                        style={{ width: `${item.process_progress}%` }}
                      />
                    </div>
                    <p className="mt-2 font-[var(--font-mono)] text-xs text-blue-300">
                      {item.process_progress}%
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Transport & Timeline Bar */}
            <div className="border-t border-[var(--border-hairline)] px-4 py-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-md"
                >
                  {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-0.5" />}
                </button>

                <button
                  type="button"
                  onClick={() => stepFrame(-1)}
                  title="Previous Frame"
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => stepFrame(1)}
                  title="Next Frame"
                  className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>

                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step={1 / fps}
                  value={currentTime}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  className="studio-range flex-1"
                />

                <span className="min-w-[110px] text-right font-[var(--font-mono)] text-xs text-[var(--text-secondary)]">
                  {formatDuration(currentTime)} / {formatDuration(duration)}
                </span>
              </div>
            </div>
          </div>

          {/* Frame-by-Frame Extracted Keyframe Strip */}
          <div className="glass-panel rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Film className="h-4 w-4 text-blue-400" />
                <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
                  Frame-by-Frame Temporal Analysis ({item.frames.length} Keyframes)
                </h3>
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">Click any frame to scrub timeline</span>
            </div>

            {item.frames.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">Extracting representative keyframes...</p>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                {item.frames.map((frame) => {
                  const isNear = Math.abs(currentTime - frame.timestamp) < Math.max(0.4, duration / 12);
                  return (
                    <button
                      key={frame.index}
                      type="button"
                      onClick={() => seekTo(frame.timestamp)}
                      className={`group overflow-hidden rounded-xl border text-left transition-all ${
                        isNear
                          ? 'border-violet-400 ring-2 ring-violet-500/30'
                          : 'border-[var(--border-hairline)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="aspect-video w-full overflow-hidden bg-black">
                        <img
                          src={getFrameUrl(item.id, frame.filename)}
                          alt={`Frame ${frame.frame_number}`}
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      </div>
                      <div className="flex items-center justify-between bg-[var(--bg-subtle)] px-2 py-1 font-[var(--font-mono)] text-[10px] text-[var(--text-secondary)]">
                        <span>#{frame.frame_number}</span>
                        <span>{formatDuration(frame.timestamp)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Studio Inspector */}
        <aside className="flex flex-col gap-4">
          <div className="glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-blue-400" />
                <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
                  Stream &amp; Provenance
                </h3>
              </div>
              <span className="font-[var(--font-mono)] text-[10px] text-[var(--text-muted)]">
                {item.metadata?.video_codec || 'H.264'}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">Resolution</div>
                <div className="mt-0.5 font-[var(--font-mono)] font-medium text-[var(--text-primary)]">
                  {width && height ? `${width} × ${height}` : '—'}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">Frame Rate</div>
                <div className="mt-0.5 font-[var(--font-mono)] font-medium text-[var(--text-primary)]">
                  {fps.toFixed(2)} FPS
                </div>
              </div>
            </div>
            <p className="mt-2.5 text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {item.provenance?.authenticity_status || 'Checking video stream tags...'}
            </p>
          </div>

          {/* Detections */}
          <div className="glass-panel rounded-2xl p-4">
            <h3 className="mb-3 text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
              Static Overlay Detections ({item.detections.length})
            </h3>
            {item.detections.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-3 text-center text-xs text-[var(--text-muted)]">
                No persistent static overlays detected. Use <strong>Mark Static Overlay</strong> to target a user-owned region.
              </div>
            ) : (
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {item.detections.map((det) => {
                  const meta = getClassificationMeta(det.classification);
                  const checked = config.selected_region_ids.includes(det.id);
                  return (
                    <div
                      key={det.id}
                      className="flex items-start justify-between gap-2 rounded-xl border border-[var(--border-hairline)] p-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${meta.badgeBg} ${meta.badgeText}`}
                          >
                            {det.locked ? <Lock className="h-2.5 w-2.5" /> : null}
                            {meta.title}
                          </span>
                          <span className="font-[var(--font-mono)] text-[10px] text-[var(--text-muted)]">
                            {Math.round(det.confidence * 100)}%
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs font-medium text-[var(--text-primary)]">{det.label}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        {det.user_created && (
                          <button
                            type="button"
                            onClick={async () => {
                              const updated = await removeCustomRegion(item.id, det.id);
                              onItemUpdated(updated);
                            }}
                            className="rounded-lg p-1 text-[var(--text-muted)] hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={det.locked}
                          onClick={() => toggleRegion(det.id, det.locked)}
                          className={`flex h-6 w-6 items-center justify-center rounded-lg border ${
                            det.locked
                              ? 'cursor-not-allowed border-amber-500/25 bg-amber-500/10 text-amber-400'
                              : checked
                                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300'
                                : 'border-[var(--border-hairline)] text-[var(--text-muted)]'
                          }`}
                        >
                          {det.locked ? <Lock className="h-3 w-3" /> : checked ? <Check className="h-3.5 w-3.5" /> : null}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* FFmpeg Authorized Controls */}
          <div className="glass-panel rounded-2xl p-4">
            <div className="mb-3 flex items-center gap-2">
              <Sliders className="h-4 w-4 text-blue-400" />
              <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
                FFmpeg Authorized Processing
              </h3>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
                  Overlay Filter
                </label>
                <select
                  value={config.cleanup_method}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      cleanup_method: e.target.value as EditConfig['cleanup_method'],
                    }))
                  }
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-primary)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-blue-500"
                >
                  <option value="inpaint_telea">FFmpeg Delogo Spatial Interpolation</option>
                  <option value="none">None (Color / Sharpness Only)</option>
                </select>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Exposure</span>
                  <span className="font-[var(--font-mono)] text-[var(--text-muted)]">{config.exposure}</span>
                </div>
                <input
                  type="range"
                  min={-30}
                  max={30}
                  step={1}
                  value={config.exposure}
                  onChange={(e) => setConfig((p) => ({ ...p, exposure: Number(e.target.value) }))}
                  className="studio-range w-full"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Contrast</span>
                  <span className="font-[var(--font-mono)] text-[var(--text-muted)]">{config.contrast.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.3}
                  step={0.05}
                  value={config.contrast}
                  onChange={(e) => setConfig((p) => ({ ...p, contrast: Number(e.target.value) }))}
                  className="studio-range w-full"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Unsharp Clarity</span>
                  <span className="font-[var(--font-mono)] text-[var(--text-muted)]">{config.sharpness.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={config.sharpness}
                  onChange={(e) => setConfig((p) => ({ ...p, sharpness: Number(e.target.value) }))}
                  className="studio-range w-full"
                />
              </div>
            </div>

            {actionError && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-300">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{actionError}</span>
              </div>
            )}

            {item.processing_notes && item.processing_notes.length > 0 && (
              <div className="mt-3 rounded-xl border border-emerald-500/20 bg-emerald-500/8 p-2.5 text-[11px] text-emerald-300">
                {item.processing_notes.map((n, i) => (
                  <div key={i}>• {n}</div>
                ))}
              </div>
            )}

            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                disabled={busy || item.status === 'Analysing' || item.status === 'Processing'}
                onClick={handleProcessVideo}
                className="flex-1 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-violet-950/40 transition-opacity hover:opacity-95 disabled:opacity-45"
              >
                {item.status === 'Processing' ? `Encoding (${item.process_progress}%)` : 'Process Video'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleReset}
                title="Reset video edits"
                className="inline-flex items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
