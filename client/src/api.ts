import type {
  AppSettings,
  EditConfig,
  EngineCapabilities,
  MediaItem,
  NormalizedBBox,
  QueueStats,
} from './types';

export interface StateResponse {
  items: MediaItem[];
  stats: QueueStats;
  settings: AppSettings;
  engine_capabilities: EngineCapabilities;
}

export interface UploadResponse {
  items: MediaItem[];
  rejected: { filename: string; reason: string }[];
  stats: QueueStats;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function fetchState(): Promise<StateResponse> {
  const res = await fetch('/api/state');
  return parseJson<StateResponse>(res);
}

export async function fetchMediaItem(id: string): Promise<MediaItem> {
  const res = await fetch(`/api/media/${id}`);
  const data = await parseJson<{ item: MediaItem }>(res);
  return data.item;
}

export function uploadFilesWithProgress(
  entries: { file: File; relativePath: string }[],
  onProgress: (percent: number) => void,
): Promise<UploadResponse> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    for (const entry of entries) {
      formData.append('files', entry.file, entry.file.name);
      formData.append('relative_paths', entry.relativePath || entry.file.name);
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload', true);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress(100);
          resolve(parsed as UploadResponse);
        } else {
          reject(new Error(parsed.error || `Upload failed with status ${xhr.status}`));
        }
      } catch {
        reject(new Error(`Invalid server response (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading files to Flask backend.'));
    xhr.send(formData);
  });
}

export async function deleteMediaItem(id: string): Promise<void> {
  const res = await fetch(`/api/media/${id}`, { method: 'DELETE' });
  await parseJson(res);
}

export async function addCustomRegion(
  id: string,
  bbox: NormalizedBBox,
  label?: string,
): Promise<MediaItem> {
  const res = await fetch(`/api/media/${id}/regions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'add', bbox, label }),
  });
  const data = await parseJson<{ item: MediaItem }>(res);
  return data.item;
}

export async function removeCustomRegion(id: string, regionId: string): Promise<MediaItem> {
  const res = await fetch(`/api/media/${id}/regions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'remove', region_id: regionId }),
  });
  const data = await parseJson<{ item: MediaItem }>(res);
  return data.item;
}

export async function processMediaItem(id: string, editConfig: Partial<EditConfig>): Promise<MediaItem> {
  const res = await fetch(`/api/media/${id}/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(editConfig),
  });
  const data = await parseJson<{ item: MediaItem }>(res);
  return data.item;
}

export async function resetMediaItem(id: string): Promise<MediaItem> {
  const res = await fetch(`/api/media/${id}/reset`, { method: 'POST' });
  const data = await parseJson<{ item: MediaItem }>(res);
  return data.item;
}

export async function retryMediaItem(id: string): Promise<MediaItem> {
  const res = await fetch(`/api/media/${id}/retry`, { method: 'POST' });
  const data = await parseJson<{ item: MediaItem }>(res);
  return data.item;
}

export async function bulkProcess(autoSelectAuthorized = true): Promise<string[]> {
  const res = await fetch('/api/bulk/process', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auto_select_authorized: autoSelectAuthorized }),
  });
  const data = await parseJson<{ queued: string[] }>(res);
  return data.queued;
}

export async function bulkRetry(): Promise<string[]> {
  const res = await fetch('/api/bulk/retry', { method: 'POST' });
  const data = await parseJson<{ retried: string[] }>(res);
  return data.retried;
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = await parseJson<{ settings: AppSettings }>(res);
  return data.settings;
}

export async function clearSession(): Promise<void> {
  const res = await fetch('/api/session/clear', { method: 'POST' });
  await parseJson(res);
}

export function getOriginalUrl(id: string, version?: number): string {
  return `/api/media/${id}/original${version ? `?v=${version}` : ''}`;
}

export function getProcessedUrl(id: string, version?: number): string {
  return `/api/media/${id}/processed${version ? `?v=${version}` : ''}`;
}

export function getDownloadUrl(id: string, type: 'processed' | 'original' = 'processed'): string {
  return `/api/media/${id}/download?type=${type}`;
}

export function getFrameUrl(id: string, filename: string): string {
  return `/api/media/${id}/frames/${encodeURIComponent(filename)}`;
}

export function getExtractFrameUrl(
  id: string,
  timeSec: number,
  source: 'original' | 'processed' = 'original',
  download = false,
): string {
  return `/api/media/${id}/extract-frame?time=${timeSec.toFixed(3)}&source=${source}&download=${download ? '1' : '0'}`;
}

export function getBulkZipUrl(): string {
  return '/api/bulk/download-zip';
}
