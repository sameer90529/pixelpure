import { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Film,
  FolderUp,
  Image as ImageIcon,
  Layers,
  Lock,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import type { MediaItem, PendingUploadItem } from '../types';
import { extractDroppedFiles, formatBytes, isSupportedFilename } from '../utils';
import { StatusBadge } from './StatusBadge';

interface UploadWorkspaceProps {
  items: MediaItem[];
  pendingUploads: PendingUploadItem[];
  uploadError: string | null;
  onDismissError: () => void;
  onUploadFiles: (entries: { file: File; relativePath: string }[]) => void;
  onOpenWorkspace: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onGoToProcessing: () => void;
}

export function UploadWorkspace({
  items,
  pendingUploads,
  uploadError,
  onDismissError,
  onUploadFiles,
  onOpenWorkspace,
  onRemoveItem,
  onGoToProcessing,
}: UploadWorkspaceProps) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFileList = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const entries = Array.from(fileList)
      .filter((f) => isSupportedFilename(f.name) || fileList.length === 1)
      .map((file) => ({
        file,
        relativePath: file.webkitRelativePath || file.name,
      }));
    if (entries.length > 0) {
      onUploadFiles(entries);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const extracted = await extractDroppedFiles(e.dataTransfer);
    if (extracted.length === 0) return;
    const supported = extracted.filter((x) => isSupportedFilename(x.file.name));
    onUploadFiles(supported.length > 0 ? supported : extracted);
  };

  const recentItems = items.slice(0, 8);

  return (
    <div className="mx-auto max-w-[1220px] px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      {/* Hero Header */}
      <section className="mx-auto max-w-2xl text-center">
        <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-violet-500/25 bg-violet-500/10 px-3.5 py-1 text-xs font-medium text-violet-300">
          <ShieldCheck className="h-3.5 w-3.5 text-violet-400" />
          Provenance-Safe Media Inspection &amp; Authorized Cleanup
        </div>
        <h1 className="font-[var(--font-display)] text-4xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-5xl lg:text-[54px] lg:leading-[1.08]">
          Your Media.{' '}
          <span className="bg-gradient-to-r from-violet-400 via-indigo-300 to-blue-400 bg-clip-text text-transparent">
            Refined.
          </span>
        </h1>
        <p className="mt-4 text-base leading-relaxed text-[var(--text-secondary)] sm:text-lg">
          An intelligent workspace for analysing and refining images and videos.
        </p>
      </section>

      {/* Hidden Inputs */}
      <input
        ref={imageInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFileList(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept=".mp4,.mov,.webm"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFileList(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={(e) => {
          handleFileList(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Centered Glassmorphic Upload Workspace */}
      <section className="mx-auto mt-10 max-w-4xl">
        <div
          onDragEnter={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            if (e.currentTarget === e.target) setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={`glass-panel relative overflow-hidden rounded-3xl p-7 transition-all duration-300 sm:p-10 ${
            isDragging
              ? 'border-violet-400/70 ring-2 ring-violet-500/30'
              : 'hover:border-[var(--border-strong)]'
          }`}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/40 to-transparent" />

          <div className="flex flex-col items-center text-center">
            <div
              className={`mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border transition-transform duration-300 ${
                isDragging
                  ? 'scale-110 border-violet-400/60 bg-violet-500/20 text-violet-300'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              <UploadCloud className="h-7 w-7" />
            </div>

            <h2 className="font-[var(--font-display)] text-lg font-medium text-[var(--text-primary)]">
              {isDragging ? 'Release to queue media for analysis' : 'Drop images, videos, or entire folders here'}
            </h2>
            <p className="mt-1.5 text-xs text-[var(--text-muted)]">
              Supports <span className="font-[var(--font-mono)] text-[var(--text-secondary)]">PNG, JPG, JPEG, WEBP, MP4, MOV, WEBM</span> — analysed automatically in local temporary storage.
            </p>

            {/* Three Upload Methods */}
            <div className="mt-7 grid w-full max-w-2xl grid-cols-1 gap-3 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className="group flex items-center justify-center gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-3.5 text-sm font-medium text-[var(--text-primary)] transition-all duration-200 hover:-translate-y-0.5 hover:border-violet-500/45 hover:bg-violet-500/10"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-500/15 text-violet-400 transition-colors group-hover:bg-violet-500/25">
                  <ImageIcon className="h-4 w-4" />
                </span>
                <div className="text-left">
                  <div className="leading-tight">Upload Image</div>
                  <div className="text-[11px] font-normal text-[var(--text-muted)]">PNG, JPG, WEBP</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => videoInputRef.current?.click()}
                className="group flex items-center justify-center gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-3.5 text-sm font-medium text-[var(--text-primary)] transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-500/45 hover:bg-blue-500/10"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400 transition-colors group-hover:bg-blue-500/25">
                  <Film className="h-4 w-4" />
                </span>
                <div className="text-left">
                  <div className="leading-tight">Upload Video</div>
                  <div className="text-[11px] font-normal text-[var(--text-muted)]">MP4, MOV, WEBM</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="group flex items-center justify-center gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-3.5 text-sm font-medium text-[var(--text-primary)] transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-400/45 hover:bg-indigo-500/10"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400 transition-colors group-hover:bg-indigo-500/25">
                  <FolderUp className="h-4 w-4" />
                </span>
                <div className="text-left">
                  <div className="leading-tight">Upload Folder</div>
                  <div className="text-[11px] font-normal text-[var(--text-muted)]">Bulk mixed batch</div>
                </div>
              </button>
            </div>
          </div>

          {/* Provenance Integrity Bar */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border-t border-[var(--border-hairline)] pt-5 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-amber-400" />
              Provider Attribution Preserved
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-blue-400" />
              C2PA / EXIF Provenance Retained
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              Authorized User Overlays Editable
            </span>
          </div>
        </div>

        {uploadError && (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{uploadError}</span>
            </div>
            <button
              type="button"
              onClick={onDismissError}
              className="rounded-lg px-2 py-1 text-[11px] font-medium hover:bg-rose-500/20"
            >
              Dismiss
            </button>
          </div>
        )}
      </section>

      {/* Active Upload Progress */}
      {pendingUploads.length > 0 && (
        <section className="mx-auto mt-8 max-w-4xl">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
              Transferring to Local Workspace ({pendingUploads.length})
            </h3>
          </div>
          <div className="space-y-2.5">
            {pendingUploads.map((up) => (
              <div
                key={up.tempId}
                className="glass-panel flex items-center justify-between gap-4 rounded-2xl px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                      {up.relativePath}
                    </span>
                    <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-[var(--font-mono)] text-[10px] text-[var(--text-muted)]">
                      {up.format}
                    </span>
                    <span className="text-xs text-[var(--text-muted)]">{formatBytes(up.sizeBytes)}</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 transition-all duration-200"
                      style={{ width: `${up.progress}%` }}
                    />
                  </div>
                </div>
                <span className="font-[var(--font-mono)] text-xs text-violet-300">{up.progress}%</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Multiple-File Queue Preview */}
      {recentItems.length > 0 && (
        <section className="mx-auto mt-10 max-w-4xl">
          <div className="mb-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-violet-400" />
              <h3 className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                Active Media Queue ({items.length})
              </h3>
            </div>
            {items.length > 1 && (
              <button
                type="button"
                onClick={onGoToProcessing}
                className="inline-flex items-center gap-1 text-xs font-medium text-violet-400 transition-colors hover:text-violet-300"
              >
                Open Bulk Processing Queue
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            {recentItems.map((item) => {
              const activePct =
                item.status === 'Analysing'
                  ? item.analysis_progress
                  : item.status === 'Processing'
                    ? item.process_progress
                    : item.status === 'Completed'
                      ? 100
                      : item.status === 'Ready for Review' || item.status === 'Detection Complete'
                        ? 100
                        : 0;
              const lockedCount = item.detections.filter((d) => d.locked).length;
              const editableCount = item.detections.filter((d) => !d.locked).length;

              return (
                <div
                  key={item.id}
                  className="glass-panel group flex flex-col gap-3 rounded-2xl p-4 transition-colors hover:border-[var(--border-strong)] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                      {item.media_type === 'image' ? (
                        <ImageIcon className="h-4 w-4 text-violet-400" />
                      ) : (
                        <Film className="h-4 w-4 text-blue-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                          {item.relative_path || item.filename}
                        </span>
                        <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-[var(--font-mono)] text-[10px] text-[var(--text-muted)]">
                          {item.format}
                        </span>
                        <span className="text-xs text-[var(--text-muted)]">
                          {formatBytes(item.size_bytes)}
                        </span>
                        {item.metadata?.width && item.metadata?.height && (
                          <span className="font-[var(--font-mono)] text-[11px] text-[var(--text-muted)]">
                            {item.metadata.width}×{item.metadata.height}
                          </span>
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-3">
                        <StatusBadge status={item.status} />
                        {item.status !== 'Uploaded' && item.status !== 'Analysing' && item.status !== 'Failed' && (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {editableCount} editable · {lockedCount} protected
                          </span>
                        )}
                        {item.error && (
                          <span className="truncate text-[11px] text-rose-400">{item.error}</span>
                        )}
                      </div>

                      {(item.status === 'Analysing' || item.status === 'Processing') && (
                        <div className="mt-2 flex items-center gap-2">
                          <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 transition-all duration-300"
                              style={{ width: `${activePct}%` }}
                            />
                          </div>
                          <span className="font-[var(--font-mono)] text-[10px] text-[var(--text-secondary)]">
                            {activePct}%
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenWorkspace(item.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/35 bg-violet-500/12 px-3.5 py-2 text-xs font-medium text-violet-300 transition-colors hover:bg-violet-500/20"
                    >
                      Open Studio
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      title="Remove file from session"
                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-hairline)] text-[var(--text-muted)] transition-colors hover:border-rose-500/35 hover:bg-rose-500/10 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
