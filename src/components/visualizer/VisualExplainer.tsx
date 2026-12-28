import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  Globe,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { computeStatus, getActiveRepo, getHeadBranchName, resolveHeadCommitHash } from '../../engine';
import { useRepoStore } from '../../store/useRepoStore';
import { useUIStore } from '../../store/useUIStore';

type ExplainerLab = 'flow' | 'reset' | 'remote' | 'rewrite';

export function VisualExplainer() {
  const { universe, lastVisualEvent } = useRepoStore();
  const { animationSpeed, setAnimationSpeed, reducedMotion } = useUIStore();
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [lab, setLab] = useState<ExplainerLab>('flow');
  const [resetModePreview, setResetModePreview] = useState<'soft' | 'mixed' | 'hard'>('mixed');

  const repo = getActiveRepo(universe);
  const status = repo.initialized ? computeStatus(repo) : [];
  const headBranch = getHeadBranchName(repo);
  const headHash = resolveHeadCommitHash(repo);

  const steps = lastVisualEvent?.steps ?? [
    {
      title: 'Working Directory',
      detail: 'Edit files freely in your workspace before staging.',
      highlightArea: 'working' as const,
    },
    {
      title: 'Staging Area (Index)',
      detail: 'Run `git add` to snapshot selected changes for the next commit.',
      highlightArea: 'staging' as const,
    },
    {
      title: 'Local Repository',
      detail: 'Run `git commit` to permanently store the snapshot in history.',
      highlightArea: 'repository' as const,
    },
  ];

  useEffect(() => {
    setStepIdx(0);
    if (lastVisualEvent) {
      if (lastVisualEvent.operation === 'reset') setLab('reset');
      else if (['fetch', 'pull', 'push'].includes(lastVisualEvent.operation)) setLab('remote');
      else if (['rebase', 'cherry-pick', 'revert'].includes(lastVisualEvent.operation)) setLab('rewrite');
      else setLab('flow');
      if (!reducedMotion) setPlaying(true);
    }
  }, [lastVisualEvent, reducedMotion]);

  useEffect(() => {
    if (!playing || reducedMotion) return;
    const id = setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= steps.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, Math.round(1600 / animationSpeed));
    return () => clearInterval(id);
  }, [playing, steps.length, animationSpeed, reducedMotion]);

  const activeStep = steps[Math.min(stepIdx, steps.length - 1)];

  const areas = [
    {
      key: 'working',
      label: 'Working Directory',
      icon: FolderGit2,
      items: status.filter((s) => s.unstaged && !s.ignored).map((s) => `${s.unstaged} ${s.path}`),
      fallback: `${Object.keys(repo.workingTree).length} file(s) clean`,
    },
    {
      key: 'staging',
      label: 'Staging Area (Index)',
      icon: Layers,
      items: status.filter((s) => s.staged).map((s) => `${s.staged} ${s.path}`),
      fallback: `${Object.keys(repo.index).length} tracked entries`,
    },
    {
      key: 'repository',
      label: 'Local Repository (.git)',
      icon: GitBranch,
      items: [
        headBranch ? `HEAD -> ${headBranch}` : 'HEAD (detached)',
        headHash ? `Tip: ${headHash.slice(0, 7)}` : 'No commits yet',
      ],
      fallback: '',
    },
    {
      key: 'remote',
      label: 'Remote (origin)',
      icon: Globe,
      items: Object.entries(repo.refs.remotes.origin || {}).map(
        ([b, h]) => `origin/${b} (${h.slice(0, 7)})`
      ),
      fallback: 'No remote refs fetched',
    },
  ];

  const resetTable = {
    soft: {
      head: 'Moves branch & HEAD back to target commit',
      index: 'UNCHANGED (previous commit changes remain staged)',
      working: 'UNCHANGED (your workspace files are safe)',
      tone: 'emerald',
    },
    mixed: {
      head: 'Moves branch & HEAD back to target commit',
      index: 'RESET to match target commit (changes become unstaged)',
      working: 'UNCHANGED (your workspace files are safe)',
      tone: 'amber',
    },
    hard: {
      head: 'Moves branch & HEAD back to target commit',
      index: 'RESET to match target commit',
      working: 'OVERWRITTEN to match target commit (tracked edits discarded!)',
      tone: 'rose',
    },
  }[resetModePreview];

  return (
    <div className="h-full overflow-y-auto p-5 bg-white dark:bg-[#0d1117] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-cyan-500 uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            Interactive Operation Visualizer
          </div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
            {lastVisualEvent?.summary || 'Git Three-Area Architecture & Reference Flow'}
          </h3>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="p-1.5 rounded border border-slate-300 dark:border-[#2a303a] hover:bg-slate-100 dark:hover:bg-white/5"
            aria-label="Previous step"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => {
              if (stepIdx >= steps.length - 1) setStepIdx(0);
              setPlaying((p) => !p);
            }}
            className="px-2.5 py-1 rounded bg-blue-600 text-white hover:bg-blue-500 flex items-center gap-1"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {playing ? 'Pause' : 'Play'}
          </button>
          <button
            onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
            className="p-1.5 rounded border border-slate-300 dark:border-[#2a303a] hover:bg-slate-100 dark:hover:bg-white/5"
            aria-label="Next step"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <select
            aria-label="Animation speed"
            value={animationSpeed}
            onChange={(e) => setAnimationSpeed(Number(e.target.value))}
            className="px-2 py-1 rounded border border-slate-300 dark:border-[#2a303a] bg-white dark:bg-[#13171e] text-xs"
          >
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={1.5}>1.5x</option>
            <option value={2}>2x</option>
          </select>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-[#2a303a] pb-3 text-xs">
        {[
          { id: 'flow', label: 'Three-Area Flow (add / commit)' },
          { id: 'reset', label: 'Reset Comparator (--soft / --mixed / --hard)' },
          { id: 'remote', label: 'Fetch vs Pull Dual-Repo' },
          { id: 'rewrite', label: 'Rebase vs Cherry-Pick vs Revert' },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setLab(item.id as ExplainerLab)}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              lab === item.id
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-[#13171e] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Step progress banner */}
      <div className="p-3.5 rounded-lg border border-blue-500/30 bg-blue-500/10">
        <div className="flex items-center justify-between text-xs mb-1">
          <span className="font-semibold text-blue-400">
            Step {stepIdx + 1} of {steps.length}: {activeStep.title}
          </span>
        </div>
        <p className="text-xs text-slate-700 dark:text-slate-200">{activeStep.detail}</p>
      </div>

      {lab === 'flow' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 items-stretch">
          {areas.map((area, idx) => {
            const Icon = area.icon;
            const highlighted =
              activeStep.highlightArea === area.key ||
              (activeStep.highlightArea === 'head' && area.key === 'repository');
            return (
              <motion.div
                key={area.key}
                animate={
                  reducedMotion
                    ? undefined
                    : {
                        scale: highlighted ? 1.02 : 1,
                        borderColor: highlighted ? '#38bdf8' : 'rgba(148,163,184,0.2)',
                      }
                }
                transition={{ duration: 0.25 }}
                className={`rounded-lg border p-3 flex flex-col justify-between bg-slate-50 dark:bg-[#13171e] ${
                  highlighted ? 'ring-2 ring-cyan-500/40' : 'border-slate-200 dark:border-[#2a303a]'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-semibold text-xs text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <Icon className="w-4 h-4 text-cyan-400" />
                      {area.label}
                    </span>
                    {idx < areas.length - 1 && (
                      <ArrowRight className="w-3.5 h-3.5 text-slate-500 hidden xl:block" />
                    )}
                  </div>
                  <div className="space-y-1 font-mono text-[11px]">
                    {area.items.length > 0 ? (
                      area.items.slice(0, 6).map((item, i) => (
                        <div
                          key={i}
                          className="px-2 py-1 rounded bg-white dark:bg-[#0d1117] border border-slate-200 dark:border-[#2a303a] text-slate-700 dark:text-slate-300 truncate"
                        >
                          {item}
                        </div>
                      ))
                    ) : (
                      <div className="text-slate-500 italic">{area.fallback}</div>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {lab === 'reset' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Compare reset mode:</span>
            {(['soft', 'mixed', 'hard'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setResetModePreview(m)}
                className={`px-3 py-1.5 rounded-md font-mono font-semibold border ${
                  resetModePreview === m
                    ? 'bg-purple-600/20 border-purple-500 text-purple-400'
                    : 'border-slate-300 dark:border-[#2a303a] text-slate-500'
                }`}
              >
                git reset --{m} HEAD~1
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="p-3.5 rounded-lg border border-blue-500/40 bg-blue-500/10 space-y-1">
              <div className="font-semibold text-blue-400 flex items-center gap-1.5">
                <GitBranch className="w-4 h-4" /> 1. HEAD &amp; Branch Ref
              </div>
              <p className="text-slate-700 dark:text-slate-200">{resetTable.head}</p>
            </div>
            <div
              className={`p-3.5 rounded-lg border space-y-1 ${
                resetModePreview === 'soft'
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : 'border-amber-500/40 bg-amber-500/10'
              }`}
            >
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-cyan-400" /> 2. Staging Area (Index)
              </div>
              <p className="text-slate-700 dark:text-slate-200">{resetTable.index}</p>
            </div>
            <div
              className={`p-3.5 rounded-lg border space-y-1 ${
                resetModePreview === 'hard'
                  ? 'border-rose-500/50 bg-rose-500/10'
                  : 'border-emerald-500/40 bg-emerald-500/10'
              }`}
            >
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <RotateCcw className="w-4 h-4 text-amber-400" /> 3. Working Directory
              </div>
              <p className="text-slate-700 dark:text-slate-200">{resetTable.working}</p>
            </div>
          </div>
        </div>
      )}

      {lab === 'remote' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#13171e] space-y-2">
            <div className="font-semibold text-cyan-400 flex items-center gap-1.5">
              <Globe className="w-4 h-4" /> Remote Repository (origin)
            </div>
            <div className="space-y-1 font-mono text-[11px]">
              {universe.repos.origin ? (
                Object.entries(universe.repos.origin.refs.heads).map(([b, h]) => (
                  <div key={b} className="px-2 py-1 rounded bg-white dark:bg-[#0d1117] border border-slate-200 dark:border-[#2a303a] flex justify-between">
                    <span>refs/heads/{b}</span>
                    <span className="text-cyan-400">{h.slice(0, 7)}</span>
                  </div>
                ))
              ) : (
                <p className="text-slate-500">No simulated remote connected in this scenario.</p>
              )}
            </div>
            <p className="text-slate-500 pt-1">
              <code>git fetch</code> copies missing commits from here and updates your local{' '}
              <code>origin/*</code> tracking pointers only.
            </p>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#13171e] space-y-2">
            <div className="font-semibold text-blue-400 flex items-center gap-1.5">
              <GitBranch className="w-4 h-4" /> Local Repository ({repo.name})
            </div>
            <div className="space-y-1 font-mono text-[11px]">
              {Object.entries(repo.refs.heads).map(([b, h]) => (
                <div key={b} className="px-2 py-1 rounded bg-white dark:bg-[#0d1117] border border-slate-200 dark:border-[#2a303a] flex justify-between">
                  <span>local: {b}</span>
                  <span className="text-blue-400">{h.slice(0, 7)}</span>
                </div>
              ))}
              {Object.entries(repo.refs.remotes.origin || {}).map(([b, h]) => (
                <div key={`rem-${b}`} className="px-2 py-1 rounded bg-white dark:bg-[#0d1117] border border-cyan-500/30 flex justify-between">
                  <span>tracking: origin/{b}</span>
                  <span className="text-cyan-400">{h.slice(0, 7)}</span>
                </div>
              ))}
            </div>
            <p className="text-slate-500 pt-1">
              <code>git pull</code> runs <code>git fetch</code> followed immediately by{' '}
              <code>git merge</code> (or <code>--rebase</code>) into your local branch.
            </p>
          </div>
        </div>
      )}

      {lab === 'rewrite' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-lg border border-purple-500/30 bg-purple-500/10 space-y-1.5">
            <div className="font-semibold text-purple-400 flex items-center gap-1.5">
              <GitCommitHorizontal className="w-4 h-4" /> git rebase
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              Replays every commit from your branch onto a new base commit, producing{' '}
              <strong>brand-new SHA-1 hashes</strong> and a clean linear line. Old commits stay
              recoverable in <code>git reflog</code>.
            </p>
          </div>
          <div className="p-3.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 space-y-1.5">
            <div className="font-semibold text-cyan-400 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" /> git cherry-pick
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              Extracts the diff introduced by one specific commit on another branch and applies it
              onto <code>HEAD</code> as a new commit without merging the rest of that branch.
            </p>
          </div>
          <div className="p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 space-y-1.5">
            <div className="font-semibold text-emerald-400 flex items-center gap-1.5">
              <RotateCcw className="w-4 h-4" /> git revert
            </div>
            <p className="text-slate-600 dark:text-slate-300">
              Safely undoes a published commit by appending a <strong>new inverse commit</strong>{' '}
              instead of deleting or rewriting shared history.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
