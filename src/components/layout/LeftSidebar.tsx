import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Circle,
  Download,
  GitPullRequest,
  Redo2,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  Undo2,
  Upload,
  UserCheck,
} from 'lucide-react';
import { CHALLENGES } from '../../data/challenges';
import { LESSONS, MODULES } from '../../data/lessons';
import { SANDBOX_TEMPLATES } from '../../data/templates';
import { getActiveRepo, getHeadBranchName, isAncestor } from '../../engine';
import { useProgressStore } from '../../store/useProgressStore';
import { useRepoStore } from '../../store/useRepoStore';
import { useUIStore } from '../../store/useUIStore';
import { encodeUniverseToShareUrl, validateUniverseImport } from '../../utils/persistence';

export function LeftSidebar() {
  const mode = useUIStore((s) => s.mode);
  const { completedLessons, completedChallenges } = useProgressStore();
  const {
    universe,
    activeLessonId,
    activeChallengeId,
    undoStack,
    redoStack,
    snapshots,
    pullRequests,
    loadLesson,
    loadChallenge,
    loadTemplate, resetActiveScenario,
    undo,
    redo,
    saveCurrentSnapshot,
    restoreSavedSnapshot,
    deleteSavedSnapshot,
    importUniverse,
    switchDeveloperRepo,
    openPullRequest,
    mergePullRequest,
    commentPullRequest,
  } = useRepoStore();

  const [query, setQuery] = useState('');
  const [snapName, setSnapName] = useState('');
  const [shareMsg, setShareMsg] = useState('');
  const [prTitle, setPrTitle] = useState('');
  const [prComment, setPrComment] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeItem = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeItem.current?.scrollIntoView?.({ block: 'nearest' });
  }, [activeLessonId, activeChallengeId, mode]);

  const filteredLessons = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LESSONS;
    return LESSONS.filter(
      (l) =>
        l.title.toLowerCase().includes(q) ||
        l.moduleTitle.toLowerCase().includes(q) ||
        l.difficulty.toLowerCase().includes(q)
    );
  }, [query]);

  const activeRepo = getActiveRepo(universe);
  const activeBranch = getHeadBranchName(activeRepo);

  const canMerge = (branch: string) => {
    const origin = universe.repos.origin;
    return origin?.refs.heads[branch] && origin.refs.heads[branch] !== origin.refs.heads.main && isAncestor(origin, origin.refs.heads.main, origin.refs.heads[branch]);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(universe, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `git-playground-${activeRepo.name}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (validateUniverseImport(parsed)) {
        importUniverse(parsed);
        setShareMsg('Imported repository!');
      } else {
        setShareMsg('Invalid repository JSON.');
      }
    } catch {
      setShareMsg('Failed to parse JSON.');
    }
  };

  const handleShareLink = async () => {
    try {
      const link = encodeUniverseToShareUrl(universe);
      await navigator.clipboard.writeText(link);
      setShareMsg('Share URL copied!');
      setTimeout(() => setShareMsg(''), 2500);
    } catch {
      setShareMsg('Clipboard unavailable. Export the repository as JSON instead.');
    }
  };

  if (mode === 'learn') {
    const pct = Math.round((completedLessons.length / LESSONS.length) * 100);
    return (
      <aside className="learning-path h-full flex flex-col bg-white dark:bg-[#13171e] border-r border-slate-200 dark:border-[#2a303a] text-xs select-none">
        <div className="p-3 border-b border-slate-200 dark:border-[#2a303a] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
              Learning Path
            </span>
            <span className="font-mono text-[11px] text-emerald-500">{pct}%</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search lessons…"
              aria-label="Search lessons"
              className="w-full pl-7 pr-2 py-1.5 rounded bg-slate-100 dark:bg-[#0d1117] border border-slate-200 dark:border-[#2a303a] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-3">
          {!filteredLessons.length && <p className="p-2">No matching lessons. Try a shorter search.</p>}
          {MODULES.map((mod) => {
            const lessons = filteredLessons.filter((l) => l.moduleId === mod.id);
            if (lessons.length === 0) return null;
            return (
              <div key={mod.id}>
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  {mod.order}. {mod.title}
                </div>
                <div className="space-y-0.5">
                  {lessons.map((lesson) => {
                    const done = completedLessons.includes(lesson.id);
                    const active = activeLessonId === lesson.id;
                    return (
                      <button
                        key={lesson.id}
                        ref={active ? activeItem : undefined}
                        aria-current={active ? "step" : undefined}
                        onClick={() => lesson.id !== activeLessonId && loadLesson(lesson.id)}
                        className={`w-full text-left px-2 py-1.5 rounded-md flex items-center gap-2 transition-colors ${
                          active
                            ? 'bg-blue-600/15 text-blue-600 dark:text-blue-400 border border-blue-500/30 font-medium'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                        }`}
                      >
                        {done ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        ) : (
                          <Circle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="flex-1">{lesson.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    );
  }

  if (mode === 'challenges') {
    return (
      <aside className="learning-path h-full flex flex-col bg-white dark:bg-[#13171e] border-r border-slate-200 dark:border-[#2a303a] text-xs select-none">
        <div className="p-3 border-b border-slate-200 dark:border-[#2a303a]">
          <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
            Real-World Challenges
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {completedChallenges.length} / {CHALLENGES.length} solved
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {CHALLENGES.map((ch) => {
            const done = completedChallenges.includes(ch.id);
            const active = activeChallengeId === ch.id;
            return (
              <button
                key={ch.id}
                ref={active ? activeItem : undefined}
                aria-current={active ? 'step' : undefined}
                onClick={() => ch.id !== activeChallengeId && loadChallenge(ch.id)}
                className={`w-full text-left p-2 rounded-md border transition-colors ${
                  active
                    ? 'bg-purple-600/15 border-purple-500/40 text-purple-400'
                    : 'border-transparent hover:bg-slate-100 dark:hover:bg-white/5 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  {done ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <Circle className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  )}
                  <span className="font-medium">{ch.title}</span>
                </div>
                <div className="flex items-center justify-between mt-1 pl-5 text-[10px] text-slate-500">
                  <span>{ch.category}</span>
                  <span>+{ch.xp} XP</span>
                </div>
              </button>
            );
          })}
        </div>
      </aside>
    );
  }

  if (mode === 'team') {
    const devs = Object.values(universe.repos).filter((r) => !r.bare);
    return (
      <aside className="h-full flex flex-col bg-white dark:bg-[#13171e] border-r border-slate-200 dark:border-[#2a303a] text-xs overflow-y-auto">
        <div className="p-3 border-b border-slate-200 dark:border-[#2a303a]">
          <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
            Team Collaboration Sim
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Switch between local developer workspaces sharing a central <code className="text-cyan-400">origin</code> remote.
          </p>
        </div>

        <div className="p-2 space-y-1.5 border-b border-slate-200 dark:border-[#2a303a]">
          {devs.map((dev) => {
            const active = universe.activeRepoId === dev.id;
            return (
              <button
                key={dev.id}
                onClick={() => switchDeveloperRepo(dev.id)}
                className={`w-full text-left p-2 rounded-md border flex items-center justify-between ${
                  active
                    ? 'bg-blue-600/15 border-blue-500/40 text-blue-400'
                    : 'border-slate-200 dark:border-[#2a303a] hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <div className="flex items-center gap-2">
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <div>
                    <div className="font-semibold">{dev.config['user.name']}</div>
                    <div className="text-[10px] font-mono text-slate-500">
                      branch: {getHeadBranchName(dev) || 'detached'}
                    </div>
                  </div>
                </div>
                {active && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-blue-500 text-white font-semibold">
                    ACTIVE
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Simulated Pull Requests */}
        <div className="p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-300">
            <GitPullRequest className="w-3.5 h-3.5 text-purple-400" />
            Pull Requests (origin)
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!prTitle.trim() || !activeBranch) return;
              openPullRequest(prTitle.trim(), activeBranch);
              setPrTitle('');
            }}
            className="flex gap-1"
          >
            <input
              value={prTitle}
              onChange={(e) => setPrTitle(e.target.value)}
              placeholder={activeBranch && activeBranch !== 'main' ? 'PR from ' + activeBranch : 'Switch to a feature branch'}
              className="flex-1 min-w-0 px-2 py-1 rounded bg-slate-100 dark:bg-[#0d1117] border border-slate-200 dark:border-[#2a303a]"
            />
            <button type="submit" disabled={!activeBranch || activeBranch === 'main'} className="disabled:opacity-50 px-2 py-1 rounded bg-purple-600 text-white">
              Open
            </button>
          </form>

          {pullRequests.map((pr) => (
            <div
              key={pr.id}
              className="p-2 rounded border border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#0d1117] space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-700 dark:text-slate-200 truncate">{pr.title}</span>
                <span
                  className={`text-[9px] px-1.5 py-0.5 rounded uppercase font-semibold ${
                    pr.status === 'merged'
                      ? 'bg-purple-500/20 text-purple-300'
                      : 'bg-emerald-500/20 text-emerald-300'
                  }`}
                >
                  {pr.status}
                </span>
              </div>
              <div className="text-[10px] font-mono text-slate-500">
                {pr.author}: {pr.sourceBranch} → {pr.targetBranch}
              </div>
              {pr.comments.map((c, idx) => (
                <div key={idx} className="text-[10px] text-slate-400 pl-2 border-l border-slate-700">
                  <strong>{c.author}:</strong> {c.body}
                </div>
              ))}
              {pr.status === 'open' && (
                <div className="flex gap-1 pt-1">
                  <input
                    value={prComment}
                    onChange={(e) => setPrComment(e.target.value)}
                    placeholder="Review comment…"
                    className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-white dark:bg-[#13171e] border border-slate-300 dark:border-[#2a303a] text-[10px]"
                  />
                  <button
                    onClick={() => {
                      if (prComment.trim()) {
                        commentPullRequest(pr.id, activeRepo.config['user.name'], prComment.trim());
                        setPrComment('');
                      }
                    }}
                    className="px-1.5 py-0.5 rounded bg-slate-700 text-white text-[10px]"
                  >
                    Note
                  </button>
                  <button
                    disabled={!canMerge(pr.sourceBranch)} onClick={() => mergePullRequest(pr.id)}
                    className="px-2 py-0.5 rounded bg-emerald-600 disabled:bg-slate-600 text-white text-[10px]"
                  >
                    {canMerge(pr.sourceBranch) ? 'Merge PR' : 'Push new commits based on main'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </aside>
    );
  }

  // Sandbox Mode
  return (
    <aside className="h-full flex flex-col bg-white dark:bg-[#13171e] border-r border-slate-200 dark:border-[#2a303a] text-xs overflow-y-auto">
      <div className="p-3 border-b border-slate-200 dark:border-[#2a303a] space-y-2">
        <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-400">
          Sandbox Controls
        </div>
        <p className="text-[10px] text-slate-500">
          Educational Undo/Redo resets the simulator state (not a real Git command).
        </p>
        <div className="grid grid-cols-3 gap-1">
          <button
            onClick={undo}
            disabled={undoStack.length === 0}
            className="px-2 py-1.5 rounded border border-slate-200 dark:border-[#2a303a] disabled:opacity-40 flex items-center justify-center gap-1 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            <Undo2 className="w-3.5 h-3.5" /> Undo
          </button>
          <button
            onClick={redo}
            disabled={redoStack.length === 0}
            className="px-2 py-1.5 rounded border border-slate-200 dark:border-[#2a303a] disabled:opacity-40 flex items-center justify-center gap-1 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            <Redo2 className="w-3.5 h-3.5" /> Redo
          </button>
          <button
            onClick={resetActiveScenario}
            className="px-2 py-1.5 rounded border border-slate-200 dark:border-[#2a303a] flex items-center justify-center gap-1 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
        </div>
      </div>

      <div className="p-3 border-b border-slate-200 dark:border-[#2a303a] space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Starter Templates
        </div>
        <div className="space-y-1">
          {SANDBOX_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              onClick={() => loadTemplate(tpl.id)}
              className="w-full text-left p-2 rounded border border-slate-200 dark:border-[#2a303a] hover:border-blue-500/40 bg-slate-50 dark:bg-[#0d1117]"
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-800 dark:text-slate-200">{tpl.name}</span>
                <span className="text-[9px] px-1 rounded bg-blue-500/15 text-blue-400">
                  {tpl.language}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 mt-0.5 line-clamp-2">{tpl.description}</p>
            </button>
          ))}
        </div>
      </div>

      <div className="p-3 border-b border-slate-200 dark:border-[#2a303a] space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Saved Snapshots
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!snapName.trim()) return;
            saveCurrentSnapshot(snapName.trim());
            setSnapName('');
          }}
          className="flex gap-1"
        >
          <input
            value={snapName}
            onChange={(e) => setSnapName(e.target.value)}
            placeholder="Snapshot name…"
            className="flex-1 min-w-0 px-2 py-1 rounded bg-slate-100 dark:bg-[#0d1117] border border-slate-200 dark:border-[#2a303a]"
          />
          <button
            type="submit"
            title="Save snapshot"
            className="px-2 py-1 rounded bg-blue-600 text-white flex items-center gap-1"
          >
            <Camera className="w-3 h-3" />
          </button>
        </form>
        {snapshots.map((s) => (
          <div
            key={s.id}
            className="flex items-center justify-between p-1.5 rounded bg-slate-50 dark:bg-[#0d1117] border border-slate-200 dark:border-[#2a303a]"
          >
            <button
              onClick={() => restoreSavedSnapshot(s.id)}
              className="truncate text-left flex-1 hover:text-blue-400 font-medium"
            >
              {s.name}
            </button>
            <button
              onClick={() => deleteSavedSnapshot(s.id)}
              className="p-0.5 text-slate-400 hover:text-rose-400"
              aria-label="Delete snapshot"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>

      <div className="p-3 space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Export / Import / Share
        </div>
        <div className="grid grid-cols-3 gap-1">
          <button
            onClick={handleExportJson}
            className="px-2 py-1.5 rounded border border-slate-200 dark:border-[#2a303a] flex items-center justify-center gap-1 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            <Download className="w-3 h-3" /> Export
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-2 py-1.5 rounded border border-slate-200 dark:border-[#2a303a] flex items-center justify-center gap-1 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            <Upload className="w-3 h-3" /> Import
          </button>
          <button
            onClick={handleShareLink}
            className="px-2 py-1.5 rounded border border-slate-200 dark:border-[#2a303a] flex items-center justify-center gap-1 hover:bg-slate-100 dark:hover:bg-white/5"
          >
            <Share2 className="w-3 h-3" /> Share
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleImportJson}
        />
        {shareMsg && <p className="text-[11px] text-cyan-400">{shareMsg}</p>}
      </div>
    </aside>
  );
}
