import { parseProgress } from '../utils/persistence';
import { useRef, useState } from 'react';
import { Award, CheckCircle2, Download, RotateCcw, Trophy, Upload } from 'lucide-react';
import { CHALLENGES } from '../data/challenges';
import { LESSONS, MODULES } from '../data/lessons';
import { ACHIEVEMENTS, useProgressStore } from '../store/useProgressStore';

export function ProgressPage() {
  const {
    xp,
    completedLessons,
    completedChallenges,
    unlockedAchievements,
    commandCount,
    importProgress,
    resetProgress,
  } = useProgressStore();
  const [message, setMessage] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const exportSummary = () => {
    const payload = {
      xp,
      completedLessons,
      completedChallenges,
      unlockedAchievements,
      commandCount,
      lastUpdated: Date.now(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'git-playground-progress.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = parseProgress(JSON.parse(await file.text()));
      if (!parsed) throw new Error('Invalid progress file');
      if (window.confirm('Replace current progress with the progress in this file?')) {
        importProgress(parsed);
        setMessage('Progress restored.');
      }
    } catch {
      setMessage('Could not restore progress. Choose a valid Git Playground progress export.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Trophy className="w-6 h-6 text-amber-400" />
              Your Git Mastery Progress
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Stored locally in your browser. Export or restore anytime without an account.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              onClick={exportSummary}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2a303a] bg-white dark:bg-[#13171e] flex items-center gap-1.5 hover:border-blue-500"
            >
              <Download className="w-3.5 h-3.5" /> Export Progress
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-[#2a303a] bg-white dark:bg-[#13171e] flex items-center gap-1.5 hover:border-blue-500"
            >
              <Upload className="w-3.5 h-3.5" /> Restore
            </button>
            <button
              onClick={() => {
                if (window.confirm('Reset all XP, lesson progress and achievements?')) {
                  resetProgress();
                  setMessage('Progress reset.');
                }
              }}
              className="px-3 py-1.5 rounded-lg border border-rose-500/30 text-rose-400 flex items-center gap-1.5 hover:bg-rose-500/10"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImport} />
          </div>
        </div>

        {message && <p role="status" className="text-sm">{message}</p>}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {[
            { label: 'Total XP', value: xp, accent: 'text-purple-400' },
            { label: 'Lessons Completed', value: `${completedLessons.length} / ${LESSONS.length}`, accent: 'text-blue-400' },
            { label: 'Challenges Solved', value: `${completedChallenges.length} / ${CHALLENGES.length}`, accent: 'text-emerald-400' },
            { label: 'Commands Executed', value: commandCount, accent: 'text-cyan-400' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="p-4 rounded-xl border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e]"
            >
              <div className="text-xs text-slate-500">{stat.label}</div>
              <div className={`text-2xl font-bold font-mono mt-1 ${stat.accent}`}>{stat.value}</div>
            </div>
          ))}
        </div>

        {/* Module Mastery */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] space-y-3">
          <h2 className="font-semibold text-base">Skill Mastery by Module</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {MODULES.map((m) => {
              const modLessons = LESSONS.filter((l) => l.moduleId === m.id);
              const done = modLessons.filter((l) => completedLessons.includes(l.id)).length;
              const pct = modLessons.length ? Math.round((done / modLessons.length) * 100) : 0;
              return (
                <div key={m.id} className="space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="font-medium">
                      {m.order}. {m.title}
                    </span>
                    <span className="font-mono text-slate-400">
                      {done}/{modLessons.length} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                    <div className="h-full bg-blue-500 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Achievements */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] space-y-3">
          <h2 className="font-semibold text-base">Achievements</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {ACHIEVEMENTS.map((ach) => {
              const unlocked = unlockedAchievements.includes(ach.id);
              return (
                <div
                  key={ach.id}
                  className={`p-3 rounded-lg border flex items-start gap-3 ${
                    unlocked
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : 'border-slate-200 dark:border-[#2a303a] opacity-55'
                  }`}
                >
                  {unlocked ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <Award className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
                  )}
                  <div className="text-xs">
                    <div className="font-semibold">{ach.title}</div>
                    <p className="text-slate-500 dark:text-slate-400 mt-0.5">{ach.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
