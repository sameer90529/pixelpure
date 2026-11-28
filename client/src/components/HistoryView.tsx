import { useState } from 'react';
import { ArrowUpRight, Clock, Download, Film, Image as ImageIcon, Trash2 } from 'lucide-react';
import { getDownloadUrl } from '../api';
import type { MediaItem } from '../types';
import { formatBytes } from '../utils';
import { StatusBadge } from './StatusBadge';

interface HistoryViewProps {
  items: MediaItem[];
  onOpenWorkspace: (id: string) => void;
  onClearSession: () => void;
}

export function HistoryView({ items, onOpenWorkspace, onClearSession }: HistoryViewProps) {
  const [filter, setFilter] = useState<'all' | 'image' | 'video' | 'completed'>('all');

  const filtered = items.filter((it) => {
    if (filter === 'image') return it.media_type === 'image';
    if (filter === 'video') return it.media_type === 'video';
    if (filter === 'completed') return it.status === 'Completed';
    return true;
  });

  return (
    <div className="mx-auto max-w-[1220px] px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-violet-400 uppercase">
            Ephemeral Local Session
          </p>
          <h1 className="mt-1 font-[var(--font-display)] text-2xl font-semibold text-[var(--text-primary)] sm:text-3xl">
            Session History
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Files live strictly in local temporary storage for this session with no database persistence.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1">
            {(['all', 'image', 'video', 'completed'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded-lg px-3 py-1 text-xs font-medium capitalize transition-colors ${
                  filter === f
                    ? 'bg-violet-600 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearSession}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear Session
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="glass-panel mt-8 flex flex-col items-center justify-center rounded-3xl p-12 text-center">
          <Clock className="mb-3 h-10 w-10 text-[var(--text-muted)]" />
          <h3 className="font-[var(--font-display)] text-base font-medium text-[var(--text-primary)]">
            No matching session items
          </h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Uploaded media and completed authorized refinements appear here during your active session.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => (
            <div key={item.id} className="glass-panel flex flex-col justify-between rounded-2xl p-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]">
                      {item.media_type === 'image' ? (
                        <ImageIcon className="h-4 w-4 text-violet-400" />
                      ) : (
                        <Film className="h-4 w-4 text-blue-400" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {item.filename}
                      </div>
                      <div className="font-[var(--font-mono)] text-[11px] text-[var(--text-muted)]">
                        {item.format} · {formatBytes(item.size_bytes)}
                      </div>
                    </div>
                  </div>
                  <StatusBadge status={item.status} />
                </div>

                <div className="mt-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-2.5 text-[11px] text-[var(--text-secondary)]">
                  <div>
                    Dimensions:{' '}
                    <span className="font-[var(--font-mono)] text-[var(--text-primary)]">
                      {item.metadata?.width && item.metadata?.height
                        ? `${item.metadata.width}×${item.metadata.height}`
                        : 'Pending'}
                    </span>
                  </div>
                  <div className="mt-1">
                    Detections: {item.detections.length} (
                    {item.detections.filter((d) => d.locked).length} protected)
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenWorkspace(item.id)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  Open Studio
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
                {item.status === 'Completed' && item.output_filename && (
                  <a
                    href={getDownloadUrl(item.id, 'processed')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-3 py-2 text-xs font-semibold text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
