import { ArrowUpRight, Film, Globe2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { StoryProject } from '../types/studio';

interface DashboardViewProps {
  projects: StoryProject[];
  activeProjectId: string | null;
  onOpenProject: (project: StoryProject) => void;
  onDeleteProject: (projectId: string) => void;
  onCreateNew: () => void;
  onCreateShowcaseWorld: (title: string) => void;
  onLaunchEndlessChase: () => void;
}

type DashboardFilter = 'all' | 'in-progress' | 'completed' | 'assets';

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function DashboardView({
  projects,
  activeProjectId,
  onOpenProject,
  onDeleteProject,
  onCreateNew,
  onCreateShowcaseWorld,
  onLaunchEndlessChase,
}: DashboardViewProps) {
  const [filter, setFilter] = useState<DashboardFilter>('all');

  const completedProjects = projects.filter((p) => p.renderStatus.status === 'completed');
  const inProgressProjects = projects.filter((p) => p.renderStatus.status !== 'completed');

  const visibleProjects =
    filter === 'completed'
      ? completedProjects
      : filter === 'in-progress'
      ? inProgressProjects
      : projects;

  return (
    <div className="flex-1 overflow-y-auto bg-[#0D0F12]">
      <div className="max-w-[1240px] mx-auto px-6 py-8 space-y-8">
        {/* Studio Header */}
        <div className="flex flex-wrap items-end justify-between gap-6 pb-6 border-b border-white/[0.08]">
          <div className="space-y-2 max-w-2xl">
            <h1 className="font-display text-3xl font-bold tracking-tight text-[#F1F3F5] text-balance">
              Audio-to-Cinematic Survival Animation Studio
            </h1>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Upload 10 to 25 minute narration tracks to transcribe dialogue, generate a unique procedural city or wilderness blueprint, animate consistent stick-figure protagonists, and export 1080p MP4 stories.
            </p>
          </div>

          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-amber-500 hover:bg-amber-400 text-[#0D0F12] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Create New Story Project</span>
          </button>
        </div>

        {/* Summary Metrics Strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="p-4 rounded-lg bg-[#13161B] border border-white/[0.08]">
            <p className="text-xs text-[#94A3B8]">Total Projects</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F1F3F5]">
              {projects.length}
            </p>
          </div>
          <div className="p-4 rounded-lg bg-[#13161B] border border-white/[0.08]">
            <p className="text-xs text-[#94A3B8]">Projects in Progress</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F1F3F5]">
              {inProgressProjects.length}
            </p>
          </div>
          <div className="p-4 rounded-lg bg-[#13161B] border border-white/[0.08]">
            <p className="text-xs text-[#94A3B8]">Completed Videos</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F1F3F5]">
              {completedProjects.length}
            </p>
          </div>
          <div className="p-4 rounded-lg bg-[#13161B] border border-white/[0.08]">
            <p className="text-xs text-[#94A3B8]">Unique World Blueprints</p>
            <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-[#F1F3F5]">
              {new Set(projects.map((p) => p.worldBlueprint.id)).size}
            </p>
          </div>
        </div>

        {/* Interactive Section Filter */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 p-1 bg-[#13161B] border border-white/[0.08] rounded-lg">
            {(
              [
                { id: 'all', label: 'Recent Projects' },
                { id: 'in-progress', label: 'In Progress' },
                { id: 'completed', label: 'Completed Videos' },
                { id: 'assets', label: 'World & Character Library' },
              ] as Array<{ id: DashboardFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === tab.id
                    ? 'bg-[#232832] text-[#F1F3F5]'
                    : 'text-[#94A3B8] hover:text-[#F1F3F5]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#94A3B8]">Quick Showcase:</span>
            <button
              type="button"
              onClick={onLaunchEndlessChase}
              className="px-3 py-1.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              The Endless Chase (15:00)
            </button>
            <button
              type="button"
              onClick={() => onCreateShowcaseWorld('30 Days After a Nuclear Blast')}
              className="px-3 py-1.5 rounded-md bg-[#13161B] hover:bg-[#1C212A] border border-white/[0.1] text-[#CBD5E1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              30 Days Nuclear Blast
            </button>
            <button
              type="button"
              onClick={() => onCreateShowcaseWorld('100 Days After Civilization Collapsed')}
              className="px-3 py-1.5 rounded-md bg-[#13161B] hover:bg-[#1C212A] border border-white/[0.1] text-[#CBD5E1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              100 Days Coastal Collapse
            </button>
          </div>
        </div>

        {/* Projects Grid or Asset Library */}
        {filter === 'assets' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {projects.map((proj) => (
              <div
                key={`asset-${proj.id}`}
                className="p-5 rounded-lg bg-[#13161B] border border-white/[0.08] flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-[#F1F3F5] truncate">
                      {proj.worldBlueprint.worldName}
                    </h3>
                    <span className="font-mono text-xs tabular-nums text-[#94A3B8]">
                      Seed #{proj.worldBlueprint.seed}
                    </span>
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    {proj.worldBlueprint.archetype.replace(/-/g, ' ')} ·{' '}
                    {proj.worldBlueprint.districts.length} districts ·{' '}
                    {proj.characterBible.name} ({proj.characterBible.clothingStyle.replace(/-/g, ' ')})
                  </p>
                  <p className="text-xs text-[#CBD5E1] leading-relaxed">
                    {proj.worldBlueprint.summary}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-white/[0.06] text-xs">
                  <span className="text-[#94A3B8] truncate">
                    Accessories: {proj.characterBible.accessories.join(', ') || 'none'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenProject(proj)}
                    className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Open World</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : visibleProjects.length === 0 ? (
          <div className="p-10 rounded-lg bg-[#13161B] border border-white/[0.08] text-center space-y-3">
            <Film className="w-8 h-8 text-[#64748B] mx-auto" />
            <h3 className="text-base font-semibold text-[#F1F3F5]">No projects in this view</h3>
            <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
              Start a new audio-to-animation production or launch one of the world showcases to inspect how each world builds distinct geography.
            </p>
            <button
              type="button"
              onClick={onCreateNew}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#0D0F12] rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Project</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleProjects.map((proj) => {
              const isCurrent = proj.id === activeProjectId;
              const statusLabel =
                proj.renderStatus.status === 'completed'
                  ? 'Exported MP4'
                  : proj.renderStatus.status === 'rendering'
                  ? `Rendering ${Math.round(proj.renderStatus.progress * 100)}%`
                  : 'Storyboard Ready';

              return (
                <div
                  key={proj.id}
                  className={`p-5 rounded-lg bg-[#13161B] border transition-colors flex flex-col justify-between gap-4 ${
                    isCurrent ? 'border-amber-500/60' : 'border-white/[0.08] hover:border-white/20'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div
                      className="h-24 rounded-md border border-white/[0.06] p-3 flex flex-col justify-between"
                      style={{
                        background: `linear-gradient(180deg, ${proj.worldBlueprint.atmosphere.skyTop} 0%, ${proj.worldBlueprint.atmosphere.skyMid} 55%, ${proj.worldBlueprint.atmosphere.skyHorizon} 100%)`,
                      }}
                    >
                      <div className="flex items-center justify-between text-[11px] font-mono text-white/90">
                        <span>{proj.aspectRatio}</span>
                        <span className="tabular-nums">{formatDuration(proj.duration)}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-white/90 truncate">
                        <Globe2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{proj.worldBlueprint.worldName}</span>
                      </div>
                    </div>

                    <h3 className="text-base font-semibold text-[#F1F3F5] truncate">{proj.title}</h3>

                    <p className="text-xs text-[#94A3B8] truncate">
                      {proj.scenes.length} scenes · {proj.worldBlueprint.districts.length} districts · {statusLabel}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => onOpenProject(proj)}
                      className="flex-1 py-2 px-3 text-xs font-semibold text-[#0D0F12] bg-amber-500 hover:bg-amber-400 rounded-md transition-colors cursor-pointer"
                    >
                      {isCurrent ? 'Continue Editing' : 'Open Studio'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteProject(proj.id)}
                      aria-label={`Delete ${proj.title}`}
                      className="p-2 text-[#94A3B8] hover:text-red-400 bg-[#1C212A] rounded-md border border-white/[0.08] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
