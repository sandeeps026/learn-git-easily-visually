import { lazy, Suspense, useEffect } from 'react';
import { TopNav } from './components/layout/TopNav';
import { Modals } from './components/modals/Modals';
import { LandingPage } from './pages/LandingPage';
import { useUIStore } from './store/useUIStore';

const PlaygroundPage = lazy(() =>
  import('./pages/PlaygroundPage').then((m) => ({ default: m.PlaygroundPage }))
);
const EncyclopediaPage = lazy(() =>
  import('./pages/EncyclopediaPage').then((m) => ({ default: m.EncyclopediaPage }))
);
const ProgressPage = lazy(() =>
  import('./pages/ProgressPage').then((m) => ({ default: m.ProgressPage }))
);

export function App() {
  const { page, theme, fullscreen, toggleLeftSidebar, toggleTerminal } = useUIStore();

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (page !== 'playground') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleLeftSidebar();
      } else if ((e.ctrlKey || e.metaKey) && e.key === '`') {
        e.preventDefault();
        toggleTerminal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [page, toggleLeftSidebar, toggleTerminal]);

  return (
    <div
      className={`h-dvh w-screen flex flex-col overflow-hidden bg-slate-50 dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 ${
        fullscreen ? 'fixed inset-0 z-50' : ''
      }`}
    >
      <TopNav />
      <Suspense
        fallback={
          <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
            Loading workspace…
          </div>
        }
      >
        {page === 'landing' && <LandingPage />}
        {page === 'playground' && <PlaygroundPage />}
        {page === 'encyclopedia' && <EncyclopediaPage />}
        {page === 'progress' && <ProgressPage />}
      </Suspense>
      <Modals />
    </div>
  );
}

export default App;
