import { computeCommitGraphLayout } from '../utils/graphLayout';
import { useEffect, useRef, useState } from 'react';
import { Lightbulb, CornerDownLeft, GitBranch, GitGraph, Play, RotateCcw, Terminal } from 'lucide-react';
import {
  createUniverse, executeCommand, getActiveRepo, getHeadBranchName,
  resolveHeadCommitHash, seedInitialCommit, type RepositoryState,
} from '../engine';

function example() {
  let world = createUniverse();
  const commit = (path: string, message: string) =>
    seedInitialCommit(getActiveRepo(world), { [path]: message + '\n' }, message, ++world.clock);
  const run = (command: string) => { world = executeCommand(world, command).universe; };
  commit('README.md', 'Initial commit');
  commit('index.html', 'Create homepage');
  run('git switch -c feature/login');
  commit('login.js', 'Build login form');
  commit('login.js', 'Validate credentials');
  run('git switch main');
  commit('style.css', 'Style homepage');
  run('git switch -c feature/ui');
  commit('theme.css', 'Define color palette');
  commit('theme.css', 'Add dark theme');
  run('git switch main');
  commit('app.js', 'Set up routing');
  commit('README.md', 'Update documentation');
  return world;
}

const tones = ['var(--mint)', 'var(--purple)', 'var(--orange)', '#5aa9ff'];

function History({ repo }: { repo: RepositoryState }) {
  const [selected, select] = useState('');
  const head = resolveHeadCommitHash(repo);
  const branch = getHeadBranchName(repo);
  const { nodes } = computeCommitGraphLayout(repo);
  const visible = nodes.filter(n => n.data.isReachable);
  const lanes = [...new Set(visible.map(n => n.data.lane))].sort((a, b) => a - b);
  const columns = [...new Set(visible.map(n => n.x))].sort((a, b) => a - b);
  const points = new Map(visible.map(({ id, x, data }) => {
    const { lane, commit, branches } = data;
    const tone = lane === 0 ? 0 : lane < 0 ? 1 : lane === 1 ? 2 : 3;
    return [id, {
      x: 36 + columns.indexOf(x) * 88,
      y: 40 + lanes.indexOf(lane) * 82,
      color: tones[tone], message: commit.message, parents: commit.parents, branches,
    }];
  }));
  const width = Math.max(500, 198 + (columns.length - 1) * 88);
  const height = Math.max(82, lanes.length * 82);
  const mergedTips = new Set([...points.values()].flatMap(p => p.parents.slice(1)));
  return <div className="demo-graph">
    <svg viewBox={`0 0 ${width} ${height}`} style={{ minWidth: width * 0.6, minHeight: height * 0.6 }} aria-label="Commit history">
      {[...points].map(([hash, p]) => p.parents.map((parent, i) => {
        const from = points.get(parent);
        if (!from) return null;
        const mid = (p.x + from.x) / 2;
        return <path key={hash + parent} fill="none" strokeWidth="2.6" stroke={i ? from.color : p.color}
          d={`M${from.x} ${from.y} C${mid} ${from.y} ${mid} ${p.y} ${p.x} ${p.y}`} />;
      }))}
      {[...points].map(([hash, p]) => {
        const names = p.branches;
        const active = head === hash;
        const name = active ? branch ?? 'HEAD' : names[0];
        const label = name && name.length > 14 ? name.slice(0, 13) + '…' : name;
        return <g transform={`translate(${p.x} ${p.y})`} key={hash} color={p.color}>
          <g role="button" tabIndex={0} aria-label={p.message} className="demo-node"
            onClick={() => select(hash)} onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(hash); }
            }}>
            <title>{p.message} {names?.join(', ')}</title>
            {active && <circle r="18" fill="currentColor" opacity=".16" />}
            <circle r="10" fill="var(--surface)" stroke="currentColor" strokeWidth="3" />
            <circle r="5" fill="currentColor" />
            <text y="31" textAnchor="middle" fontSize="11" fill="var(--muted)">{hash.slice(0, 7)}</text>
          </g>
          {label && mergedTips.has(hash) && <path d="M12 0 H68" stroke="currentColor" strokeDasharray="3 4" opacity=".65" />}
          {label && <g transform={mergedTips.has(hash) ? "translate(68 0)" : "translate(23 0)"}>
            <rect y="-13" width={label.length * 7.4 + 21} height="26" rx="6" fill="currentColor" fillOpacity=".11" stroke="currentColor" strokeOpacity=".4"/>
            <text x="10" y="4" fill="currentColor" fontSize="12">{label}</text>
            {active && name !== 'HEAD' && <text y="-22" x="1" fontSize="11" fontWeight="bold" fill="currentColor">HEAD ↓</text>}
          </g>}
        </g>;
      })}
    </svg>
    {points.has(selected) && <button className="commit-info" onClick={() => select('')}>{selected.slice(0,7)} · {points.get(selected)?.message} {points.get(selected)?.branches.join(', ')} ×</button>}
    {!points.size && <p>Make a commit to see your history.</p>}
  </div>;
}

export function LiveDemo() {
  const [world, setWorld] = useState(example);
  const [showWelcome, setShowWelcome] = useState(true);
  const [version, setVersion] = useState(0);
  const [input, setInput] = useState('');
  const [logs, setLogs] = useState<Array<{ cmd: string; out: string; error: string }>>([]);
  const [index, setIndex] = useState(0);
  const output = useRef<HTMLDivElement>(null);
  const repo = getActiveRepo(world);
  const branch = getHeadBranchName(repo);
  useEffect(() => {
    if (output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [logs]);
  const run = (cmd: string) => {
    if (!cmd.trim()) return;
    const result = executeCommand(world, cmd);
    if (!result.interactivePrompt) setWorld(result.universe);
    if (result.clearTerminal) setShowWelcome(false);
    setLogs(result.clearTerminal ? [] : [...logs, {
      cmd, out: result.stdout.join('\n'),
      error: result.interactivePrompt ? 'Open the sandbox for interactive rebase.' : result.stderr.join('\n'),
    }].slice(-50));
    setInput('');
    setIndex(0);
  };
  const targets = Object.keys(repo.refs.heads).filter(name => name !== branch);
  const target = targets.includes('main') ? 'main' : targets[0];
  const last = logs.at(-1);
  const explanation = last?.error ? 'Check the command in the terminal. You can reset this demo and try again.' :
    last?.cmd === 'git branch' ? 'The star marks your current branch. Switch branches to see the HEAD label move.' :
    last?.cmd.startsWith('git switch ') ? 'You switched branches. HEAD marks where your next commit will go.' :
    last?.cmd.startsWith('git merge ') ? 'A merge brings another branch’s changes into your current branch. Follow the lines to see the history.' :
    last?.cmd.startsWith('git log') ? 'Each line shows a saved snapshot. Match its short ID to a dot on the graph.' :
    'Each dot is a saved snapshot, called a commit. Select a dot to read its message.';
  return <section className="demo" aria-label="Live demo">
    <div className="graph-side">
      <h2><GitGraph size={17}/>Commit graph <span className="live"><i/> Live</span></h2>
      <History key={version} repo={repo}/>
    </div>
    <div className="shell-side">
      <h2><Terminal size={17}/> Terminal
        <button onClick={() => { setVersion(version + 1); setShowWelcome(true); setWorld(example()); setLogs([]); setInput(''); setIndex(0); }}>
          <RotateCcw size={14}/> Reset demo
        </button>
      </h2>
      <div className="demo-console">
        <div className="output" role="log" ref={output}>
          {showWelcome && <>
          <div><b>$</b> git status</div>
          <div>On branch <b>main</b></div>
          <div>nothing to commit, working tree clean</div>
          </>}
          {logs.map(({ cmd, out, error }, i) => <div key={i} className="mt-3">
            <b>$</b> {cmd}
            {out && <div>{out}</div>}
            {error && <div className="text-rose-400">{error}</div>}
          </div>)}
        </div>
        <form onSubmit={e => { e.preventDefault(); run(input); }}>
          <GitBranch size={15}/><span>{branch ?? 'HEAD'}</span><b>$</b>
          <input aria-label="Demo command" autoComplete="off" spellCheck={false} value={input}
            onKeyDown={e => {
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              const next = Math.min(logs.length, Math.max(0, index + (e.key === 'ArrowUp' ? 1 : -1)));
              setIndex(next);
              setInput(logs[logs.length - next]?.cmd ?? '');
            }}
            onChange={e => setInput(e.target.value)} placeholder="Type a Git command…" />
          <button aria-label="Run command"><CornerDownLeft size={16}/></button>
        </form>
      </div>
    </div>
    <div className="demo-actions">
      <p className="demo-explanation" aria-live="polite"><Lightbulb size={17}/>{explanation}</p>
      <strong>Run a command</strong>
      {['git branch', ...(target ? ['git switch ' + target, 'git merge ' + target] : ['git status']), 'git log --oneline'].map(cmd =>
        <button key={cmd} onClick={() => run(cmd)}><Play size={12} />{cmd}</button>)}
    </div>
  </section>;
}
