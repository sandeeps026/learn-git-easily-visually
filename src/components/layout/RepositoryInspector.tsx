import {
  Archive,
  Clock,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  Globe,
  Layers,
  Tag,
} from 'lucide-react';
import {
  getActiveRepo,
  getAllCommits,
  getBranchAheadBehind,
  getHeadBranchName,
} from '../../engine';
import { ChangesPanel } from './ChangesPanel';
import { useRepoStore } from '../../store/useRepoStore';
import { useUIStore, type InspectorTab } from '../../store/useUIStore';

const TABS: Array<{ id: InspectorTab; label: string; icon: typeof FolderGit2 }> = [
  { id: 'working', label: 'Working', icon: FolderGit2 },
  { id: 'staging', label: 'Staging', icon: Layers },
  { id: 'history', label: 'History', icon: GitCommitHorizontal },
  { id: 'branches', label: 'Branches', icon: GitBranch },
  { id: 'remotes', label: 'Remotes', icon: Globe },
  { id: 'stashes', label: 'Stashes', icon: Archive },
  { id: 'tags', label: 'Tags', icon: Tag },
  { id: 'reflog', label: 'Reflog', icon: Clock },
];

export function RepositoryInspector() {
  const { universe, selectCommit } = useRepoStore();
  const { inspectorTab, setInspectorTab, setCenterTab } = useUIStore();
  const repo = getActiveRepo(universe);

  const headBranch = getHeadBranchName(repo);
  const commits = getAllCommits(repo);

  return (
    <aside className="inspector h-full flex flex-col bg-white dark:bg-[#13171e] border-l border-slate-200 dark:border-[#2a303a] text-xs select-none">
      <div className="px-3 py-2 border-b border-slate-200 dark:border-[#2a303a] flex items-center justify-between">
        <span className="font-semibold text-slate-800 dark:text-slate-100">Repository</span>
        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400">
          {repo.name}
        </span>
      </div>

      {/* Compact tab selector */}
      <div className="grid grid-cols-4 gap-0.5 p-1 border-b border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#0f1319]">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = inspectorTab === tab.id;
          return (
            <button
              key={tab.id}
              aria-pressed={active}
              onClick={() => setInspectorTab(tab.id)}
              className={`py-1 px-1 rounded text-[10px] font-medium flex flex-col items-center gap-0.5 transition-colors ${
                active
                  ? 'bg-blue-600/15 text-blue-600 dark:text-blue-400'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-white/5'
              }`}
              title={tab.label}
            >
              <Icon className="w-3 h-3" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {(inspectorTab === 'working' || inspectorTab === 'staging') && (
          <ChangesPanel key={universe.activeRepoId + ':' + repo.name} review={inspectorTab === 'staging'} />
        )}
        {inspectorTab === 'working' && (
            <div>
              <div className="text-[10px] font-semibold tracking-wider uppercase text-slate-400 mb-1.5">
                Branches
              </div>
              {!Object.keys(repo.refs.heads).length && <p className="text-slate-500">{repo.initialized ? 'Your first commit will appear on ' + headBranch + '.' : 'Run git init to start a repository.'}</p>}
              <ul className="space-y-1 font-mono text-[11px]">
                {Object.keys(repo.refs.heads).map((b) => (
                  <li key={b} className="flex items-center justify-between px-1.5 py-1 rounded">
                    <span className="flex items-center gap-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          b === 'main'
                            ? 'bg-blue-500'
                            : b.includes('login') || b.includes('auth')
                              ? 'bg-purple-500'
                              : 'bg-emerald-500'
                        }`}
                      />
                      <span
                        className={
                          b === headBranch
                            ? 'font-semibold text-blue-500 dark:text-blue-400'
                            : 'text-slate-600 dark:text-slate-300'
                        }
                      >
                        {b}
                      </span>
                    </span>
                    {b === headBranch && (
                      <span className="text-[9px] px-1 rounded bg-blue-500/15 text-blue-400">
                        HEAD
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
        )}

        {inspectorTab === 'history' && (
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Commits ({commits.length})
            </div>
            {commits.length === 0 ? (
              <p className="text-slate-500 italic">No commits yet.</p>
            ) : (
              commits.map((c) => (
                <button
                  key={c.hash}
                  onClick={() => {
                    selectCommit(c.hash);
                    setCenterTab('graph');
                  }}
                  className="w-full text-left p-2 rounded border border-slate-200 dark:border-[#2a303a] hover:border-blue-500/40 bg-slate-50 dark:bg-[#0d1117] space-y-0.5"
                >
                  <div className="flex items-center justify-between font-mono text-[10px]">
                    <span className="text-blue-400">{c.hash.slice(0, 7)}</span>
                    <span className="text-slate-500">{c.author.name}</span>
                  </div>
                  <div className="text-slate-800 dark:text-slate-200 font-medium truncate">
                    {c.message}
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {inspectorTab === 'branches' && (
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Local Branches
            </div>
            {Object.entries(repo.refs.heads).map(([b, h]) => {
              const tracking = getBranchAheadBehind(repo, b);
              return (
                <div
                  key={b}
                  className="p-2 rounded border border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#0d1117] space-y-1 font-mono"
                >
                  <div className="flex items-center justify-between">
                    <span className={b === headBranch ? 'text-blue-400 font-semibold' : ''}>
                      {b === headBranch ? `* ${b}` : b}
                    </span>
                    <span className="text-slate-500">{h.slice(0, 7)}</span>
                  </div>
                  {tracking && (
                    <div className="text-[10px] text-cyan-400">
                      {tracking.upstream} (+{tracking.ahead} / -{tracking.behind})
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {inspectorTab === 'remotes' && (
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Configured Remotes
            </div>
            {Object.keys(repo.remotes).length === 0 ? (
              <p className="text-slate-500 italic">No remotes configured.</p>
            ) : (
              Object.values(repo.remotes).map((rem) => (
                <div
                  key={rem.name}
                  className="p-2 rounded border border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#0d1117] space-y-1"
                >
                  <div className="font-mono font-semibold text-cyan-400">{rem.name}</div>
                  <div className="text-[10px] text-slate-500 break-all">{rem.url}</div>
                  <div className="pt-1 space-y-0.5 font-mono text-[10px]">
                    {Object.entries(repo.refs.remotes[rem.name] || {}).map(([b, h]) => (
                      <div key={b} className="flex justify-between text-slate-400">
                        <span>{rem.name}/{b}</span>
                        <span>{h.slice(0, 7)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {inspectorTab === 'stashes' && (
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Stash Stack ({repo.stashes.length})
            </div>
            {repo.stashes.length === 0 ? (
              <p className="text-slate-500 italic">Stash list is empty.</p>
            ) : (
              repo.stashes.map((s, idx) => (
                <div
                  key={s.id}
                  className="p-2 rounded border border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#0d1117] font-mono"
                >
                  <div className="text-purple-400">stash@&#123;{idx}&#125;</div>
                  <div className="text-[11px] text-slate-300 mt-0.5">{s.message}</div>
                  <div className="text-[10px] text-slate-500">on {s.branch} ({s.baseCommit.slice(0, 7)})</div>
                </div>
              ))
            )}
          </div>
        )}

        {inspectorTab === 'tags' && (
          <div className="space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Tags ({Object.keys(repo.refs.tags).length})
            </div>
            {Object.keys(repo.refs.tags).length === 0 ? (
              <p className="text-slate-500 italic">No tags yet.</p>
            ) : (
              Object.entries(repo.refs.tags).map(([name, target]) => {
                const obj = repo.objects[target];
                const commitH = obj?.type === 'tag' ? obj.object : target;
                return (
                  <div
                    key={name}
                    className="p-2 rounded border border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#0d1117] flex justify-between font-mono"
                  >
                    <span className="text-amber-400">{name}</span>
                    <span className="text-slate-500">{commitH.slice(0, 7)}</span>
                  </div>
                );
              })
            )}
          </div>
        )}

        {inspectorTab === 'reflog' && (
          <div className="space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              HEAD Reflog
            </div>
            {repo.reflog.filter((e) => e.ref === 'HEAD').length === 0 ? (
              <p className="text-slate-500 italic">No reflog entries yet.</p>
            ) : (
              repo.reflog
                .filter((e) => e.ref === 'HEAD')
                .map((entry, idx) => (
                  <div
                    key={entry.id}
                    className="p-1.5 rounded border border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#0d1117] font-mono text-[10px]"
                  >
                    <div className="flex justify-between text-cyan-400">
                      <span>HEAD@&#123;{idx}&#125;</span>
                      <span>{entry.newHash.slice(0, 7)}</span>
                    </div>
                    <div className="text-slate-400 truncate">
                      {entry.action}: {entry.message}
                    </div>
                  </div>
                ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
