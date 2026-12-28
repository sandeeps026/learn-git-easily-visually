import { create } from 'zustand';
import { loadProgress, saveProgress, type PersistedProgress } from '../utils/persistence';

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  icon: string;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-commit', title: 'First Commit', description: 'Record your first commit snapshot.', icon: 'GitCommitHorizontal' },
  { id: 'branch-explorer', title: 'Branch Explorer', description: 'Create or switch branches in a lesson or sandbox.', icon: 'GitBranch' },
  { id: 'merge-master', title: 'Merge Master', description: 'Complete a merge lesson or challenge.', icon: 'GitMerge' },
  { id: 'conflict-resolver', title: 'Conflict Resolver', description: 'Resolve a real three-way merge conflict.', icon: 'ShieldAlert' },
  { id: 'rebase-expert', title: 'Rebase Expert', description: 'Rewrite branch history cleanly with rebase.', icon: 'Sparkles' },
  { id: 'recovery-specialist', title: 'Commit Recovery Specialist', description: 'Recover lost work via git reflog.', icon: 'History' },
  { id: 'internals-explorer', title: 'Git Internals Explorer', description: 'Inspect or write raw Git objects with plumbing commands.', icon: 'Cpu' },
];

interface ProgressState extends PersistedProgress {
  completeLesson: (lessonId: string, xp: number) => void;
  completeChallenge: (challengeId: string, xp: number) => void;
  unlockAchievement: (achievementId: string) => void;
  incrementCommandCount: (cmd: string) => void;
  importProgress: (data: PersistedProgress) => void;
  resetProgress: () => void;
}

export const useProgressStore = create<ProgressState>((set, get) => ({
  ...loadProgress(),

  completeLesson: (lessonId, xp) => {
    const state = get();
    if (state.completedLessons.includes(lessonId)) return;
    const next: PersistedProgress = {
      xp: state.xp + xp,
      completedLessons: [...state.completedLessons, lessonId],
      completedChallenges: state.completedChallenges,
      unlockedAchievements: [...state.unlockedAchievements],
      commandCount: state.commandCount,
      lastUpdated: Date.now(),
    };
    if (lessonId === 'm1-first-commit' && !next.unlockedAchievements.includes('first-commit')) {
      next.unlockedAchievements.push('first-commit');
    }
    if (lessonId === 'm3-branch-switch' && !next.unlockedAchievements.includes('branch-explorer')) {
      next.unlockedAchievements.push('branch-explorer');
    }
    if (lessonId === 'm4-fast-forward' && !next.unlockedAchievements.includes('merge-master')) {
      next.unlockedAchievements.push('merge-master');
    }
    if (lessonId === 'm4-three-way-conflict' && !next.unlockedAchievements.includes('conflict-resolver')) {
      next.unlockedAchievements.push('conflict-resolver');
    }
    if (lessonId === 'm7-rebase' && !next.unlockedAchievements.includes('rebase-expert')) {
      next.unlockedAchievements.push('rebase-expert');
    }
    if (lessonId === 'm6-reflog-recovery' && !next.unlockedAchievements.includes('recovery-specialist')) {
      next.unlockedAchievements.push('recovery-specialist');
    }
    if (lessonId === 'm10-internals' && !next.unlockedAchievements.includes('internals-explorer')) {
      next.unlockedAchievements.push('internals-explorer');
    }
    saveProgress(next);
    set(next);
  },

  completeChallenge: (challengeId, xp) => {
    const state = get();
    if (state.completedChallenges.includes(challengeId)) return;
    const next: PersistedProgress = {
      xp: state.xp + xp,
      completedLessons: state.completedLessons,
      completedChallenges: [...state.completedChallenges, challengeId],
      unlockedAchievements: [...state.unlockedAchievements],
      commandCount: state.commandCount,
      lastUpdated: Date.now(),
    };
    if (challengeId === 'ch-deleted-branch' && !next.unlockedAchievements.includes('recovery-specialist')) {
      next.unlockedAchievements.push('recovery-specialist');
    }
    saveProgress(next);
    set(next);
  },

  unlockAchievement: (achievementId) => {
    const state = get();
    if (state.unlockedAchievements.includes(achievementId)) return;
    const next: PersistedProgress = {
      xp: state.xp,
      completedLessons: state.completedLessons,
      completedChallenges: state.completedChallenges,
      unlockedAchievements: [...state.unlockedAchievements, achievementId],
      commandCount: state.commandCount,
      lastUpdated: Date.now(),
    };
    saveProgress(next);
    set(next);
  },

  incrementCommandCount: (cmd) => {
    const state = get();
    const unlocked = [...state.unlockedAchievements];
    if (cmd.startsWith('git branch') || cmd.startsWith('git switch')) {
      if (!unlocked.includes('branch-explorer')) unlocked.push('branch-explorer');
    }
    if (cmd.startsWith('git cat-file') || cmd.startsWith('git hash-object')) {
      if (!unlocked.includes('internals-explorer')) unlocked.push('internals-explorer');
    }
    const next: PersistedProgress = {
      xp: state.xp,
      completedLessons: state.completedLessons,
      completedChallenges: state.completedChallenges,
      unlockedAchievements: unlocked,
      commandCount: state.commandCount + 1,
      lastUpdated: Date.now(),
    };
    saveProgress(next);
    set(next);
  },

  importProgress: (data) => {
    saveProgress(data);
    set(data);
  },

  resetProgress: () => {
    const fresh: PersistedProgress = {
      xp: 0,
      completedLessons: [],
      completedChallenges: [],
      unlockedAchievements: [],
      commandCount: 0,
      lastUpdated: Date.now(),
    };
    saveProgress(fresh);
    set(fresh);
  },
}));
