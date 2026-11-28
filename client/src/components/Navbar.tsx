import {
  Activity,
  Clock,
  LayoutGrid,
  Moon,
  Settings,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type { NavTab, QueueStats } from '../types';

interface NavbarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  stats: QueueStats;
  historyCount: number;
  hasActiveWorkspace: boolean;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

export function Navbar({
  activeTab,
  onSelectTab,
  stats,
  historyCount,
  hasActiveWorkspace,
  theme,
  onToggleTheme,
}: NavbarProps) {
  const navItems: { id: NavTab; label: string; icon: typeof LayoutGrid; badge?: string | number }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
    {
      id: 'processing',
      label: 'Processing',
      icon: Activity,
      badge: stats.total > 0 ? (stats.active > 0 ? `${stats.active} live` : stats.total) : undefined,
    },
    ...(hasActiveWorkspace
      ? [{ id: 'workspace' as NavTab, label: 'Studio', icon: SlidersHorizontal }]
      : []),
    {
      id: 'history',
      label: 'History',
      icon: Clock,
      badge: historyCount > 0 ? historyCount : undefined,
    },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border-hairline)] glass-elevated">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={() => onSelectTab('dashboard')}
          className="group flex items-center gap-3 text-left focus:outline-none"
        >
          <div className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-gradient-to-br from-violet-500/25 via-indigo-500/20 to-blue-500/25 shadow-lg shadow-violet-950/30 transition-transform duration-200 group-hover:scale-105">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
              <path
                d="M12 2.5L20.5 7.5V16.5L12 21.5L3.5 16.5V7.5L12 2.5Z"
                stroke="url(#ppGrad)"
                strokeWidth="1.6"
              />
              <circle cx="12" cy="12" r="3.4" stroke="url(#ppGrad)" strokeWidth="1.6" />
              <path d="M12 2.5V8.6M20.5 7.5L15 10.7M3.5 16.5L9 13.3" stroke="url(#ppGrad)" strokeWidth="1.3" strokeOpacity="0.7" />
              <defs>
                <linearGradient id="ppGrad" x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#A78BFA" />
                  <stop offset="1" stopColor="#60A5FA" />
                </linearGradient>
              </defs>
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-[var(--font-display)] text-sm font-semibold tracking-[0.14em] text-[var(--text-primary)]">
                PIXELPURE AI
              </span>
              <span className="hidden rounded-full border border-violet-500/25 bg-violet-500/10 px-2 py-0.5 text-[10px] font-medium tracking-wider text-violet-400 uppercase sm:inline-block">
                Studio
              </span>
            </div>
            <p className="hidden text-[11px] text-[var(--text-muted)] sm:block">
              Media Analysis &amp; Authorized Refinement
            </p>
          </div>
        </button>

        <nav className="flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all duration-200 ${
                  active
                    ? 'bg-gradient-to-r from-violet-600/90 to-blue-600/90 text-white shadow-md shadow-violet-950/40'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden md:inline">{item.label}</span>
                {item.badge !== undefined && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-[var(--font-mono)] text-[10px] leading-none ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2.5">
          <div className="hidden items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] lg:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Local Session
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle theme"
            title={theme === 'dark' ? 'Switch to Light Studio' : 'Switch to Obsidian Dark'}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}
