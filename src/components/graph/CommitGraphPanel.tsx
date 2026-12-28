import { useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FileText,
  FolderTree,
  GitCommitHorizontal,
  GitCompare,
  GitMerge,
  Maximize,
  Tag,
  X,
} from 'lucide-react';
import {
  computeFileDiff,
  getActiveRepo,
  getCommitAncestors,
  readTreeFlat,
} from '../../engine';
import { useRepoStore } from '../../store/useRepoStore';
import { useUIStore } from '../../store/useUIStore';
import {
  computeCommitGraphLayout,
  getBranchColor,
  type GraphCommitNodeData,
} from '../../utils/graphLayout';

function CommitNode({ data }: NodeProps<Node<GraphCommitNodeData>>) {
  const {
    commit,
    color,
    isHead,
    branches,
    remoteBranches,
    tags,
    isSelected,
    isCompareA,
    isCompareB,
    isAncestorHighlight,
    isReachable,
    pattern,
  } = data;

  return (
    <div className="relative w-[120px] flex flex-col items-center group">
      <Handle type="target" position={Position.Left} style={{ left: 44, top: 16 }} className="!opacity-0 !w-2 !h-2" />
      <Handle type="source" position={Position.Right} style={{ right: 44, top: 16 }} className="!opacity-0 !w-2 !h-2" />

      {/* Top badges for remote branches, tags, or dangling reflog status */}
      {(remoteBranches.length > 0 || tags.length > 0 || !isReachable) && (
        <div className="absolute -top-7 flex items-center gap-1 whitespace-nowrap pointer-events-none">
          {!isReachable && (
            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-slate-500/20 text-slate-400 border border-slate-500/30">
              reflog
            </span>
          )}
          {remoteBranches.map((rb) => (
            <span
              key={rb}
              className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-cyan-500/15 text-cyan-400 border border-cyan-500/30"
            >
              {rb}
            </span>
          ))}
          {tags.map((t) => (
            <span
              key={t}
              className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-amber-500/15 text-amber-400 border border-amber-500/30 flex items-center gap-0.5"
            >
              <Tag className="w-2.5 h-2.5" />
              {t}
            </span>
          ))}
        </div>
      )}

      {/* Hollow ring commit circle */}
      <div
        className={`w-8 h-8 rounded-full flex items-center justify-center transition-transform duration-150 bg-white dark:bg-[#0d1117] ${
          isSelected || isCompareA || isCompareB ? 'scale-125' : 'group-hover:scale-110'
        } ${!isReachable ? 'opacity-55' : ''}`}
        style={{
          border: `3px ${pattern === 'solid' ? 'solid' : pattern === 'dashed' ? 'dashed' : 'dotted'} ${color}`,
          boxShadow: isHead
            ? `0 0 0 3px rgba(59,130,246,0.28)`
            : isAncestorHighlight
              ? `0 0 0 3px rgba(34,211,238,0.35)`
              : isSelected
                ? `0 0 0 3px rgba(168,85,247,0.4)`
                : undefined,
        }}
        title={`${commit.hash.slice(0, 7)} — ${commit.message}`}
      >
        {commit.parents.length > 1 ? (
          <GitMerge className="w-3.5 h-3.5" style={{ color }} />
        ) : (
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: color }} />
        )}
      </div>

      {/* Commit short hash & message preview */}
      <div className="mt-1.5 flex flex-col items-center pointer-events-none">
        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
          {commit.hash.slice(0, 7)}
        </span>
        <span className="text-[10px] text-slate-700 dark:text-slate-300 max-w-[110px] truncate">
          {commit.message.split('\n')[0]}
        </span>
      </div>

      {/* Branch + HEAD pills */}
      {(branches.length > 0 || isHead) && (
        <div className="mt-1 flex flex-wrap justify-center gap-1 max-w-[160px]">
          {branches.map((b) => {
            const active = isHead && b === data.headBranch;
            return (
              <span
                key={b}
                className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold text-white shadow-sm whitespace-nowrap"
                style={{
                  backgroundColor: active ? color : `${color}28`,
                  border: `1px solid ${color}`,
                  color: active ? '#ffffff' : color,
                }}
              >
                {active ? `HEAD · ${b}` : b}
              </span>
            );
          })}
          {isHead && !data.headBranch && (
            <span className="px-2 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-amber-500 text-slate-950">
              HEAD (detached)
            </span>
          )}
        </div>
      )}
    </div>
  );
}

const nodeTypes = { commitNode: CommitNode };

function AutoFitController({
  nodeCount,
  refSignature,
  reducedMotion,
}: {
  nodeCount: number;
  refSignature: string;
  reducedMotion: boolean;
}) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    if (nodeCount === 0) return;
    const id = requestAnimationFrame(() => {
      fitView({ padding: 0.35, duration: reducedMotion ? 0 : 240 });
    });
    return () => cancelAnimationFrame(id);
  }, [nodeCount, refSignature, fitView, reducedMotion]);
  return null;
}

function CommitGraphInner() {
  const {
    universe,
    selectedCommitHash,
    compareCommitA,
    compareCommitB,
    selectCommit,
    setCompareCommit,
  } = useRepoStore();
  const reducedMotion = useUIStore((s) => s.reducedMotion);
  const theme = useUIStore((s) => s.theme);
  const { fitView } = useReactFlow();
  const repo = getActiveRepo(universe);

  const [showDangling, setShowDangling] = useState(true);
  const [drawerTab, setDrawerTab] = useState<'diff' | 'tree'>('diff');
  const [copiedSha, setCopiedSha] = useState(false);

  const highlightedAncestors = useMemo(() => {
    if (!selectedCommitHash) return new Set<string>();
    return getCommitAncestors(repo, selectedCommitHash);
  }, [repo, selectedCommitHash]);

  const layout = useMemo(
    () =>
      computeCommitGraphLayout(repo, {
        selectedCommitHash,
        compareA: compareCommitA,
        compareB: compareCommitB,
        highlightedAncestors,
      }),
    [repo, selectedCommitHash, compareCommitA, compareCommitB, highlightedAncestors]
  );

  const visibleNodeIds = useMemo(() => {
    if (showDangling) return new Set(layout.nodes.map((n) => n.id));
    return new Set(layout.nodes.filter((n) => n.data.isReachable).map((n) => n.id));
  }, [layout.nodes, showDangling]);

  const hasDangling = useMemo(
    () => layout.nodes.some((n) => !n.data.isReachable),
    [layout.nodes]
  );

  const rfNodes: Node<GraphCommitNodeData>[] = useMemo(
    () =>
      layout.nodes
        .filter((n) => visibleNodeIds.has(n.id))
        .map((n) => ({
          id: n.id,
          type: 'commitNode',
          position: { x: n.x, y: n.y },
          data: n.data,
        })),
    [layout.nodes, visibleNodeIds]
  );

  const rfEdges: Edge[] = useMemo(
    () =>
      layout.edges
        .filter((e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target))
        .map((e) => {
          const targetNode = layout.nodes.find((n) => n.id === e.target);
          const isDanglingEdge = targetNode ? !targetNode.data.isReachable : false;
          return {
            id: e.id,
            source: e.source,
            target: e.target,
            type: 'default',
            animated: !reducedMotion && e.animated,
            style: {
              stroke: e.color,
              strokeWidth: e.isMergeEdge ? 2.5 : 3,
              strokeDasharray: e.isMergeEdge || isDanglingEdge ? '5 4' : undefined,
              opacity: isDanglingEdge ? 0.5 : 1,
            },
          };
        }),
    [layout.edges, layout.nodes, visibleNodeIds, reducedMotion]
  );

  const selectedCommit = selectedCommitHash ? repo.objects[selectedCommitHash] : null;
  const selectedTreeFiles = useMemo(() => {
    if (!selectedCommit || selectedCommit.type !== 'commit') return {};
    return readTreeFlat(repo, selectedCommit.hash);
  }, [repo, selectedCommit]);

  const selectedChanges = useMemo(() => {
    if (!selectedCommit || selectedCommit.type !== 'commit') return [];
    const parentFiles = selectedCommit.parents[0]
      ? readTreeFlat(repo, selectedCommit.parents[0])
      : {};
    const paths = new Set([...Object.keys(parentFiles), ...Object.keys(selectedTreeFiles)]);
    return Array.from(paths)
      .sort()
      .map((p) => computeFileDiff(p, parentFiles[p]?.content, selectedTreeFiles[p]?.content))
      .filter((d): d is NonNullable<typeof d> => d !== null);
  }, [repo, selectedCommit, selectedTreeFiles]);

  const compareChanges = useMemo(() => {
    if (!compareCommitA || !compareCommitB) return null;
    const filesA = readTreeFlat(repo, compareCommitA);
    const filesB = readTreeFlat(repo, compareCommitB);
    const paths = new Set([...Object.keys(filesA), ...Object.keys(filesB)]);
    return Array.from(paths)
      .sort()
      .map((p) => computeFileDiff(p, filesA[p]?.content, filesB[p]?.content))
      .filter((d): d is NonNullable<typeof d> => d !== null);
  }, [repo, compareCommitA, compareCommitB]);

  const branchLegend = useMemo(
    () =>
      Object.keys(repo.refs.heads)
        .sort((a, b) => (a === 'main' ? -1 : b === 'main' ? 1 : a.localeCompare(b)))
        .map((name, idx) => ({ name, color: getBranchColor(name, idx) })),
    [repo.refs.heads]
  );

  const refSignature = `${Object.entries(repo.refs.heads)
    .map(([k, v]) => `${k}:${v}`)
    .join('|')}|${repo.HEAD.type === 'detached' ? repo.HEAD.hash : repo.HEAD.ref}`;

  if (!repo.initialized) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500 dark:text-slate-400">
        <GitCommitHorizontal className="w-10 h-10 mb-3 opacity-40" />
        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
          Not yet a Git repository
        </p>
        <p className="text-xs mt-1 max-w-sm">
          Run <code className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/10">git init</code> in
          the terminal below to initialize the commit graph.
        </p>
      </div>
    );
  }

  if (rfNodes.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500 dark:text-slate-400">
        <GitCommitHorizontal className="w-10 h-10 mb-3 text-blue-400/60" />
        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
          Repository initialized — no commits yet
        </p>
        <p className="text-xs mt-1 max-w-sm">
          Stage files with <code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-white/10">git add .</code>{' '}
          and commit with{' '}
          <code className="px-1 py-0.5 rounded bg-slate-200 dark:bg-white/10">
            git commit -m "Initial commit"
          </code>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full flex">
      <div className="flex-1 h-full relative">
        {/* Top Graph Overlay: Branch Legend + Controls */}
        <div className="absolute top-2.5 left-2.5 right-2.5 z-10 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="flex flex-wrap items-center gap-1.5 pointer-events-auto">
            {branchLegend.map((b) => (
              <span
                key={b.name}
                className="px-2 py-0.5 rounded-md text-[10px] font-mono border bg-white/90 dark:bg-[#13171e]/90 backdrop-blur flex items-center gap-1.5"
                style={{ borderColor: `${b.color}60`, color: b.color }}
              >
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: b.color }} />
                {b.name}
              </span>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto">
            {hasDangling && (
              <button
                onClick={() => setShowDangling((s) => !s)}
                className={`px-2 py-1 rounded-md text-[10px] font-medium border bg-white/90 dark:bg-[#13171e]/90 backdrop-blur flex items-center gap-1 ${
                  showDangling
                    ? 'border-cyan-500/40 text-cyan-500'
                    : 'border-slate-300 dark:border-[#2a303a] text-slate-400'
                }`}
                title="Toggle commits unreachable by branches (recoverable via git reflog)"
              >
                {showDangling ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                Reflog Commits
              </button>
            )}
            <button
              onClick={() => fitView({ padding: 0.35, duration: reducedMotion ? 0 : 240 })}
              className="px-2 py-1 rounded-md text-[10px] font-medium border border-slate-300 dark:border-[#2a303a] bg-white/90 dark:bg-[#13171e]/90 backdrop-blur text-slate-600 dark:text-slate-300 hover:border-blue-500/40 flex items-center gap-1"
              title="Fit graph to view"
            >
              <Maximize className="w-3 h-3" /> Fit
            </button>
          </div>
        </div>

        <ReactFlow
          nodes={rfNodes}
          edges={rfEdges}
          nodeTypes={nodeTypes}
          onNodeClick={(_, node) => selectCommit(node.id)}
          fitView
          fitViewOptions={{ padding: 0.38 }}
          colorMode={theme}
          proOptions={{ hideAttribution: true }}
        >
          <AutoFitController
            nodeCount={rfNodes.length}
            refSignature={refSignature}
            reducedMotion={reducedMotion}
          />
          <Background gap={24} size={1} color={theme === 'dark' ? '#1f2630' : '#e2e8f0'} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>

      {/* Commit Detail & Ancestor / Comparison / Snapshot Drawer */}
      {(selectedCommit?.type === 'commit' || (compareCommitA && compareCommitB)) && (
        <aside className="w-76 shrink-0 border-l border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] p-3 overflow-y-auto text-xs">
          {selectedCommit?.type === 'commit' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-slate-900 dark:text-slate-100 font-mono">
                    {selectedCommit.hash.slice(0, 7)}
                  </span>
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(selectedCommit.hash);
                      setCopiedSha(true);
                      setTimeout(() => setCopiedSha(false), 1500);
                    }}
                    title="Copy full commit SHA"
                    className="p-1 rounded hover:bg-slate-100 dark:hover:bg-white/10 text-slate-400"
                  >
                    {copiedSha ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  </button>
                </div>
                <button
                  onClick={() => selectCommit(null)}
                  className="p-1 rounded hover:bg-slate-100 dark:hover:bg-white/10"
                  aria-label="Close commit details"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-slate-700 dark:text-slate-200 font-medium whitespace-pre-wrap">
                {selectedCommit.message}
              </p>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5 font-mono">
                <div>Author: {selectedCommit.author.name}</div>
                <div>Tree: {selectedCommit.tree.slice(0, 7)}</div>
                <div>
                  Parents:{' '}
                  {selectedCommit.parents.length > 0
                    ? selectedCommit.parents.map((p) => p.slice(0, 7)).join(', ')
                    : 'root'}
                </div>
                <div>Ancestors highlighted: {highlightedAncestors.size}</div>
                {repo.notes[selectedCommit.hash] && (
                  <div className="pt-1 text-amber-400">Note: {repo.notes[selectedCommit.hash]}</div>
                )}
              </div>

              <div className="flex gap-1.5 pt-1">
                <button
                  onClick={() => setCompareCommit('A', selectedCommit.hash)}
                  className={`flex-1 px-2 py-1 rounded border text-[11px] font-mono flex items-center justify-center gap-1 ${
                    compareCommitA === selectedCommit.hash
                      ? 'border-cyan-500 bg-cyan-500/15 text-cyan-400'
                      : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  <GitCompare className="w-3 h-3" /> Compare A
                </button>
                <button
                  onClick={() => setCompareCommit('B', selectedCommit.hash)}
                  className={`flex-1 px-2 py-1 rounded border text-[11px] font-mono flex items-center justify-center gap-1 ${
                    compareCommitB === selectedCommit.hash
                      ? 'border-purple-500 bg-purple-500/15 text-purple-400'
                      : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-white/5'
                  }`}
                >
                  <GitCompare className="w-3 h-3" /> Compare B
                </button>
              </div>

              {/* Diff vs Full Snapshot Tabs */}
              <div className="flex gap-1 pt-2 border-t border-slate-200 dark:border-[#2a303a]">
                <button
                  onClick={() => setDrawerTab('diff')}
                  className={`flex-1 py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 ${
                    drawerTab === 'diff'
                      ? 'bg-blue-600/15 text-blue-400'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <FileText className="w-3 h-3" /> Diff ({selectedChanges.length})
                </button>
                <button
                  onClick={() => setDrawerTab('tree')}
                  className={`flex-1 py-1 rounded text-[11px] font-medium flex items-center justify-center gap-1 ${
                    drawerTab === 'tree'
                      ? 'bg-blue-600/15 text-blue-400'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <FolderTree className="w-3 h-3" /> Snapshot ({Object.keys(selectedTreeFiles).length})
                </button>
              </div>

              {drawerTab === 'diff' ? (
                <div>
                  {selectedChanges.map((diff) => (
                    <div
                      key={diff.path}
                      className="mb-2 rounded border border-slate-200 dark:border-[#2a303a] overflow-hidden"
                    >
                      <div className="px-2 py-1 bg-slate-100 dark:bg-white/5 font-mono text-[11px] flex justify-between">
                        <span>{diff.path}</span>
                        <span className="text-emerald-400">
                          +{diff.additions} <span className="text-rose-400">-{diff.deletions}</span>
                        </span>
                      </div>
                      <div className="p-1.5 font-mono text-[10px] space-y-0.5 max-h-28 overflow-y-auto">
                        {diff.lines.map((l, idx) => (
                          <div
                            key={idx}
                            className={
                              l.type === 'add'
                                ? 'text-emerald-400 bg-emerald-500/10 px-1'
                                : l.type === 'del'
                                  ? 'text-rose-400 bg-rose-500/10 px-1'
                                  : 'text-slate-500 px-1'
                            }
                          >
                            {l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' '} {l.content}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {Object.entries(selectedTreeFiles)
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([path, info]) => (
                      <details
                        key={path}
                        className="rounded border border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#0d1117]"
                      >
                        <summary className="px-2 py-1 font-mono text-[11px] cursor-pointer flex justify-between">
                          <span className="truncate">{path}</span>
                          <span className="text-slate-500">{info.hash.slice(0, 7)}</span>
                        </summary>
                        <pre className="p-2 font-mono text-[10px] text-slate-300 overflow-x-auto border-t border-slate-200 dark:border-[#2a303a] max-h-28">
                          {info.content || '(empty)'}
                        </pre>
                      </details>
                    ))}
                </div>
              )}
            </div>
          )}

          {compareChanges && (
            <div className="mt-4 pt-3 border-t border-slate-200 dark:border-[#2a303a] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-cyan-400">
                  Diff {compareCommitA?.slice(0, 7)} ↔ {compareCommitB?.slice(0, 7)}
                </span>
                <button
                  onClick={() => {
                    setCompareCommit('A', null);
                    setCompareCommit('B', null);
                  }}
                  className="text-[10px] text-slate-400 hover:text-slate-200"
                >
                  Clear
                </button>
              </div>
              {compareChanges.length === 0 ? (
                <p className="text-slate-400">Trees are identical.</p>
              ) : (
                compareChanges.map((d) => (
                  <div key={d.path} className="text-[11px] font-mono">
                    {d.path}: <span className="text-emerald-400">+{d.additions}</span>{' '}
                    <span className="text-rose-400">-{d.deletions}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </aside>
      )}
    </div>
  );
}

export function CommitGraphPanel() {
  return (
    <ReactFlowProvider>
      <CommitGraphInner />
    </ReactFlowProvider>
  );
}
