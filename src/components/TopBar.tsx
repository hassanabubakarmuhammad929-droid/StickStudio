import { Download, Loader2, X } from 'lucide-react';
import type { StudioView } from '../types/studio';

interface TopBarProps {
  activeView: StudioView;
  onSelectView: (view: StudioView) => void;
  hasActiveProject: boolean;
  isExporting: boolean;
  exportProgress: number;
  onCancelExport: () => void;
}

const NAV_ITEMS: Array<{ id: StudioView; label: string; requiresProject?: boolean }> = [
  { id: 'studio', label: 'Studio', requiresProject: true },
  { id: 'storyboard', label: 'Scenes', requiresProject: true },
  { id: 'world', label: 'World Map', requiresProject: true },
  { id: 'dashboard', label: 'Projects' },
  { id: 'export', label: 'Export', requiresProject: true },
];

export function TopBar({
  activeView,
  onSelectView,
  hasActiveProject,
  isExporting,
  exportProgress,
  onCancelExport,
}: TopBarProps) {
  return (
    <header className="flex items-center justify-between gap-8 px-6 h-14 border-b border-white/[0.08] bg-[#0D0F12] shrink-0">
      {/* Zone 1: Single text element wordmark */}
      <button
        type="button"
        onClick={() => onSelectView(hasActiveProject ? 'studio' : 'dashboard')}
        className="font-display text-lg font-bold tracking-tight text-[#F1F3F5] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-sm"
      >
        StoryMotion AI
      </button>

      {/* Zone 2: Clean single-line navigation links */}
      <nav className="hidden md:flex items-center gap-7" aria-label="Primary studio navigation">
        {NAV_ITEMS.map((item) => {
          const disabled = Boolean(item.requiresProject && !hasActiveProject);
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              disabled={disabled}
              onClick={() => onSelectView(item.id)}
              className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-sm ${
                disabled
                  ? 'text-[#475569] cursor-not-allowed'
                  : isActive
                  ? 'text-[#F1F3F5] cursor-pointer'
                  : 'text-[#94A3B8] hover:text-[#F1F3F5] cursor-pointer'
              }`}
            >
              {item.label}
              {isActive && (
                <span className="absolute left-0 right-0 -bottom-[15px] h-[2px] bg-amber-500" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single primary action */}
      <div className="flex items-center shrink-0">
        {isExporting ? (
          <button
            type="button"
            onClick={onCancelExport}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#F1F3F5] bg-[#1C212A] hover:bg-red-600/80 border border-white/[0.12] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
            <span className="font-mono tabular-nums">{Math.round(exportProgress * 100)}% Exporting</span>
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            disabled={!hasActiveProject}
            onClick={() => onSelectView('export')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0D0F12] bg-amber-500 hover:bg-amber-400 disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export MP4</span>
          </button>
        )}
      </div>
    </header>
  );
}
