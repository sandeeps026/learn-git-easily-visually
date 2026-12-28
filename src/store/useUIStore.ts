import { create } from 'zustand';
import { safeLoadJSON, safeSaveJSON } from '../utils/persistence';

export type AppPage = 'landing' | 'playground' | 'encyclopedia' | 'progress';
export type PlaygroundMode = 'learn' | 'sandbox' | 'challenges' | 'team';
export type CenterTab = 'guide' | 'graph' | 'files' | 'visualizer';
export type InspectorTab =
  | 'working'
  | 'staging'
  | 'history'
  | 'branches'
  | 'remotes'
  | 'stashes'
  | 'tags'
  | 'reflog';

interface UIState {
  page: AppPage;
  mode: PlaygroundMode;
  theme: 'dark' | 'light';
  centerTab: CenterTab;
  inspectorTab: InspectorTab;
  leftSidebarOpen: boolean;
  rightSidebarOpen: boolean;
  terminalOpen: boolean;
  commandDraft: string;
  hideCommands: boolean;
  fileRequest: { path: string } | null;
  fullscreen: boolean;
  learningMode: boolean;
  reducedMotion: boolean;
  animationSpeed: number;
  settingsOpen: boolean;

  setPage: (page: AppPage) => void;
  setMode: (mode: PlaygroundMode) => void;
  toggleTheme: () => void;
  setCenterTab: (tab: CenterTab) => void;
  setInspectorTab: (tab: InspectorTab) => void;
  toggleLeftSidebar: () => void;
  toggleRightSidebar: () => void;
  toggleTerminal: () => void;
  toggleFullscreen: () => void;
  setLearningMode: (on: boolean) => void;
  setReducedMotion: (on: boolean) => void;
  setAnimationSpeed: (speed: number) => void;
  setSettingsOpen: (open: boolean) => void;
}

const persisted = safeLoadJSON<{
  theme?: 'dark' | 'light';
  learningMode?: boolean;
  reducedMotion?: boolean;
  animationSpeed?: number;
}>('git_playground_settings_v1', {});

export const useUIStore = create<UIState>((set, get) => ({
  page: 'landing',
  mode: 'learn',
  theme: persisted.theme ?? 'dark',
  centerTab: 'graph',
  inspectorTab: 'working',
  leftSidebarOpen: true,
  rightSidebarOpen: true,
  terminalOpen: true,
  commandDraft: '',
  hideCommands: false,
  fileRequest: null,
  fullscreen: false,
  learningMode: persisted.learningMode ?? true,
  reducedMotion:
    persisted.reducedMotion ??
    (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
  animationSpeed: persisted.animationSpeed ?? 1,
  settingsOpen: false,

  setPage: (page) => set({ page }),
  setMode: (mode) => set(state => ({
    mode, page: 'playground',
    centerTab: state.mode === mode && state.page === 'playground' ? state.centerTab :
      mode === 'learn' || mode === 'challenges' ? 'guide' : 'graph',
  })),
  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    safeSaveJSON('git_playground_settings_v1', {
      theme: next,
      learningMode: get().learningMode,
      reducedMotion: get().reducedMotion,
      animationSpeed: get().animationSpeed,
    });
    set({ theme: next });
  },
  setCenterTab: (centerTab) => set({ centerTab }),
  setInspectorTab: (inspectorTab) => set({ inspectorTab }),
  toggleLeftSidebar: () => set((s) => ({ leftSidebarOpen: !s.leftSidebarOpen })),
  toggleRightSidebar: () => set((s) => ({ rightSidebarOpen: !s.rightSidebarOpen })),
  toggleTerminal: () => set((s) => ({ terminalOpen: !s.terminalOpen })),
  toggleFullscreen: () => set((s) => ({ fullscreen: !s.fullscreen })),
  setLearningMode: (learningMode) => {
    safeSaveJSON('git_playground_settings_v1', { theme: get().theme, animationSpeed: get().animationSpeed, reducedMotion: get().reducedMotion, learningMode });
    set({ learningMode });
  },
  setReducedMotion: (reducedMotion) => {
    safeSaveJSON('git_playground_settings_v1', { theme: get().theme, learningMode: get().learningMode, animationSpeed: get().animationSpeed, reducedMotion });
    set({ reducedMotion });
  },
  setAnimationSpeed: (animationSpeed) => {
    safeSaveJSON('git_playground_settings_v1', { theme: get().theme, learningMode: get().learningMode, reducedMotion: get().reducedMotion, animationSpeed });
    set({ animationSpeed });
  },
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
}));
