import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Lock,
  Maximize2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  addCustomRegion,
  getDownloadUrl,
  getOriginalUrl,
  getProcessedUrl,
  processMediaItem,
  removeCustomRegion,
  resetMediaItem,
} from '../api';
import type { EditConfig, MediaItem, NormalizedBBox } from '../types';
import { formatBytes, getClassificationMeta } from '../utils';
import { StatusBadge } from './StatusBadge';

interface ImageWorkspaceProps {
  item: MediaItem;
  onItemUpdated: (updated: MediaItem) => void;
  onBack: () => void;
}

type ViewMode = 'split' | 'original' | 'edited';

export function ImageWorkspace({ item, onItemUpdated, onBack }: ImageWorkspaceProps) {
  const hasProcessed = item.status === 'Completed' && Boolean(item.output_filename);
  const [viewMode, setViewMode] = useState<ViewMode>(hasProcessed ? 'split' : 'original');
  const [sliderPos, setSliderPos] = useState(50);
  const [isSliding, setIsSliding] = useState(false);

  const [zoom, setZoom] = useState(1);
  const [showOverlays, setShowOverlays] = useState(true);
  const [drawMode, setDrawMode] = useState(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [drawDraft, setDrawDraft] = useState<NormalizedBBox | null>(null);
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(null);

  const [config, setConfig] = useState<EditConfig>(item.edit_config);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const mediaBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setConfig(item.edit_config);
    if (item.status === 'Completed' && item.output_filename) {
      setViewMode((prev) => (prev === 'original' ? 'split' : prev));
    }
  }, [item.id, item.status, item.output_filename, item.edit_config]);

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
    const el = mediaBoxRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (!drawMode) return;
    e.preventDefault();
    const pt = getNormalizedPoint(e.clientX, e.clientY);
    setDrawStart(pt);
    setDrawDraft({ x: pt.x, y: pt.y, width: 0, height: 0 });
  };

  const handleStageMouseMove = (e: React.MouseEvent) => {
    if (isSliding && mediaBoxRef.current) {
      const rect = mediaBoxRef.current.getBoundingClientRect();
      const pct = Math.max(2, Math.min(98, ((e.clientX - rect.left) / rect.width) * 100));
      setSliderPos(pct);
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

  const handleStageMouseUp = async () => {
    if (isSliding) setIsSliding(false);
    if (drawMode && drawStart && drawDraft) {
      const box = drawDraft;
      setDrawStart(null);
      setDrawDraft(null);
      setDrawMode(false);
      if (box.width >= 0.015 && box.height >= 0.015) {
        try {
          setActionError(null);
          const updated = await addCustomRegion(item.id, box, 'User-Marked Overlay');
          onItemUpdated(updated);
        } catch (err) {
          setActionError(err instanceof Error ? err.message : 'Unable to add region.');
        }
      }
    }
  };

  const handleApplyProcess = async () => {
    try {
      setBusy(true);
      setActionError(null);
      const updated = await processMediaItem(item.id, config);
      onItemUpdated(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Processing failed.');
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

  const handleRemoveCustom = async (regId: string) => {
    try {
      setActionError(null);
      const updated = await removeCustomRegion(item.id, regId);
      onItemUpdated(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to remove region.');
    }
  };

  const origUrl = getOriginalUrl(item.id);
  const procUrl = getProcessedUrl(item.id, Math.floor(item.updated_at * 1000));
  const width = item.metadata?.width;
  const height = item.metadata?.height;

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
      {/* Top Studio Header Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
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
            <div className="mt-0.5 flex flex-wrap items-center gap-3 font-[var(--font-mono)] text-[11px] text-[var(--text-muted)]">
              <span>{width && height ? `${width} × ${height} px` : 'Reading dimensions...'}</span>
              <span>·</span>
              <span>{item.format}</span>
              <span>·</span>
              <span>{formatBytes(item.size_bytes)}</span>
              {item.metadata?.color_mode && (
                <>
                  <span>·</span>
                  <span>{item.metadata.color_mode}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {hasProcessed && (
            <a
              href={getDownloadUrl(item.id, 'processed')}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-950/40 transition-opacity hover:opacity-95"
            >
              <Download className="h-3.5 w-3.5" />
              Download Processed Image
            </a>
          )}
        </div>
      </div>

      {/* Main Workspace Grid: Dominant Left Preview + Compact Right Inspector */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_370px]">
        {/* Dominant Canvas Area */}
        <div className="glass-panel flex flex-col overflow-hidden rounded-3xl">
          {/* Canvas Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-2.5">
            <div className="flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5">
              {(['original', ...(hasProcessed ? ['split', 'edited'] : [])] as ViewMode[]).map((m) => (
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

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDrawMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  drawMode
                    ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
                title="Draw a user-owned overlay box for authorized cleanup"
              >
                <Crosshair className="h-3.5 w-3.5" />
                {drawMode ? 'Drag on Image...' : 'Mark Overlay'}
              </button>

              <button
                type="button"
                onClick={() => setShowOverlays((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              >
                {showOverlays ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                Overlays
              </button>

              <div className="mx-1 h-4 w-px bg-[var(--border-hairline)]" />

              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)))}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[44px] text-center font-[var(--font-mono)] text-[11px] text-[var(--text-secondary)]">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                title="Fit to Screen"
              >
                <Maximize2 className="h-3 w-3" />
                Fit
              </button>
            </div>
          </div>

          {/* Interactive Preview Stage */}
          <div
            className="studio-canvas-bg relative flex min-h-[540px] flex-1 items-center justify-center overflow-auto p-6 lg:min-h-[640px]"
            onMouseMove={handleStageMouseMove}
            onMouseUp={handleStageMouseUp}
            onMouseLeave={handleStageMouseUp}
          >
            <div
              ref={mediaBoxRef}
              onMouseDown={handleStageMouseDown}
              style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
              className={`relative inline-block max-h-[68vh] max-w-full select-none overflow-hidden rounded-xl border border-white/10 shadow-2xl transition-transform duration-150 ${
                drawMode ? 'cursor-crosshair' : ''
              }`}
            >
              {/* Base Image (Original or Edited) */}
              <img
                src={viewMode === 'edited' && hasProcessed ? procUrl : origUrl}
                alt={item.filename}
                draggable={false}
                className="block max-h-[68vh] max-w-full object-contain"
              />

              {/* Split Comparison Overlay */}
              {viewMode === 'split' && hasProcessed && (
                <>
                  <img
                    src={procUrl}
                    alt={`Refined ${item.filename}`}
                    draggable={false}
                    style={{ clipPath: `inset(0 0 0 ${sliderPos}%)` }}
                    className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                  />
                  {/* Divider Line + Handle */}
                  <div
                    style={{ left: `${sliderPos}%` }}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setIsSliding(true);
                    }}
                    className="absolute inset-y-0 z-20 w-0.5 -translate-x-1/2 cursor-ew-resize bg-white/90 shadow-[0_0_12px_rgba(0,0,0,0.8)]"
                  >
                    <div className="absolute top-1/2 left-1/2 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/80 bg-zinc-900/90 text-[10px] font-bold text-white shadow-xl">
                      ↔
                    </div>
                  </div>
                  <span className="pointer-events-none absolute top-3 left-3 z-10 rounded-full border border-white/15 bg-black/65 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                    Original
                  </span>
                  <span className="pointer-events-none absolute top-3 right-3 z-10 rounded-full border border-violet-400/35 bg-violet-950/75 px-2.5 py-0.5 text-[10px] font-medium text-violet-200 backdrop-blur">
                    Refined
                  </span>
                </>
              )}

              {/* Detection Overlays */}
              {showOverlays &&
                item.detections.map((det) => {
                  const meta = getClassificationMeta(det.classification);
                  const isSelected = config.selected_region_ids.includes(det.id);
                  const isFocused = selectedRegionId === det.id;

                  return (
                    <button
                      key={det.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedRegionId(det.id);
                        if (!det.locked) toggleRegion(det.id, det.locked);
                      }}
                      style={{
                        left: `${det.bbox.x * 100}%`,
                        top: `${det.bbox.y * 100}%`,
                        width: `${det.bbox.width * 100}%`,
                        height: `${det.bbox.height * 100}%`,
                      }}
                      className={`group absolute z-10 border-2 text-left transition-all ${meta.border} ${
                        isSelected || isFocused ? meta.fill : 'bg-transparent hover:bg-white/5'
                      } ${isFocused ? 'ring-2 ring-white/60' : ''}`}
                      title={`${det.label} (${Math.round(det.confidence * 100)}%)`}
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

              {/* Custom Draw Box Draft */}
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
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/55 backdrop-blur-sm">
                <div className="glass-panel w-72 rounded-2xl p-5 text-center">
                  <Sparkles className="mx-auto mb-2 h-6 w-6 animate-pulse text-violet-400" />
                  <p className="text-sm font-medium text-white">Applying Authorized Refinement</p>
                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 transition-all duration-300"
                      style={{ width: `${item.process_progress}%` }}
                    />
                  </div>
                  <p className="mt-2 font-[var(--font-mono)] text-xs text-violet-300">
                    {item.process_progress}%
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Inspector Sidebar */}
        <aside className="flex flex-col gap-4">
          {/* Provenance & Metadata Summary */}
          <div className="glass-panel rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-blue-400" />
                <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
                  Provenance &amp; Metadata
                </h3>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  item.provenance?.has_provenance_metadata
                    ? 'bg-blue-500/15 text-blue-300'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                }`}
              >
                {item.provenance?.has_provenance_metadata ? 'Metadata Detected' : 'No Attribution Tags'}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
              {item.provenance?.authenticity_status || 'Inspecting EXIF, PNG chunks, XMP, and C2PA signatures...'}
            </p>
            {item.provenance?.provider_signals && item.provenance.provider_signals.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {item.provenance.provider_signals.map((sig) => (
                  <span
                    key={sig}
                    className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-[var(--font-mono)] text-[10px] text-amber-300 uppercase"
                  >
                    {sig}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Detected Overlays & Classifications */}
          <div className="glass-panel rounded-2xl p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
                Detected Regions ({item.detections.length})
              </h3>
              <span className="text-[11px] text-[var(--text-muted)]">CV + Metadata</span>
            </div>

            {item.detections.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-3.5 text-center text-xs text-[var(--text-muted)]">
                No visible corner/perimeter overlays detected automatically. Use{' '}
                <strong className="text-[var(--text-secondary)]">Mark Overlay</strong> to annotate a user-owned overlay if needed.
              </div>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {item.detections.map((det) => {
                  const meta = getClassificationMeta(det.classification);
                  const checked = config.selected_region_ids.includes(det.id);
                  return (
                    <div
                      key={det.id}
                      onClick={() => setSelectedRegionId(det.id)}
                      className={`rounded-xl border p-2.5 transition-colors ${
                        selectedRegionId === det.id
                          ? 'border-[var(--border-strong)] bg-[var(--bg-subtle)]'
                          : 'border-[var(--border-hairline)] bg-transparent'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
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
                          <p className="mt-1 truncate text-xs font-medium text-[var(--text-primary)]">
                            {det.label}
                          </p>
                          <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                            {det.reason}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {det.user_created && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveCustom(det.id);
                              }}
                              className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-rose-500/15 hover:text-rose-400"
                              title="Delete custom marker"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={det.locked}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleRegion(det.id, det.locked);
                            }}
                            className={`flex h-6 w-6 items-center justify-center rounded-lg border text-xs transition-colors ${
                              det.locked
                                ? 'cursor-not-allowed border-amber-500/25 bg-amber-500/10 text-amber-400'
                                : checked
                                  ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300'
                                  : 'border-[var(--border-hairline)] text-[var(--text-muted)] hover:border-[var(--border-strong)]'
                            }`}
                            title={det.locked ? 'Protected region cannot be edited' : 'Include in authorized cleanup'}
                          >
                            {det.locked ? <Lock className="h-3 w-3" /> : checked ? <Check className="h-3.5 w-3.5" /> : null}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Authorized Editing Controls */}
          <div className="glass-panel rounded-2xl p-4">
            <div className="mb-3 flex items-center gap-2">
              <Sliders className="h-4 w-4 text-violet-400" />
              <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
                Authorized Refinement Controls
              </h3>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
                  Cleanup Method (for selected editable regions)
                </label>
                <select
                  value={config.cleanup_method}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      cleanup_method: e.target.value as EditConfig['cleanup_method'],
                    }))
                  }
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-primary)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-violet-500"
                >
                  <option value="inpaint_telea">OpenCV Telea Inpainting (Fast)</option>
                  <option value="inpaint_ns">OpenCV Navier-Stokes Inpainting</option>
                  <option value="soft_blur">Feathered Soft Blur / Redact</option>
                  <option value="none">None (Tonal Refinement Only)</option>
                </select>
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Edge Feather</span>
                  <span className="font-[var(--font-mono)] text-[var(--text-muted)]">{config.feather_px} px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={16}
                  step={1}
                  value={config.feather_px}
                  onChange={(e) => setConfig((p) => ({ ...p, feather_px: Number(e.target.value) }))}
                  className="studio-range w-full"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px]">
                  <span className="text-[var(--text-secondary)]">Exposure</span>
                  <span className="font-[var(--font-mono)] text-[var(--text-muted)]">
                    {config.exposure > 0 ? `+${config.exposure}` : config.exposure}
                  </span>
                </div>
                <input
                  type="range"
                  min={-40}
                  max={40}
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
                  min={0.6}
                  max={1.4}
                  step={0.05}
                  value={config.contrast}
                  onChange={(e) => setConfig((p) => ({ ...p, contrast: Number(e.target.value) }))}
                  className="studio-range w-full"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Sharpness</span>
                    <span className="font-[var(--font-mono)] text-[var(--text-muted)]">{config.sharpness.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={config.sharpness}
                    onChange={(e) => setConfig((p) => ({ ...p, sharpness: Number(e.target.value) }))}
                    className="studio-range w-full"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-[var(--text-secondary)]">Denoise</span>
                    <span className="font-[var(--font-mono)] text-[var(--text-muted)]">{config.denoise}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={1}
                    value={config.denoise}
                    onChange={(e) => setConfig((p) => ({ ...p, denoise: Number(e.target.value) }))}
                    className="studio-range w-full"
                  />
                </div>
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
                onClick={handleApplyProcess}
                className="flex-1 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-violet-950/40 transition-opacity hover:opacity-95 disabled:opacity-45"
              >
                {item.status === 'Processing' ? 'Processing...' : 'Apply Authorized Edits'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleReset}
                title="Reset edits"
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
