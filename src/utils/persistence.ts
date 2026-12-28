import type { SimulationUniverse } from '../engine';

const STORAGE_KEYS = {
  PROGRESS: 'git_playground_progress_v1',
  SETTINGS: 'git_playground_settings_v1',
  SANDBOX_SNAPSHOTS: 'git_playground_snapshots_v1',
};

export interface PersistedProgress {
  xp: number;
  completedLessons: string[];
  completedChallenges: string[];
  unlockedAchievements: string[];
  commandCount: number;
  lastUpdated: number;
}

export interface SavedSnapshot {
  id: string;
  name: string;
  createdAt: number;
  universe: SimulationUniverse;
}

export function safeLoadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeSaveJSON(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function parseProgress(raw: unknown): PersistedProgress | null {
  if (!raw || typeof raw !== 'object') return null;
  const { xp, completedLessons, completedChallenges, unlockedAchievements, commandCount, lastUpdated } = raw as PersistedProgress;
  if (![xp, commandCount, lastUpdated].every(n => Number.isSafeInteger(n) && n >= 0)) return null;
  if (![completedLessons, completedChallenges, unlockedAchievements].every(list =>
    Array.isArray(list) && list.every(item => typeof item === 'string') && new Set(list).size === list.length
  )) return null;
  return { xp, completedLessons, completedChallenges, unlockedAchievements, commandCount, lastUpdated };
}

export function loadProgress(): PersistedProgress {
  return parseProgress(safeLoadJSON(STORAGE_KEYS.PROGRESS, null)) ?? {
    xp: 0,
    completedLessons: [],
    completedChallenges: [],
    unlockedAchievements: [],
    commandCount: 0,
    lastUpdated: Date.now(),
  };
}

export function saveProgress(progress: PersistedProgress): void {
  safeSaveJSON(STORAGE_KEYS.PROGRESS, progress);
}

export function loadSnapshots(): SavedSnapshot[] {
  return safeLoadJSON<SavedSnapshot[]>(STORAGE_KEYS.SANDBOX_SNAPSHOTS, []);
}

export function saveSnapshots(snapshots: SavedSnapshot[]): boolean {
  return safeSaveJSON(STORAGE_KEYS.SANDBOX_SNAPSHOTS, snapshots);
}

/**
 * Validates an imported SimulationUniverse JSON object to prevent malformed/unsafe data.
 */
export function validateUniverseImport(raw: unknown): raw is SimulationUniverse {
  if (!raw || typeof raw !== 'object') return false;
  const u = raw as Partial<SimulationUniverse>;
  if (typeof u.activeRepoId !== 'string' || typeof u.cwd !== 'string') return false;
  if (!u.repos || typeof u.repos !== 'object') return false;
  if (!Object.hasOwn(u.repos, u.activeRepoId) || !Number.isFinite(u.clock)) return false;
  const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value);
  return Object.values(u.repos).every(repo => {
    if (!repo || typeof repo.name !== 'string' || typeof repo.initialized !== 'boolean') return false;
    if (![repo.objects, repo.refs?.heads, repo.refs?.remotes, repo.refs?.tags, repo.workingTree,
      repo.index, repo.config, repo.remotes, repo.upstreams].every(record)) return false;
    if (![repo.emptyDirs, repo.stashes, repo.reflog, repo.worktrees].every(Array.isArray)) return false;
    if (!Object.values(repo.workingTree).every(text => typeof text === 'string')) return false;
    if (!Object.values(repo.index).every(Array.isArray)) return false;
    if (repo.HEAD?.type === 'symbolic') return typeof repo.HEAD.ref === 'string';
    return repo.HEAD?.type === 'detached' && typeof repo.HEAD.hash === 'string';
  });
}

export function encodeUniverseToShareUrl(universe: SimulationUniverse): string {
  const json = JSON.stringify(universe);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  const b64 = btoa(bin);
  const url = new URL(window.location.href);
  url.hash = `state=${encodeURIComponent(b64)}`;
  return url.toString();
}

export function decodeUniverseFromShareUrl(): SimulationUniverse | null {
  try {
    const hash = window.location.hash;
    if (!hash.startsWith('#state=')) return null;
    const b64 = decodeURIComponent(hash.slice('#state='.length));
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json);
    return validateUniverseImport(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
