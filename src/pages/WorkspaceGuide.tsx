import { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, BookOpen, Check, ChevronDown, Eye, EyeOff, Lightbulb, ShieldAlert, Terminal } from 'lucide-react';
import { LESSONS } from '../data/lessons';
import { CHALLENGES } from '../data/challenges';
import { commandNotes } from '../data/guides';
import { computeStatus, getActiveRepo, getHeadBranchName, hasConflictMarkers } from '../engine';
import { useRepoStore } from '../store/useRepoStore';
import { useUIStore } from '../store/useUIStore';

export function RichText({ text }: { text: string }) {
  return <>{text.split(/(`[^`]+`)/g).map((piece, i) =>
    i % 2 ? <code key={i}>{piece.slice(1, -1)}</code> : piece
  )}</>;
}

function FolderArt() {
  return <svg className="guide-art" viewBox="0 0 180 112" fill="none" aria-hidden="true">
    <defs>
      <pattern id="dots" width="11" height="11" patternUnits="userSpaceOnUse">
        <circle cx="5" cy="5" r="1" fill="currentColor" opacity=".3"/>
      </pattern>
    </defs>
    <rect width="180" height="112" fill="url(#dots)"/>
    <g strokeWidth="2" strokeLinejoin="round" strokeLinecap="round">
      <path d="M39 86V25Q39 19 45 19H74L86 31H134Q140 31 140 37V85Z" stroke="currentColor" fill="var(--surface)"/>
      <path d="M39 86V25Q39 19 45 19H74L86 31H134Q140 31 140 37V85Z" fill="currentColor" opacity=".24"/>
      <path d="M55 58V37H116L126 47V63" stroke="var(--purple)" fill="var(--surface)"/>
      <path d="M39 89L31 51Q30 46 36 46H127Q132 46 133 51L141 88Q142 94 135 94H46Q40 94 39 89Z" fill="var(--surface)" stroke="currentColor"/>
      <path d="M39 89L31 51Q30 46 36 46H127Q132 46 133 51L141 88Q142 94 135 94H46Q40 94 39 89Z" fill="currentColor" opacity=".11"/>
      <path d="M77 61V79M77 74Q94 74 94 61" stroke="currentColor" strokeWidth="3"/>
      {[[77,59],[77,81],[94,59]].map(([x,y]) => <circle key={x+y} cx={x} cy={y} r="4" stroke="currentColor" fill="var(--surface)"/>)}
      <path d="M149 12V22M144 17H154M19 72V80M15 76H23" stroke="var(--purple)"/>
    </g>
  </svg>;
}

export function WorkspaceGuide({ hints, passed }: { hints: number; passed: boolean }) {
  const { mode, setCenterTab, hideCommands } = useUIStore();
  const { activeLessonId, activeChallengeId, universe, successfulCommands } = useRepoStore();
  const [revealed, setRevealed] = useState<string[]>([]);
  const repo = getActiveRepo(universe);
  const lesson = LESSONS.find(l => l.id === activeLessonId) ?? LESSONS[0];
  const challenge = CHALLENGES.find(c => c.id === activeChallengeId) ?? CHALLENGES[0];
  const learn = mode === 'learn';
  const practice = mode === 'challenges';
  const team = mode === 'team';
  const item = learn ? lesson : challenge;
  const guide = useRef<HTMLElement>(null);
  const help = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLLIElement>(null);
  const commands = learn ? lesson.suggestedCommands : practice ? [] :
    !repo.initialized ? ['git init'] : ['git status', 'git branch', 'git log --oneline'];
  const notes = learn ? commandNotes[lesson.id] : !repo.initialized ? ['Set up Git in this folder.'] :
    ['See which files have changed and which are ready to save.', 'Find your current branch next to the star.', 'Read your saved snapshots, newest first.'];
  const resolving = learn && lesson.id === 'm4-three-way-conflict' && !!repo.mergeState &&
    hasConflictMarkers(repo.workingTree['pricing.txt'] ?? '');
  // Check reversible operations against the repository, even if the learner used
  // the editor, a different command, or cleared the terminal.
  const status = computeStatus(repo);
  const staged = new Set(status.filter(s => s.staged && s.staged !== 'U').map(s => s.path));
  function completed(cmd: string) {
    if (learn) {
      if (cmd === 'git add pricing.txt') {
        // Keeping our side can resolve the merge without changing the HEAD tree.
        return !!repo.mergeState && !repo.mergeState.conflicts.includes('pricing.txt') &&
          repo.index['pricing.txt']?.[0]?.stage === 0 && !resolving;
      }
      if (cmd === 'git add .') return staged.has('auth.js');
      if (cmd.startsWith('git add ')) return staged.has(cmd.slice(8));
      if (cmd === 'git restore --staged notes.txt') return !staged.has('notes.txt');
      if (cmd === 'git merge feature/pricing') return repo.mergeState?.targetBranch === 'feature/pricing';
      if (cmd === 'touch auth.js') return Object.hasOwn(repo.workingTree, 'auth.js');
      if (cmd === 'git stash') return repo.stashes.length > 0;
      if (cmd === 'git bisect reset') return !repo.bisectState && successfulCommands.includes('git bisect reset');
      if (cmd.startsWith('git worktree add ')) return repo.worktrees.length > 0;
      if (cmd.startsWith('git switch ')) return getHeadBranchName(repo) === cmd.split(' ').at(-1);
    }
    return successfulCommands.includes(cmd);
  }
  const steps = commands.map((command, index) => {
    const cmd = command.replace('<hash>', repo.refs.heads.experimental?.slice(0, 7) ?? '<hash>');
    const done = completed(cmd);
    return { cmd, note: notes[index], done };
  });
  const next = steps.findIndex(step => !step.done);
  useEffect(() => {
    if (hints) help.current?.scrollIntoView({ block: 'nearest' });
  }, [hints]);
  useEffect(() => {
    if (next > 0 && !passed) current.current?.scrollIntoView({ block: 'nearest' });
  }, [next, passed]);

  useEffect(() => {
    if (passed && guide.current?.parentElement) guide.current.parentElement.scrollTop = 0;
  }, [passed]);

  return <article className="guide" ref={guide}>
    <header>
      <div>
        <div className="guide-label">
          {learn ? `Lesson ${lesson.order} of ${LESSONS.length} · ${lesson.moduleTitle}` :
            practice ? challenge.category : team ? 'Team simulator' : 'Sandbox'}
        </div>
        <h1>{learn || practice ? item.title : team ? 'Work with a teammate' : 'Explore your project'}</h1>
        <p><RichText text={learn ? lesson.task : practice ? challenge.scenario :
          team ? 'Choose Alice in the team panel to see her changes. Each teammate has a separate copy of the project.' :
          'Try commands here without affecting your own files. Use Undo in the sandbox panel to go back.'}/></p>
      </div>
      <FolderArt/>
    </header>
    {passed && <div className="guide-goal">
      <strong>{learn ? 'Lesson complete' : 'Challenge complete'}</strong>
      <RichText text={learn ? lesson.takeaway : challenge.recommendedWorkflow}/>
      <button className="inspect-result" onClick={() => setCenterTab(learn && lesson.id === 'm1-status' ? 'files' : 'graph')}>
        {learn && lesson.id === 'm1-status' ? 'View files' : 'View commit graph'}
      </button>
    </div>}
    {practice && !passed && <>
      <div className="guide-goal"><strong>Your goal</strong><RichText text={challenge.goal}/></div>
      {challenge.securityNote && <p><ShieldAlert size={18}/> {challenge.securityNote}</p>}
      <p>Type your solution in the terminal below. Choose <b>Hint</b> for a starting point or <b>Verify Solution</b> to check your work.</p>
    </>}
    {!practice && !passed && <>
      <div className="step-heading">
        <div className="step-title"><Terminal size={18}/> {learn ? 'What to do' : 'Try these commands'}</div>
        <p className="guide-tip">{learn && hideCommands ? 'Type each command from memory.' : <>Select a command, then choose <strong>Run</strong>.</>}</p>
        {learn && <button className="visibility-toggle" onClick={() => {
          setRevealed([]);
          useUIStore.setState({ hideCommands: !hideCommands });
        }}>
          {hideCommands ? <Eye size={14}/> : <EyeOff size={14}/>}
          {hideCommands ? 'Show commands' : 'Hide commands'}
        </button>}
      </div>
      <ol>
        {steps.map(({cmd, note, done}, i) => {
          const active = !passed && next === i;
          const edit = resolving && i === 1;
          return <li key={cmd} ref={active ? current : undefined} aria-current={active ? 'step' : undefined}>
            <span className="step-number">{done ? <Check aria-label="Step complete" size={16}/> : i + 1}</span>
            <div>
              {edit ? <><p>Open pricing.txt in Files. Choose Accept Current or Accept Incoming. Then return to Guide to stage the file.</p>
                <button className="insert" onClick={() => useUIStore.setState({ centerTab: 'files', fileRequest: {path: 'pricing.txt'} })}>Open Files</button></> : <>
                <p>{note}</p>
                {learn && hideCommands && !revealed.includes(cmd) ?
                  <button className="insert reveal" aria-label={'Reveal step ' + (i + 1)}
                    onClick={() => setRevealed(prev => [...prev, cmd])}>
                    <Eye size={14}/> Reveal command
                  </button> :
                  <button className="insert" aria-label={cmd} title="Insert into terminal"
                  onClick={() => useUIStore.setState({ terminalOpen: true, commandDraft: cmd })}>
                  <code>{cmd}</code><span>Insert <ArrowDownToLine size={16}/></span>
                </button>}
              </>}
            </div>
          </li>;
        })}
      </ol>
    </>}
    {hints > 0 && <div ref={help} className="guide-hints">
      {item.hints.slice(0, hints).map((hint, i) => <p key={i}><Lightbulb size={17}/><span><b>Hint {i + 1}. </b><RichText text={hint}/></span></p>)}
    </div>}
    {learn && <details>
      <summary><BookOpen size={17}/> How it works <ChevronDown size={16}/></summary>
      {lesson.explanation.map(line => <p key={line}><RichText text={line}/></p>)}
      {lesson.commonMistakes.map(line => <p key={line}><b>Watch out for </b><RichText text={line}/></p>)}
    </details>}
  </article>;
}
