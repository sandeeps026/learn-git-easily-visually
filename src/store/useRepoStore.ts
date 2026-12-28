import { create } from 'zustand';
import {
  applyInteractiveRebaseTodo,
  cloneUniverse,
  createEmptyRepo,
  executeCommand,
  getActiveRepo,
  isAncestor,
  normalizePath,
  seedInitialCommit,
  treeToIndexMap,
  treeToWorkingTree,
} from '../engine';
import type {
  CommandResult,
  EducationalExplanation,
  RebaseTodoItem,
  SimulationUniverse,
  VisualOperationEvent,
} from '../engine';
import { LESSONS, type LessonDefinition } from '../data/lessons';
import { CHALLENGES, type ChallengeDefinition } from '../data/challenges';
import { SANDBOX_TEMPLATES } from '../data/templates';
import {
  decodeUniverseFromShareUrl,
  loadSnapshots,
  saveSnapshots,
  type SavedSnapshot,
} from '../utils/persistence';
import { useProgressStore } from './useProgressStore';
import { useUIStore } from './useUIStore';

export interface TerminalLogEntry {
  id: string;
  command?: string;
  stdout: string[];
  stderr: string[];
  exitCode: number;
  educational?: EducationalExplanation;
}

export interface PullRequestSim {
  id: string;
  author: string;
  sourceBranch: string;
  targetBranch: string;
  title: string;
  status: 'open' | 'merged';
  comments: Array<{ author: string; body: string }>;
}

interface RepoStoreState {
  terminalVersion: number;
  activeTemplateId: string;
  universe: SimulationUniverse;
  undoStack: SimulationUniverse[];
  redoStack: SimulationUniverse[];
  terminalLogs: TerminalLogEntry[];
  successfulCommands: string[];
  commandHistory: string[];
  selectedCommitHash: string | null;
  compareCommitA: string | null;
  compareCommitB: string | null;
  activeLessonId: string;
  activeChallengeId: string;
  validationBanner: { passed: boolean; feedback: string } | null;
  lastVisualEvent: VisualOperationEvent | null;
  interactivePrompt: CommandResult['interactivePrompt'] | null;
  snapshots: SavedSnapshot[];
  pullRequests: PullRequestSim[];

  runCommand: (input: string) => CommandResult;
  loadLesson: (lessonId: string) => void;
  loadChallenge: (challengeId: string) => void;
  loadTemplate: (templateId: string) => void;
  initTeamSimulator: () => void;
  switchDeveloperRepo: (repoId: string) => void;
  openPullRequest: (title: string, sourceBranch: string) => void;
  mergePullRequest: (prId: string) => void;
  commentPullRequest: (prId: string, author: string, body: string) => void;
  resetActiveScenario: () => void;
  undo: () => void;
  redo: () => void;
  updateWorkingFile: (path: string, content: string) => void;
  createWorkingFolder: (path: string) => void;
  renameWorkingFile: (oldPath: string, newPath: string) => void;
  deleteWorkingFile: (path: string) => void;
  selectCommit: (hash: string | null) => void;
  setCompareCommit: (slot: 'A' | 'B', hash: string | null) => void;
  submitInteractiveRebase: (todo: RebaseTodoItem[]) => void;
  dismissInteractivePrompt: () => void;
  saveCurrentSnapshot: (name: string) => void;
  restoreSavedSnapshot: (id: string) => void;
  deleteSavedSnapshot: (id: string) => void;
  importUniverse: (u: SimulationUniverse) => void;
  clearTerminal: () => void;
}

function buildTeamUniverse(): SimulationUniverse {
  const origin = createEmptyRepo('origin', 'team-repo', true);
  origin.bare = true;
  const c1 = seedInitialCommit(
    origin,
    {
      'README.md': '# Team Git App\n',
      'app.js': 'export function greet() {\n  return "Hello team";\n}\n',
    },
    'Initial team repository',
    1700000100,
    { name: 'Maintainer', email: 'maintainer@team.dev' }
  );

  const mkDev = (id: string, name: string, email: string) => {
    const r = createEmptyRepo(id, 'team-repo', true);
    r.config['user.name'] = name;
    r.config['user.email'] = email;
    r.objects = JSON.parse(JSON.stringify(origin.objects));
    r.refs.heads.main = c1.hash;
    r.refs.remotes.origin = { main: c1.hash };
    r.remotes.origin = { name: 'origin', url: 'https://github.com/team/team-repo.git', repoId: 'origin' };
    r.upstreams.main = { remote: 'origin', branch: 'main' };
    r.index = treeToIndexMap(r, c1.hash);
    r.workingTree = treeToWorkingTree(r, c1.hash);
    return r;
  };

  const you = mkDev('you', 'You', 'you@team.dev');
  const alice = mkDev('alice', 'Alice', 'alice@team.dev');
  const bob = mkDev('bob', 'Bob', 'bob@team.dev');

  // Alice starts a feature branch
  alice.HEAD = { type: 'symbolic', ref: 'refs/heads/feature/header' };
  alice.refs.heads['feature/header'] = c1.hash;
  seedInitialCommit(
    alice,
    {
      'README.md': '# Team Git App\n',
      'app.js': 'export function greet() {\n  return "Hello from Alice";\n}\n',
      'header.js': 'export const header = "Nav";\n',
    },
    'Add navigation header',
    1700000200,
    { name: 'Alice', email: 'alice@team.dev' }
  );

  return {
    activeRepoId: 'you',
    repos: { you, alice, bob, origin },
    cwd: '/',
    clock: 1700000300,
  };
}

const clearSelection = {
  selectedCommitHash: null, compareCommitA: null, compareCommitB: null,
  validationBanner: null, interactivePrompt: null, lastVisualEvent: null,
};

const sharedFromUrl = typeof window !== 'undefined' ? decodeUniverseFromShareUrl() : null;
const initialUniverse = sharedFromUrl ?? LESSONS[0].setup();

export const useRepoStore = create<RepoStoreState>((set, get) => ({
  terminalVersion: 0,
  activeTemplateId: 'diverged-branches',
  universe: initialUniverse,
  undoStack: [],
  redoStack: [],
  successfulCommands: [],
  terminalLogs: [
    {
      id: 'welcome',
      stdout: [
        'Git Playground Interactive Terminal — type `git help` or `help` to explore.',
      ],
      stderr: [],
      exitCode: 0,
    },
  ],
  commandHistory: [],
  selectedCommitHash: null,
  compareCommitA: null,
  compareCommitB: null,
  activeLessonId: LESSONS[0].id,
  activeChallengeId: CHALLENGES[0].id,
  validationBanner: null,
  lastVisualEvent: null,
  interactivePrompt: null,
  snapshots: typeof window !== 'undefined' ? loadSnapshots() : [],
  pullRequests: [],

  runCommand: (input) => {
    const trimmed = input.trim();
    const state = get();
    const res = executeCommand(state.universe, trimmed);

    if (res.clearTerminal) {
      set({
        universe: res.universe,
        terminalLogs: [],
        commandHistory: trimmed ? [trimmed, ...state.commandHistory].slice(0, 100) : state.commandHistory,
      });
      return res;
    }

    const logEntry: TerminalLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      command: trimmed,
      stdout: res.stdout,
      stderr: res.stderr,
      exitCode: res.exitCode,
      educational: res.educational,
    };

    const nextLogs = [...state.terminalLogs, logEntry].slice(-120);
    const nextHistory = trimmed ? [trimmed, ...state.commandHistory].slice(0, 100) : state.commandHistory;

    if (trimmed) {
      useProgressStore.getState().incrementCommandCount(trimmed);
    }

    if (res.exitCode === 0 && res.visualEvent) {
      const progress = useProgressStore.getState();
      if (res.visualEvent.operation === 'commit') progress.unlockAchievement('first-commit');
      if (res.visualEvent.operation === 'merge') progress.unlockAchievement('merge-master');
      if (res.visualEvent.operation === 'rebase') progress.unlockAchievement('rebase-expert');
      if (res.visualEvent.operation === 'branch' || res.visualEvent.operation === 'switch') {
        progress.unlockAchievement('branch-explorer');
      }
    }

    // Validate only the currently active mode (learn or challenges)
    let banner: { passed: boolean; feedback: string } | null = null;
    const uiMode = useUIStore.getState().mode;
    if (uiMode === 'learn') {
      const lesson = LESSONS.find((l) => l.id === state.activeLessonId);
      if (lesson) {
        const check = lesson.validate(res.universe);
        if (check.passed) {
          useProgressStore.getState().completeLesson(lesson.id, lesson.xp);
          banner = check;
        }
      }
    } else if (uiMode === 'challenges') {
      const challenge = CHALLENGES.find((c) => c.id === state.activeChallengeId);
      if (challenge) {
        const cCheck = challenge.validate(res.universe);
        if (cCheck.passed) {
          useProgressStore.getState().completeChallenge(challenge.id, challenge.xp);
          banner = cCheck;
        }
      }
    }

    const changed = res.universe !== state.universe;
    set({
      universe: res.universe,
      undoStack: changed ? [...state.undoStack, state.universe].slice(-30) : state.undoStack,
      redoStack: changed ? [] : state.redoStack,
      terminalLogs: nextLogs,
      successfulCommands: res.exitCode === 0 && !res.interactivePrompt
        ? [...state.successfulCommands.filter(c => c !== trimmed), trimmed].slice(-100)
        : state.successfulCommands,
      commandHistory: nextHistory,
      lastVisualEvent: res.visualEvent ?? state.lastVisualEvent,
      interactivePrompt: res.interactivePrompt ?? null,
      validationBanner: banner,
    });

    return res;
  },

  loadLesson: (lessonId) => {
    const lesson: LessonDefinition = LESSONS.find((l) => l.id === lessonId) ?? LESSONS[0];
    set({
      activeLessonId: lesson.id,
      universe: lesson.setup(),
      undoStack: [],
      redoStack: [],
      selectedCommitHash: null,
      compareCommitA: null,
      compareCommitB: null,
      validationBanner: null,
      lastVisualEvent: null,
      interactivePrompt: null,
      successfulCommands: [],
      terminalVersion: get().terminalVersion + 1,
      terminalLogs: [
        {
          id: `lesson-${lesson.id}`,
          stdout: [`Loaded lesson: ${lesson.title}`],
          stderr: [],
          exitCode: 0,
        },
      ],
    });
  },

  loadChallenge: (challengeId) => {
    const ch: ChallengeDefinition = CHALLENGES.find((c) => c.id === challengeId) ?? CHALLENGES[0];
    set({
      activeChallengeId: ch.id,
      universe: ch.setup(),
      undoStack: [],
      redoStack: [],
      selectedCommitHash: null,
      compareCommitA: null,
      compareCommitB: null,
      validationBanner: null,
      lastVisualEvent: null,
      interactivePrompt: null,
      successfulCommands: [],
      terminalVersion: get().terminalVersion + 1,
      terminalLogs: [
        {
          id: `challenge-${ch.id}`,
          stdout: [`Loaded challenge: ${ch.title}`],
          stderr: [],
          exitCode: 0,
        },
      ],
    });
  },

  loadTemplate: (templateId) => {
    const tpl = SANDBOX_TEMPLATES.find((t) => t.id === templateId) ?? SANDBOX_TEMPLATES[0];
    set({
      activeTemplateId: tpl.id,
      universe: tpl.build(),
      undoStack: [],
      redoStack: [],
      selectedCommitHash: null,
      compareCommitA: null,
      compareCommitB: null,
      validationBanner: null,
      lastVisualEvent: null,
      interactivePrompt: null,
      successfulCommands: [],
      terminalVersion: get().terminalVersion + 1,
      terminalLogs: [
        {
          id: `tpl-${tpl.id}`,
          stdout: [`Loaded sandbox template: ${tpl.name}`],
          stderr: [],
          exitCode: 0,
        },
      ],
    });
  },

  initTeamSimulator: () => {
    set({
      ...clearSelection,
      universe: buildTeamUniverse(),
      undoStack: [],
      redoStack: [],
      selectedCommitHash: null,
      pullRequests: [
        {
          id: 'pr-1',
          author: 'Alice',
          sourceBranch: 'feature/header',
          targetBranch: 'main',
          title: 'Add navigation header component',
          status: 'open',
          comments: [{ author: 'Bob', body: 'Looks clean! Push to origin so we can test it.' }],
        },
      ],
      successfulCommands: [],
      terminalVersion: get().terminalVersion + 1,
      terminalLogs: [
        {
          id: 'team-init',
          stdout: [
            'Team Collaboration Simulator active. Switch between You, Alice, and Bob in the left panel!',
          ],
          stderr: [],
          exitCode: 0,
        },
      ],
    });
  },

  switchDeveloperRepo: (repoId) => {
    const state = get();
    if (!state.universe.repos[repoId]) return;
    const next = cloneUniverse(state.universe);
    next.activeRepoId = repoId;
    next.cwd = '/';
    set({
      ...clearSelection,
      universe: next,
      selectedCommitHash: null,
      terminalLogs: [
        ...state.terminalLogs,
        {
          id: `dev-${Date.now()}`,
          stdout: [`Switched terminal workspace to developer '${repoId}' (${next.repos[repoId].config['user.name']}).`],
          stderr: [],
          exitCode: 0,
        },
      ],
    });
  },

  openPullRequest: (title, sourceBranch) => {
    if (sourceBranch === 'main') return;
    const state = get();
    const repo = getActiveRepo(state.universe);
    const pr: PullRequestSim = {
      id: `pr-${Date.now()}`,
      author: repo.config['user.name'],
      sourceBranch,
      targetBranch: 'main',
      title,
      status: 'open',
      comments: [],
    };
    set({ pullRequests: [pr, ...state.pullRequests] });
  },

  mergePullRequest: (prId) => {
    const state = get();
    const pr = state.pullRequests.find((p) => p.id === prId);
    if (!pr || pr.status === 'merged') return;
    const next = cloneUniverse(state.universe);
    const origin = next.repos.origin;
    const source = origin?.refs.heads[pr.sourceBranch];
    if (!source || origin.refs.heads[pr.targetBranch] === source || !isAncestor(origin, origin.refs.heads[pr.targetBranch], source)) return;
    origin.refs.heads[pr.targetBranch] = source;
    set({
      ...clearSelection,
      universe: next,
      pullRequests: state.pullRequests.map((p) =>
        p.id === prId ? { ...p, status: 'merged' } : p
      ),
    });
  },

  commentPullRequest: (prId, author, body) => {
    set((s) => ({
      pullRequests: s.pullRequests.map((p) =>
        p.id === prId ? { ...p, comments: [...p.comments, { author, body }] } : p
      ),
    }));
  },

  resetActiveScenario: () => {
    const state = get();
    switch (useUIStore.getState().mode) {
      case 'learn': return state.loadLesson(state.activeLessonId);
      case 'challenges': return state.loadChallenge(state.activeChallengeId);
      case 'team': return state.initTeamSimulator();
      case 'sandbox': return state.loadTemplate(state.activeTemplateId);
    }
  },

  undo: () => {
    const state = get();
    if (state.undoStack.length === 0) return;
    const prev = state.undoStack[state.undoStack.length - 1];
    set({
      ...clearSelection,
      universe: prev,
      undoStack: state.undoStack.slice(0, -1),
      redoStack: [state.universe, ...state.redoStack].slice(0, 30),
    });
  },

  redo: () => {
    const state = get();
    if (state.redoStack.length === 0) return;
    const next = state.redoStack[0];
    set({
      ...clearSelection,
      universe: next,
      undoStack: [...state.undoStack, state.universe].slice(-30),
      redoStack: state.redoStack.slice(1),
    });
  },

  updateWorkingFile: (path, content) => {
    const clean = normalizePath(path, '/');
    if (!clean) return;
    const state = get();
    const next = cloneUniverse(state.universe);
    const repo = getActiveRepo(next);
    repo.workingTree[clean] = content;
    set({
      ...clearSelection,
      universe: next,
      undoStack: [...state.undoStack, state.universe].slice(-30),
      redoStack: [],
    });
  },

  createWorkingFolder: (path) => {
    const clean = normalizePath(path, '/');
    if (!clean) return;
    const state = get();
    const next = cloneUniverse(state.universe);
    const repo = getActiveRepo(next);
    if (!repo.emptyDirs.includes(clean)) {
      repo.emptyDirs.push(clean);
    }
    set({
      ...clearSelection,
      universe: next,
      undoStack: [...state.undoStack, state.universe].slice(-30),
      redoStack: [],
    });
  },

  renameWorkingFile: (oldPath, newPath) => {
    const cleanOld = normalizePath(oldPath, '/');
    const cleanNew = normalizePath(newPath, '/');
    if (!cleanOld || !cleanNew || cleanOld === cleanNew) return;
    const state = get();
    const next = cloneUniverse(state.universe);
    const repo = getActiveRepo(next);
    if (repo.workingTree[cleanOld] === undefined || repo.workingTree[cleanNew] !== undefined) return;
    repo.workingTree[cleanNew] = repo.workingTree[cleanOld];
    delete repo.workingTree[cleanOld];
    set({
      ...clearSelection,
      universe: next,
      undoStack: [...state.undoStack, state.universe].slice(-30),
      redoStack: [],
    });
  },

  deleteWorkingFile: (path) => {
    const clean = normalizePath(path, '/');
    if (!clean) return;
    const state = get();
    const next = cloneUniverse(state.universe);
    const repo = getActiveRepo(next);
    delete repo.workingTree[clean];
    set({
      ...clearSelection,
      universe: next,
      undoStack: [...state.undoStack, state.universe].slice(-30),
      redoStack: [],
    });
  },

  selectCommit: (selectedCommitHash) => set({ selectedCommitHash }),

  setCompareCommit: (slot, hash) =>
    set(() => (slot === 'A' ? { compareCommitA: hash } : { compareCommitB: hash })),

  submitInteractiveRebase: (todo) => {
    const state = get();
    const res = applyInteractiveRebaseTodo(state.universe, todo);
    set({
      universe: res.universe,
      interactivePrompt: null,
      lastVisualEvent: res.visualEvent ?? state.lastVisualEvent,
      terminalLogs: [
        ...state.terminalLogs,
        {
          id: `rebase-${Date.now()}`,
          stdout: res.stdout,
          stderr: res.stderr,
          exitCode: res.exitCode,
        },
      ],
    });
  },

  dismissInteractivePrompt: () => set({ interactivePrompt: null }),

  saveCurrentSnapshot: (name) => {
    const state = get();
    const snap: SavedSnapshot = {
      id: `snap-${Date.now()}`,
      name,
      createdAt: Date.now(),
      universe: cloneUniverse(state.universe),
    };
    const next = [snap, ...state.snapshots].slice(0, 20);
    saveSnapshots(next);
    set({ snapshots: next });
  },

  restoreSavedSnapshot: (id) => {
    const state = get();
    const snap = state.snapshots.find((s) => s.id === id);
    if (!snap) return;
    set({
      ...clearSelection,
      redoStack: [],
      successfulCommands: [],
      terminalVersion: state.terminalVersion + 1,
      terminalLogs: [],
      universe: cloneUniverse(snap.universe),
      undoStack: [...state.undoStack, state.universe].slice(-30),
    });
  },

  deleteSavedSnapshot: (id) => {
    const next = get().snapshots.filter((s) => s.id !== id);
    saveSnapshots(next);
    set({ snapshots: next });
  },

  importUniverse: (u) => {
    set({
      ...clearSelection,
      successfulCommands: [],
      terminalVersion: get().terminalVersion + 1,
      terminalLogs: [],
      universe: u,
      undoStack: [],
      redoStack: [],
      selectedCommitHash: null,
    });
  },

  clearTerminal: () => set({ terminalLogs: [] }),
}));

if (sharedFromUrl) useUIStore.getState().setMode('sandbox');

// Keep immutable repository snapshots per mode for this tab's lifetime.
function workspace({ universe, undoStack, redoStack, terminalLogs, successfulCommands, commandHistory,
  validationBanner, interactivePrompt, lastVisualEvent, selectedCommitHash,
  compareCommitA, compareCommitB, pullRequests }: RepoStoreState) {
  return { universe, undoStack, redoStack, terminalLogs, successfulCommands, commandHistory,
    validationBanner, interactivePrompt, lastVisualEvent, selectedCommitHash,
    compareCommitA, compareCommitB, pullRequests };
}

type Mode = ReturnType<typeof useUIStore.getState>['mode'];
const sessions = new Map<Mode, ReturnType<typeof workspace>>();

export function openWorkspace(mode: Mode) {
  const ui = useUIStore.getState();
  const state = useRepoStore.getState();
  if (ui.mode !== mode) {
    sessions.set(ui.mode, workspace(state));
    const saved = sessions.get(mode);
    if (saved) useRepoStore.setState(saved);
    else {
      useRepoStore.setState({ commandHistory: [], pullRequests: [] });
      if (mode === 'learn') state.loadLesson(state.activeLessonId);
      if (mode === 'challenges') state.loadChallenge(state.activeChallengeId);
      if (mode === 'sandbox') state.loadTemplate(state.activeTemplateId);
      if (mode === 'team') state.initTeamSimulator();
    }
  }
  ui.setMode(mode);
}
