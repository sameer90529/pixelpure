import {
  Archive,
  ArrowUpRight,
  CheckCircle2,
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  Play,
  RefreshCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { getBulkZipUrl, getDownloadUrl } from '../api';
import type { MediaItem, QueueStats } from '../types';
import { formatBytes } from '../utils';
import { StatusBadge } from './StatusBadge';

interface BulkProcessingViewProps {
  items: MediaItem[];
  stats: QueueStats;
  busyBulk: boolean;
  onBulkProcess: () => void;
  onBulkRetry: () => void;
  onRetryItem: (id: string) => void;
  onOpenWorkspace: (id: string) => void;
  onRemoveItem: (id: string) => void;
  onGoToUpload: () => void;
}

export function BulkProcessingView({
  items,
  stats,
  busyBulk,
  onBulkProcess,
  onBulkRetry,
  onRetryItem,
  onOpenWorkspace,
  onRemoveItem,
  onGoToUpload,
}: BulkProcessingViewProps) {
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-violet-400 uppercase">
            Batch &amp; Folder Pipeline
          </p>
          <h1 className="mt-1 font-[var(--font-display)] text-2xl font-semibold text-[var(--text-primary)] sm:text-3xl">
            Processing Queue
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Background local processing across uploaded images, videos, and folder batches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {stats.failed > 0 && (
            <button
              type="button"
              disabled={busyBulk}
              onClick={onBulkRetry}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/12 px-4 py-2 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-45"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Failed ({stats.failed})
            </button>
          )}
          <button
            type="button"
            disabled={busyBulk || stats.ready === 0}
            onClick={onBulkProcess}
            className="inline-flex items-center gap-2 rounded-xl border border-violet-500/40 bg-violet-500/15 px-4 py-2 text-xs font-semibold text-violet-200 transition-colors hover:bg-violet-500/25 disabled:opacity-45"
          >
            <Play className="h-3.5 w-3.5" />
            Process Ready ({stats.ready})
          </button>
          {stats.successful > 0 && (
            <a
              href={getBulkZipUrl()}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-violet-950/40 transition-opacity hover:opacity-95"
            >
              <Archive className="h-3.5 w-3.5" />
              Download ZIP ({stats.successful})
            </a>
          )}
        </div>
      </div>

      {/* Summary Metrics + Overall Progress */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Total Queued</div>
          <div className="mt-1 font-[var(--font-mono)] text-2xl font-semibold text-[var(--text-primary)]">
            {stats.total}
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-medium text-[var(--text-muted)]">Overall Progress</div>
          <div className="mt-1 font-[var(--font-mono)] text-2xl font-semibold text-violet-300">
            {stats.overall_progress}%
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            Successful
          </div>
          <div className="mt-1 font-[var(--font-mono)] text-2xl font-semibold text-emerald-400">
            {stats.successful}
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-muted)]">
            <XCircle className="h-3.5 w-3.5 text-rose-400" />
            Failed
          </div>
          <div className="mt-1 font-[var(--font-mono)] text-2xl font-semibold text-rose-400">
            {stats.failed}
          </div>
        </div>
      </div>

      {/* Overall Progress Bar */}
      {stats.total > 0 && (
        <div className="glass-panel mt-4 rounded-2xl p-4">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="text-[var(--text-secondary)]">
              Batch Pipeline Completion ({stats.successful} / {stats.total} completed)
            </span>
            <span className="font-[var(--font-mono)] text-[var(--text-primary)]">
              {stats.overall_progress}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 via-indigo-500 to-blue-500 transition-all duration-300"
              style={{ width: `${stats.overall_progress}%` }}
            />
          </div>
        </div>
      )}

      {/* Queue List */}
      {items.length === 0 ? (
        <div className="glass-panel mt-8 flex flex-col items-center justify-center rounded-3xl p-12 text-center">
          <Layers className="mb-3 h-10 w-10 text-[var(--text-muted)]" />
          <h3 className="font-[var(--font-display)] text-base font-medium text-[var(--text-primary)]">
            No media in the current queue
          </h3>
          <p className="mt-1 max-w-md text-xs text-[var(--text-muted)]">
            Upload individual images, videos, or an entire folder from the Dashboard to start automatic analysis and batch refinement.
          </p>
          <button
            type="button"
            onClick={onGoToUpload}
            className="mt-5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2 text-xs font-semibold text-white"
          >
            Go to Upload Workspace
          </button>
        </div>
      ) : (
        <div className="mt-6 space-y-2.5">
          {items.map((item) => {
            const pct =
              item.status === 'Analysing'
                ? item.analysis_progress
                : item.status === 'Processing'
                  ? item.process_progress
                  : item.status === 'Completed'
                    ? 100
                    : item.status === 'Ready for Review' || item.status === 'Detection Complete'
                      ? 50
                      : 0;
            const lockedCount = item.detections.filter((d) => d.locked).length;
            const editableCount = item.detections.filter((d) => !d.locked).length;

            return (
              <div
                key={item.id}
                className="glass-panel flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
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
                      <span className="text-xs text-[var(--text-muted)]">{formatBytes(item.size_bytes)}</span>
                      {item.metadata?.width && item.metadata?.height && (
                        <span className="font-[var(--font-mono)] text-[11px] text-[var(--text-muted)]">
                          {item.metadata.width}×{item.metadata.height}
                        </span>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-3">
                      <StatusBadge status={item.status} />
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {editableCount} editable · {lockedCount} protected
                      </span>
                      {item.error && <span className="text-[11px] text-rose-400">{item.error}</span>}
                    </div>

                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            item.status === 'Failed'
                              ? 'bg-rose-500'
                              : item.status === 'Completed'
                                ? 'bg-emerald-500'
                                : 'bg-gradient-to-r from-violet-500 to-blue-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="w-9 text-right font-[var(--font-mono)] text-[10px] text-[var(--text-muted)]">
                        {pct}%
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {item.status === 'Failed' && (
                    <button
                      type="button"
                      onClick={() => onRetryItem(item.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/12 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry
                    </button>
                  )}
                  {item.status === 'Completed' && item.output_filename && (
                    <a
                      href={getDownloadUrl(item.id, 'processed')}
                      className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Result
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenWorkspace(item.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                  >
                    Studio
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    className="rounded-xl border border-[var(--border-hairline)] p-1.5 text-[var(--text-muted)] hover:border-rose-500/35 hover:text-rose-400"
                    title="Remove"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
