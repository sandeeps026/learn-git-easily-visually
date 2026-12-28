import './workspace.css';
import { useEffect, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  FileCode,
  GitGraph,
  HelpCircle,
  PanelBottomClose,
  PanelBottomOpen,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  BookOpen,
} from 'lucide-react';
import { WorkspaceGuide, RichText } from './WorkspaceGuide';
import { CHALLENGES } from '../data/challenges';
import { LESSONS } from '../data/lessons';
import { getActiveRepo, hasConflictMarkers } from '../engine';
import { useProgressStore } from '../store/useProgressStore';
import { useRepoStore } from '../store/useRepoStore';
import { useUIStore } from '../store/useUIStore';
import { FileExplorerPanel } from '../components/files/FileExplorerPanel';
import { CommitGraphPanel } from '../components/graph/CommitGraphPanel';
import { LeftSidebar } from '../components/layout/LeftSidebar';
import { RepositoryInspector } from '../components/layout/RepositoryInspector';
import { InteractiveTerminal } from '../components/terminal/InteractiveTerminal';
import { VisualExplainer } from '../components/visualizer/VisualExplainer';

export function PlaygroundPage() {
  const {
    mode,
    centerTab,
    leftSidebarOpen,
    rightSidebarOpen,
    terminalOpen,
    setCenterTab,
    toggleLeftSidebar,
    toggleRightSidebar,
    toggleTerminal,
  } = useUIStore();

  const {
    universe,
    activeLessonId,
    activeChallengeId,
    validationBanner,
    terminalVersion,
    loadLesson,
    loadChallenge,
  } = useRepoStore();

  const { completeLesson, completeChallenge } = useProgressStore();

  const [mobile, setMobile] = useState(() => window.innerWidth < 1024);
  const [drawer, setDrawer] = useState<'left' | 'right' | null>(null);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 1023px)');
    const resize = () => { setMobile(media.matches); setDrawer(null); };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawer(null);
    };
    media.addEventListener('change', resize);
    window.addEventListener('keydown', escape);
    return () => {
      media.removeEventListener('change', resize);
      window.removeEventListener('keydown', escape);
    };
  }, []);
  const fileRequest = useUIStore(s => s.fileRequest);
  const commandDraft = useUIStore(s => s.commandDraft);
  useEffect(() => {
    if (fileRequest || commandDraft) setDrawer(null);
  }, [fileRequest, commandDraft]);
  const [hintIdx, setHintIdx] = useState(0);
  const [checkResult, setCheckResult] = useState<{ passed: boolean; feedback: string } | null>(null);
  const [terminalHeight, setTerminalHeight] = useState<number>();

  const activeRepo = getActiveRepo(universe);
  const fileCount = Object.keys(activeRepo.workingTree).length;
  const conflictCount = Object.values(activeRepo.workingTree).filter((c) =>
    hasConflictMarkers(c)
  ).length;

  useEffect(() => {
    setDrawer(null);
    setHintIdx(0);
    setCheckResult(null);
  }, [activeLessonId, activeChallengeId, mode]);

  useEffect(() => {
    setCheckResult(validationBanner);
    if (validationBanner?.passed) setHintIdx(0);
  }, [validationBanner, universe]);

  const activeLesson = LESSONS.find((l) => l.id === activeLessonId) ?? LESSONS[0];
  const activeChallenge = CHALLENGES.find((c) => c.id === activeChallengeId) ?? CHALLENGES[0];
  const lessonIndex = LESSONS.findIndex((l) => l.id === activeLesson.id);
  const nextLesson = LESSONS[lessonIndex + 1];

  const guided = mode === 'learn' || mode === 'challenges';
  const activity = mode === 'learn' ? activeLesson : activeChallenge;
  const nextChallenge = CHALLENGES[CHALLENGES.indexOf(activeChallenge) + 1];

  useEffect(() => {
    if (guided) useUIStore.setState({ centerTab: 'guide', terminalOpen: true });
  }, [activeLessonId, activeChallengeId, mode, guided]);

  useEffect(() => { setDrawer(null); }, [centerTab]);

  const handleValidate = () => {
    if (mode === 'learn') {
      const res = activeLesson.validate(universe);
      setCheckResult(res);
      if (res.passed) completeLesson(activeLesson.id, activeLesson.xp);
    } else if (mode === 'challenges') {
      const res = activeChallenge.validate(universe);
      setCheckResult(res);
      if (res.passed) completeChallenge(activeChallenge.id, activeChallenge.xp);
    }
  };

  const startResizeTerminal = (e: React.MouseEvent) => {
    const startY = e.clientY;
    const startH = e.currentTarget.nextElementSibling?.clientHeight ?? 220;
    const onMove = (mv: MouseEvent) => {
      const delta = startY - mv.clientY;
      setTerminalHeight(Math.max(140, Math.min(460, startH + delta)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="workspace relative flex-1 min-h-0 flex overflow-hidden bg-slate-100 dark:bg-[#0d1117]">
      {/* Left Sidebar */}
      {mobile && drawer && <button aria-label="Close sidebar" onClick={() => setDrawer(null)} className="absolute inset-0 top-10 z-20 bg-black/50"/>}
      {(mobile ? drawer === 'left' : leftSidebarOpen) && (
        <div className="max-lg:absolute max-lg:z-30 max-lg:inset-y-0 max-lg:top-10 w-64 lg:w-56 xl:w-64 shrink-0 overflow-hidden">
          <LeftSidebar />
        </div>
      )}

      {/* Center Column: Instructions + Visualization + Terminal */}
      <div className="workspace-center flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* Workspace Toolbar */}
        <div className="workspace-bar h-10 shrink-0 px-3 border-b border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] flex items-center justify-between gap-2 text-xs overflow-hidden">
          <div className="flex items-center gap-1.5">
            <button
              onClick={mobile ? () => setDrawer(drawer === 'left' ? null : 'left') : toggleLeftSidebar}
              title="Toggle Left Sidebar"
              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-white/5 text-slate-500"
            >
              {(mobile ? drawer === 'left' : leftSidebarOpen) ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
            </button>

            <div className="workspace-tabs">
              {([
                ['guide', BookOpen, 'Guide', 'Guide'],
                ['graph', GitGraph, 'Commit Graph', 'Graph'],
                ['files', FileCode, 'Files (' + fileCount + ')', 'Files'],
                ['visualizer', Eye, 'Visual Explainer', 'Visuals'],
              ] as const).map(([id, Icon, label, short]) =>
                <button key={id} aria-label={label} onClick={() => setCenterTab(id)} aria-pressed={centerTab === id}>
                  <Icon size={16}/><span>{label}</span><small>{short}</small>
                  {id === 'files' && conflictCount > 0 && <b>{conflictCount}</b>}
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={toggleTerminal}
              title="Toggle Terminal"
              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-white/5 text-slate-500"
            >
              {terminalOpen ? <PanelBottomClose className="w-4 h-4" /> : <PanelBottomOpen className="w-4 h-4" />}
            </button>
            <button
              onClick={mobile ? () => setDrawer(drawer === 'right' ? null : 'right') : toggleRightSidebar}
              title="Toggle Repository Inspector"
              className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-white/5 text-slate-500"
            >
              {(mobile ? drawer === 'right' : rightSidebarOpen) ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 relative overflow-auto" key={mode + activity.id + terminalVersion}>
          {centerTab === 'guide' && <WorkspaceGuide hints={hintIdx} passed={!!checkResult?.passed} />}
          {centerTab === 'graph' && <CommitGraphPanel />}
          {centerTab === 'files' && <FileExplorerPanel />}
          {centerTab === 'visualizer' && <VisualExplainer />}
        </div>

        {guided && <div className="lesson-actions">
          {checkResult && <div role="status" className={checkResult.passed ? 'solved' : 'retry'}>
            <span><RichText text={checkResult.feedback}/></span>
            {checkResult.passed && <button className="primary-action" onClick={() => {
              if (mode === 'learn' && nextLesson) loadLesson(nextLesson.id);
              else if (mode === 'challenges' && nextChallenge) loadChallenge(nextChallenge.id);
              else useUIStore.getState().setPage('progress');
            }}>
              {mode === 'learn' ? nextLesson ? 'Next Lesson' : 'View Progress' :
                nextChallenge ? 'Next Challenge' : 'View Progress'} <ArrowRight size={16}/>
            </button>}
          </div>}
          <div className="action-row">
            <button onClick={() => {
              setCenterTab('guide');
              setHintIdx(h => centerTab !== 'guide' && h > 0 ? h : h >= activity.hints.length ? 0 : h + 1);
            }}><HelpCircle size={16}/> {centerTab === 'guide' && hintIdx === activity.hints.length ? 'Hide hints' : 'Hint'}</button>
            <button onClick={() => {
              setHintIdx(0);
              setCheckResult(null);
              setCenterTab('guide');
              if (mode === 'learn') loadLesson(activeLesson.id);
              else loadChallenge(activeChallenge.id);
            }}><RotateCcw size={15}/> Reset</button>
            <button className={checkResult?.passed ? '' : 'primary-action'} onClick={handleValidate}>
              <CheckCircle2 size={16}/> Verify Solution
            </button>
          </div>
        </div>}

        {/* Bottom Resizable Terminal */}
        {terminalOpen && (
          <>
            <div
              onMouseDown={startResizeTerminal}
              className="h-1.5 shrink-0 cursor-row-resize bg-slate-200 dark:bg-[#1a2029] hover:bg-blue-500/50 transition-colors"
              title="Drag to resize terminal"
            />
            <div style={{ height: terminalHeight ?? (centerTab === 'guide' ? 'clamp(170px, 50dvh - 190px, 220px)' : 220), maxHeight: mobile ? '29dvh' : '55dvh' }} className="shrink-0 min-h-0">
              <InteractiveTerminal key={mode + terminalVersion + universe.activeRepoId} />
            </div>
          </>
        )}
      </div>

      {/* Right Inspector Sidebar */}
      {(mobile ? drawer === 'right' : rightSidebarOpen) && (
        <div className="max-lg:absolute max-lg:right-0 max-lg:z-30 max-lg:inset-y-0 max-lg:top-10 w-64 lg:w-56 xl:w-64 shrink-0 overflow-hidden">
          <RepositoryInspector key={mode + terminalVersion} />
        </div>
      )}
    </div>
  );
}
