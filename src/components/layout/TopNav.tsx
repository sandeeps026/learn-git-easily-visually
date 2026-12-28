import { useEffect } from "react";
import {
  BookOpen,
  Compass,
  FlaskConical,
  GitBranch,
  Maximize2,
  Minimize2,
  Moon,
  Settings,
  Sun,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { useProgressStore } from '../../store/useProgressStore';
import { openWorkspace } from '../../store/useRepoStore';
import { useUIStore } from '../../store/useUIStore';

export function TopNav() {
  const { page, mode, theme, fullscreen, setPage, toggleTheme, setSettingsOpen } = useUIStore();
  const xp = useProgressStore((s) => s.xp);

  const navItems: Array<{
    id: string;
    label: string;
    icon: typeof Compass;
    active: boolean;
    onClick: () => void;
  }> = [
    {
      id: 'learn',
      label: 'Learn',
      icon: Compass,
      active: page === 'playground' && mode === 'learn',
      onClick: () => openWorkspace('learn'),
    },
    {
      id: 'sandbox',
      label: 'Sandbox',
      icon: FlaskConical,
      active: page === 'playground' && mode === 'sandbox',
      onClick: () => openWorkspace('sandbox'),
    },
    {
      id: 'challenges',
      label: 'Challenges',
      icon: Zap,
      active: page === 'playground' && mode === 'challenges',
      onClick: () => openWorkspace('challenges'),
    },
    {
      id: 'team',
      label: 'Team Sim',
      icon: Users,
      active: page === 'playground' && mode === 'team',
      onClick: () => openWorkspace('team'),
    },
    {
      id: 'encyclopedia',
      label: 'Git Reference',
      icon: BookOpen,
      active: page === 'encyclopedia',
      onClick: () => setPage('encyclopedia'),
    },
    {
      id: 'progress',
      label: 'Progress',
      icon: Trophy,
      active: page === 'progress',
      onClick: () => setPage('progress'),
    },
  ];

  useEffect(() => {
    const sync = () => useUIStore.setState({ fullscreen: Boolean(document.fullscreenElement) });
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  return (
    <header className="site-header h-16 shrink-0 border-b border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] px-3 flex items-center justify-between gap-2 select-none overflow-hidden">
      <div className="flex items-center gap-3 xl:gap-10 min-w-0 flex-1 overflow-hidden">
        <button
          onClick={() => setPage('landing')}
          className="flex items-center gap-2 text-left group  shrink-0"
          title="Go to Git Playground Home"
        >
          <span className="brand-mark"><GitBranch size={21} strokeWidth={2.4} /></span>
          <span className="font-bold text-lg tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Git Playground
          </span>
        </button>

        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center gap-1 min-w-0 overflow-x-auto"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                aria-current={item.active ? "page" : undefined}
                onClick={item.onClick}
                className={`px-2 xl:px-3 py-2 rounded-md text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  item.active
                    ? 'bg-blue-600/15 text-blue-600 dark:text-blue-400 border border-blue-500/30'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <select
          aria-label="Mobile navigation"
          value={navItems.find((i) => i.active)?.id ?? 'home'}
          onChange={(e) => {
            if (e.target.value === 'home') {
              setPage('landing');
              return;
            }
            navItems.find((i) => i.id === e.target.value)?.onClick();
          }}
          className="min-w-0 lg:hidden px-2 py-1 rounded-md text-xs bg-slate-100 dark:bg-[#0d1117] border border-slate-200 dark:border-[#2a303a] text-slate-800 dark:text-slate-200"
        >
          <option value="home">Home</option>
          {navItems.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <span className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-mono bg-purple-500/10 text-purple-600 dark:text-purple-300 border border-purple-500/20 whitespace-nowrap">
          <Zap size={13} /> {xp} XP
        </span>

        <button
          onClick={toggleTheme}
          aria-label="Toggle color theme"
          title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          className="p-1.5 rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-100"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          disabled={!document.fullscreenEnabled}
          onClick={() => {
            const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
            change.catch(() => window.alert("Fullscreen is unavailable in this browser."));
          }}
          aria-label="Toggle fullscreen"
          title="Toggle Full-Screen Mode"
          className="hidden sm:inline-flex p-1.5 rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-100"
        >
          {fullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        <button
          onClick={() => setSettingsOpen(true)}
          aria-label="Open settings"
          title="Settings & Accessibility"
          className="p-1.5 rounded-md text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 hover:text-slate-900 dark:hover:text-slate-100"
        >
          <Settings className="w-4 h-4" />
        </button>

      </div>
    </header>
  );
}
