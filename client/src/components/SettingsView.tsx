import { CheckCircle2, Cpu, ShieldCheck, Sparkles } from 'lucide-react';
import type { AppSettings, EngineCapabilities } from '../types';

interface SettingsViewProps {
  settings: AppSettings;
  capabilities: EngineCapabilities;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

export function SettingsView({ settings, capabilities, onUpdateSettings }: SettingsViewProps) {
  return (
    <div className="mx-auto max-w-[1000px] px-4 py-8 sm:px-6 lg:px-8">
      <div>
        <p className="text-xs font-semibold tracking-wider text-violet-400 uppercase">
          Workspace Preferences
        </p>
        <h1 className="mt-1 font-[var(--font-display)] text-2xl font-semibold text-[var(--text-primary)] sm:text-3xl">
          Studio Settings &amp; Engine Transparency
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Configure local detection sensitivity, stream preservation, and inspect implemented capabilities.
        </p>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="glass-panel rounded-2xl p-5">
          <div className="mb-4 flex items-center gap-2">
            <Cpu className="h-4 w-4 text-violet-400" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Analysis &amp; Processing Defaults</h2>
          </div>

          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                CV Overlay Detection Sensitivity
              </label>
              <select
                value={settings.sensitivity}
                onChange={(e) =>
                  onUpdateSettings({
                    sensitivity: e.target.value as AppSettings['sensitivity'],
                  })
                }
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-primary)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-violet-500"
              >
                <option value="conservative">Conservative (High-confidence strokes only)</option>
                <option value="balanced">Balanced (Recommended)</option>
                <option value="high">High (Flags subtle corner &amp; residual overlays)</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
                Default Authorized Cleanup Method
              </label>
              <select
                value={settings.default_cleanup_method}
                onChange={(e) =>
                  onUpdateSettings({
                    default_cleanup_method: e.target.value as AppSettings['default_cleanup_method'],
                  })
                }
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-primary)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-violet-500"
              >
                <option value="inpaint_telea">OpenCV Telea Inpainting</option>
                <option value="inpaint_ns">OpenCV Navier-Stokes Inpainting</option>
                <option value="soft_blur">Feathered Soft Blur / Redact</option>
              </select>
            </div>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <div className="mb-4 flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">Preservation &amp; Authenticity</h2>
          </div>

          <div className="space-y-3.5">
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">
                  Preserve Metadata &amp; Provenance
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Retain EXIF, ICC profile, PNG chunks, and stream tags
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.preserve_metadata}
                onChange={(e) => onUpdateSettings({ preserve_metadata: e.target.checked })}
                className="h-4 w-4 accent-violet-500"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">Preserve Video Audio Stream</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Copy or re-encode original audio tracks via FFmpeg
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.preserve_audio}
                onChange={(e) => onUpdateSettings({ preserve_audio: e.target.checked })}
                className="h-4 w-4 accent-violet-500"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3">
              <div>
                <div className="text-xs font-medium text-[var(--text-primary)]">Preserve Original Frame Rate</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Lock output FPS to detected source stream FPS
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.preserve_fps}
                onChange={(e) => onUpdateSettings({ preserve_fps: e.target.checked })}
                className="h-4 w-4 accent-violet-500"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Explicit Transparency Section */}
      <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="glass-panel rounded-2xl p-5">
          <div className="mb-3 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
              Implemented Locally (Active)
            </h3>
          </div>
          <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
            {capabilities.implemented_locally.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="glass-panel rounded-2xl p-5">
          <div className="mb-3 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-400" />
            <h3 className="text-xs font-semibold tracking-wider text-[var(--text-primary)] uppercase">
              Features Requiring a Dedicated AI Model
            </h3>
          </div>
          <ul className="space-y-2 text-xs text-[var(--text-secondary)]">
            {capabilities.requires_ai_model.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
