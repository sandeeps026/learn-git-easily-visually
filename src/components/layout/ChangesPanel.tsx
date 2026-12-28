import { useState } from 'react';
import { ChevronRight, FileCode, Minus, Plus, GitCommitHorizontal } from 'lucide-react';
import {
  computeFileDiff, computeStatus, getActiveRepo, hasConflictMarkers,
  readTreeFlat, resolveHeadCommitHash, type FileStatusEntry,
} from '../../engine';
import { useRepoStore } from '../../store/useRepoStore';
import { useUIStore } from '../../store/useUIStore';
import { fileCommand } from '../../utils/fileCommand';

const stateNames = { '?': 'Untracked', A: 'Added', M: 'Modified', D: 'Deleted', R: 'Renamed', U: 'Conflict' };

function Preview({path, before, after}: {path: string; before?: string; after?: string}) {
  // The line comparison uses a quadratic table. Bound the work for imported files.
  if ((before?.split('\n').length ?? 1) * (after?.split('\n').length ?? 1) > 500000 ||
    (before?.length ?? 0) + (after?.length ?? 0) > 100000) {
    return <p>File too large for an inline preview.</p>;
  }
  const diff = computeFileDiff(path, before, after);
  if (!diff?.lines.length) return <p>{after === undefined ? 'Empty file removed' : 'Empty file added'}</p>;
  if (!diff.additions && !diff.deletions) return <p>Final newline changed.</p>;
  return <div className="change-preview" tabIndex={0} aria-label={'Changes to ' + path}>
    {diff.lines.map((line, i) =>
      <div key={i} className={line.type}>
        {line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' '} {line.content}
      </div>)}
  </div>;
}

export function ChangesPanel({review}: {review: boolean}) {
  const { universe, runCommand } = useRepoStore();
  const repo = getActiveRepo(universe);
  const head = resolveHeadCommitHash(repo);
  const [message, setMessage] = useState('');
  const status: FileStatusEntry[] = repo.initialized ? computeStatus(repo) :
    Object.keys(repo.workingTree).sort().map(path => ({path, staged: null, unstaged: '?', ignored: false}));
  const working = status.filter(s => s.unstaged && !s.ignored);
  const staged = status.filter(s => s.staged && s.staged !== 'U');
  const conflicts = status.some(s => s.staged === 'U') || !!repo.mergeState?.conflicts.length;
  const base = review && head ? readTreeFlat(repo, head) : {};

  function group(items: FileStatusEntry[], inIndex: boolean) {
    const title = inIndex ? 'Staging area' : 'Working directory';
    return <section className="change-group" aria-label={title}>
      <h3>{title} <span>{items.length}</span></h3>
      {!items.length && <p>{inIndex ? 'Nothing staged' : staged.length ? 'No unstaged changes' : 'Clean working directory'}</p>}
      {items.map(item => {
        const {path} = item;
        const code = (inIndex ? item.staged : item.unstaged)!;
        const blob = repo.objects[repo.index[path]?.[0]?.hash];
        const indexed = blob?.type === 'blob' ? blob.content : undefined;
        const action = inIndex ? 'Unstage' : 'Stage';
        const command = fileCommand(inIndex ? head ? 'restore --staged' : 'rm --cached' : 'add', path, universe.cwd);
        const canStage = repo.initialized && !(code === 'U' && hasConflictMarkers(repo.workingTree[path] ?? ''));
        const openFile = () => useUIStore.setState({centerTab: 'files', fileRequest: {path}});
        const file = <><span className="status-code" data-code={code} title={stateNames[code]}>{code}</span><span>{path}</span></>;
        return <div key={path} className="change-item">
          <div className="change-row">
            {review && code !== 'U' ?
              <details>
                <summary title={'Review ' + path}><ChevronRight size={13}/>{file}</summary>
                <Preview path={path} before={inIndex ? base[path]?.content : indexed} after={inIndex ? indexed : repo.workingTree[path]}/>
                {repo.workingTree[path] !== undefined && <button className="open-edit" onClick={openFile}><FileCode size={13}/> Open in Files</button>}
              </details> :
              <button className="file-link" aria-label={'Open ' + path} disabled={repo.workingTree[path] === undefined}
                title={stateNames[code] + ' · ' + path} onClick={openFile}>{file}</button>}
            {canStage && <button className="stage-control" aria-label={action + ' ' + path} title={command}
              onClick={() => runCommand(command)}>{inIndex ? <Minus size={15}/> : <Plus size={15}/>}</button>}
          </div>
          {review && inIndex && item.unstaged && <p>Later edits are outside this commit.</p>}
        </div>;
      })}
    </section>;
  }

  return <div className="changes-panel">
    {review && <div className="review-title">
      <strong><GitCommitHorizontal size={18}/> Next commit</strong>
      <p>{!repo.initialized ? 'Run git init before staging files.' : conflicts ?
        'Resolve conflicts in Files, then stage the resolved files.' :
        'Expand a file to review changes. Use + to stage and − to unstage.'}</p>
    </div>}
    {review && group(staged, true)}
    {review && (staged.length > 0 || repo.mergeState) && !conflicts && <form className="commit-draft" onSubmit={e => {
      e.preventDefault();
      if (!message.trim()) return;
      useUIStore.setState({ terminalOpen: true, commandDraft: 'git commit -m ' + JSON.stringify(message.trim()) });
      setMessage('');
    }}>
      <input value={message} onChange={e => setMessage(e.target.value)} aria-label="Commit message" placeholder="Describe this change"/>
      <button disabled={!message.trim()}>Insert commit command</button>
      <p>Review it in the terminal, then press Run.</p>
    </form>}
    {group(working, false)}
    {!review && group(staged, true)}
  </div>;
}
