import { useCallback, useEffect, useRef, useState } from 'react';
import {
  bulkProcess,
  bulkRetry,
  clearSession,
  deleteMediaItem,
  fetchState,
  retryMediaItem,
  updateSettings,
  uploadFilesWithProgress,
} from './api';
import { BulkProcessingView } from './components/BulkProcessingView';
import { HistoryView } from './components/HistoryView';
import { ImageWorkspace } from './components/ImageWorkspace';
import { Navbar } from './components/Navbar';
import { SettingsView } from './components/SettingsView';
import { UploadWorkspace } from './components/UploadWorkspace';
import { VideoWorkspace } from './components/VideoWorkspace';
import type {
  AppSettings,
  EngineCapabilities,
  MediaItem,
  NavTab,
  PendingUploadItem,
  QueueStats,
} from './types';

const EMPTY_STATS: QueueStats = {
  total: 0,
  counts: {
    uploaded: 0,
    analysing: 0,
    detection_complete: 0,
    ready_for_review: 0,
    processing: 0,
    completed: 0,
    failed: 0,
  },
  successful: 0,
  failed: 0,
  ready: 0,
  active: 0,
  overall_progress: 0,
};

const DEFAULT_SETTINGS: AppSettings = {
  sensitivity: 'balanced',
  default_cleanup_method: 'inpaint_telea',
  preserve_metadata: true,
  preserve_audio: true,
  preserve_fps: true,
  max_workers: 2,
};

const DEFAULT_CAPABILITIES: EngineCapabilities = {
  implemented_locally: [],
  requires_ai_model: [],
};

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [items, setItems] = useState<MediaItem[]>([]);
  const [stats, setStats] = useState<QueueStats>(EMPTY_STATS);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [capabilities, setCapabilities] = useState<EngineCapabilities>(DEFAULT_CAPABILITIES);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);

  const [pendingUploads, setPendingUploads] = useState<PendingUploadItem[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [busyBulk, setBusyBulk] = useState(false);

  const hasActiveJobs = items.some(
    (it) => it.status === 'Uploaded' || it.status === 'Analysing' || it.status === 'Processing',
  );
  const activeJobsRef = useRef(hasActiveJobs);
  activeJobsRef.current = hasActiveJobs;

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.remove('dark');
      root.classList.add('light');
    } else {
      root.classList.remove('light');
      root.classList.add('dark');
    }
  }, [theme]);

  const syncState = useCallback(async () => {
    try {
      const data = await fetchState();
      setItems(data.items);
      setStats(data.stats);
      setSettings(data.settings);
      setCapabilities(data.engine_capabilities);
    } catch {
      // Keep UI responsive even if a poll tick momentarily misses
    }
  }, []);

  useEffect(() => {
    syncState();
    const timer = window.setInterval(() => {
      if (activeJobsRef.current) {
        syncState();
      }
    }, 900);
    return () => window.clearInterval(timer);
  }, [syncState]);

  const handleUploadFiles = async (entries: { file: File; relativePath: string }[]) => {
    if (entries.length === 0) return;
    setUploadError(null);

    const pending: PendingUploadItem[] = entries.map((e, i) => ({
      tempId: `${Date.now()}_${i}`,
      filename: e.file.name,
      relativePath: e.relativePath,
      sizeBytes: e.file.size,
      format: (e.file.name.split('.').pop() || '').toUpperCase(),
      progress: 0,
    }));
    setPendingUploads(pending);

    try {
      const res = await uploadFilesWithProgress(entries, (pct) => {
        setPendingUploads((prev) => prev.map((p) => ({ ...p, progress: pct })));
      });
      setPendingUploads([]);
      if (res.rejected && res.rejected.length > 0) {
        setUploadError(
          `${res.rejected.length} unsupported/invalid file(s) skipped: ${res.rejected[0].reason}`,
        );
      }
      await syncState();
      if (res.items.length === 1) {
        setActiveItemId(res.items[0].id);
        setActiveTab('workspace');
      } else if (res.items.length > 1) {
        setActiveTab('processing');
      }
    } catch (err) {
      setPendingUploads([]);
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleOpenWorkspace = (id: string) => {
    setActiveItemId(id);
    setActiveTab('workspace');
  };

  const handleRemoveItem = async (id: string) => {
    await deleteMediaItem(id);
    if (activeItemId === id) {
      setActiveItemId(null);
      if (activeTab === 'workspace') setActiveTab('dashboard');
    }
    await syncState();
  };

  const handleItemUpdated = (updated: MediaItem) => {
    setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
    syncState();
  };

  const handleBulkProcess = async () => {
    try {
      setBusyBulk(true);
      await bulkProcess(true);
      await syncState();
    } finally {
      setBusyBulk(false);
    }
  };

  const handleBulkRetry = async () => {
    try {
      setBusyBulk(true);
      await bulkRetry();
      await syncState();
    } finally {
      setBusyBulk(false);
    }
  };

  const handleRetryItem = async (id: string) => {
    await retryMediaItem(id);
    await syncState();
  };

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    const next = await updateSettings(patch);
    setSettings(next);
  };

  const handleClearSession = async () => {
    await clearSession();
    setActiveItemId(null);
    setActiveTab('dashboard');
    await syncState();
  };

  const activeItem = items.find((it) => it.id === activeItemId) || null;

  return (
    <div className="relative min-h-screen">
      <div className="studio-ambient" />
      <div className="relative z-10 flex min-h-screen flex-col">
        <Navbar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          stats={stats}
          historyCount={items.length}
          hasActiveWorkspace={Boolean(activeItem)}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        />

        <main className="flex-1">
          {activeTab === 'dashboard' && (
            <UploadWorkspace
              items={items}
              pendingUploads={pendingUploads}
              uploadError={uploadError}
              onDismissError={() => setUploadError(null)}
              onUploadFiles={handleUploadFiles}
              onOpenWorkspace={handleOpenWorkspace}
              onRemoveItem={handleRemoveItem}
              onGoToProcessing={() => setActiveTab('processing')}
            />
          )}

          {activeTab === 'processing' && (
            <BulkProcessingView
              items={items}
              stats={stats}
              busyBulk={busyBulk}
              onBulkProcess={handleBulkProcess}
              onBulkRetry={handleBulkRetry}
              onRetryItem={handleRetryItem}
              onOpenWorkspace={handleOpenWorkspace}
              onRemoveItem={handleRemoveItem}
              onGoToUpload={() => setActiveTab('dashboard')}
            />
          )}

          {activeTab === 'workspace' && activeItem && (
            activeItem.media_type === 'image' ? (
              <ImageWorkspace
                item={activeItem}
                onItemUpdated={handleItemUpdated}
                onBack={() => setActiveTab('processing')}
              />
            ) : (
              <VideoWorkspace
                item={activeItem}
                onItemUpdated={handleItemUpdated}
                onBack={() => setActiveTab('processing')}
              />
            )
          )}

          {activeTab === 'history' && (
            <HistoryView
              items={items}
              onOpenWorkspace={handleOpenWorkspace}
              onClearSession={handleClearSession}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              capabilities={capabilities}
              onUpdateSettings={handleUpdateSettings}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
