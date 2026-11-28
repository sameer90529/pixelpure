import type { DetectionClassification, MediaStatus } from './types';

export function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(seconds?: number | null): string {
  if (seconds === undefined || seconds === null || Number.isNaN(seconds)) return '00:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
}

export function getStatusStyle(status: MediaStatus): {
  bg: string;
  text: string;
  border: string;
  dot: string;
} {
  switch (status) {
    case 'Uploaded':
      return {
        bg: 'bg-slate-500/10',
        text: 'text-slate-300',
        border: 'border-slate-500/25',
        dot: 'bg-slate-400',
      };
    case 'Analysing':
      return {
        bg: 'bg-blue-500/12',
        text: 'text-blue-400',
        border: 'border-blue-500/30',
        dot: 'bg-blue-400 animate-pulse',
      };
    case 'Detection Complete':
    case 'Ready for Review':
      return {
        bg: 'bg-violet-500/12',
        text: 'text-violet-300',
        border: 'border-violet-500/30',
        dot: 'bg-violet-400',
      };
    case 'Processing':
      return {
        bg: 'bg-indigo-500/15',
        text: 'text-indigo-300',
        border: 'border-indigo-400/35',
        dot: 'bg-indigo-400 animate-pulse',
      };
    case 'Completed':
      return {
        bg: 'bg-emerald-500/12',
        text: 'text-emerald-400',
        border: 'border-emerald-500/30',
        dot: 'bg-emerald-400',
      };
    case 'Failed':
      return {
        bg: 'bg-rose-500/12',
        text: 'text-rose-400',
        border: 'border-rose-500/30',
        dot: 'bg-rose-400',
      };
  }
}

export function getClassificationMeta(cls: DetectionClassification): {
  title: string;
  shortTitle: string;
  border: string;
  fill: string;
  badgeBg: string;
  badgeText: string;
  accentHex: string;
} {
  switch (cls) {
    case 'provider_attribution':
      return {
        title: 'Provider Attribution',
        shortTitle: 'Protected Attribution',
        border: 'border-amber-400/80',
        fill: 'bg-amber-400/10',
        badgeBg: 'bg-amber-500/15 border-amber-500/35',
        badgeText: 'text-amber-300',
        accentHex: '#fbbf24',
      };
    case 'provenance_marker':
      return {
        title: 'Provenance Marker',
        shortTitle: 'Provenance Preserved',
        border: 'border-blue-400/80',
        fill: 'bg-blue-400/10',
        badgeBg: 'bg-blue-500/15 border-blue-500/35',
        badgeText: 'text-blue-300',
        accentHex: '#60a5fa',
      };
    case 'user_editable_overlay':
      return {
        title: 'User-Editable Overlay',
        shortTitle: 'Authorized Editable',
        border: 'border-emerald-400/80',
        fill: 'bg-emerald-400/10',
        badgeBg: 'bg-emerald-500/15 border-emerald-500/35',
        badgeText: 'text-emerald-300',
        accentHex: '#34d399',
      };
  }
}

const SUPPORTED_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.mp4', '.mov', '.webm']);

export function isSupportedFilename(name: string): boolean {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return false;
  return SUPPORTED_EXT.has(name.slice(dot).toLowerCase());
}

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
  createReader?: () => {
    readEntries: (cb: (entries: FileSystemEntryLike[]) => void, err?: (e: unknown) => void) => void;
  };
}

async function readAllDirectoryEntries(entry: FileSystemEntryLike): Promise<FileSystemEntryLike[]> {
  if (!entry.createReader) return [];
  const reader = entry.createReader();
  const collected: FileSystemEntryLike[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntryLike[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (!batch.length) break;
    collected.push(...batch);
  }
  return collected;
}

async function traverseEntry(
  entry: FileSystemEntryLike,
  prefix = '',
): Promise<{ file: File; relativePath: string }[]> {
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => {
      entry.file!(resolve, reject);
    });
    const rel = prefix ? `${prefix}/${file.name}` : file.name;
    return [{ file, relativePath: rel }];
  }
  if (entry.isDirectory) {
    const children = await readAllDirectoryEntries(entry);
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const nested = await Promise.all(children.map((ch) => traverseEntry(ch, nextPrefix)));
    return nested.flat();
  }
  return [];
}

export async function extractDroppedFiles(
  dataTransfer: DataTransfer,
): Promise<{ file: File; relativePath: string }[]> {
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map(
      (it) =>
        (it as unknown as { webkitGetAsEntry?: () => FileSystemEntryLike | null }).webkitGetAsEntry?.() ??
        null,
    )
    .filter((e): e is FileSystemEntryLike => e !== null);

  if (entries.length > 0) {
    const traversed = await Promise.all(entries.map((ent) => traverseEntry(ent)));
    return traversed.flat();
  }

  return Array.from(dataTransfer.files || []).map((file) => ({
    file,
    relativePath: file.webkitRelativePath || file.name,
  }));
}
