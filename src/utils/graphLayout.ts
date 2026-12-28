import { getAllCommits, getHeadBranchName, resolveHeadCommitHash } from '../engine';
import type { GitCommit, GitObject, RepositoryState } from '../engine';

export interface GraphCommitNodeData {
  commit: GitCommit;
  lane: number;
  color: string;
  pattern: 'solid' | 'dashed' | 'dotted';
  isHead: boolean;
  headBranch: string | null;
  branches: string[];
  remoteBranches: string[];
  tags: string[];
  isSelected: boolean;
  isCompareA: boolean;
  isCompareB: boolean;
  isAncestorHighlight: boolean;
  isReachable: boolean;
  [key: string]: unknown;
}

export const BRANCH_PALETTE = [
  '#3b82f6', // Blue (main)
  '#a855f7', // Purple (feature/login)
  '#22c55e', // Green (feature/ui)
  '#06b6d4', // Cyan
  '#f59e0b', // Amber
  '#ec4899', // Pink
];

export function getBranchColor(branchName: string, index: number): string {
  if (branchName === 'main' || branchName === 'master') return BRANCH_PALETTE[0];
  if (branchName.includes('login') || branchName.includes('auth')) return BRANCH_PALETTE[1];
  if (branchName.includes('ui') || branchName.includes('fix')) return BRANCH_PALETTE[2];
  return BRANCH_PALETTE[index % BRANCH_PALETTE.length];
}

export interface ComputedGraphLayout {
  nodes: Array<{
    id: string;
    x: number;
    y: number;
    data: GraphCommitNodeData;
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    color: string;
    isMergeEdge: boolean;
    animated: boolean;
  }>;
}

/**
 * Deterministic horizontal commit DAG layout:
 * - Oldest commit on left, newest on right
 * - `main` stays on lane 0 (center line), feature branches allocate clean parallel lanes
 */
export function computeCommitGraphLayout(
  repo: RepositoryState,
  options: {
    selectedCommitHash?: string | null;
    compareA?: string | null;
    compareB?: string | null;
    highlightedAncestors?: Set<string>;
  } = {}
): ComputedGraphLayout {
  const allCommits = getAllCommits(repo);
  if (allCommits.length === 0) return { nodes: [], edges: [] };

  // Timestamp order is only a tie-breaker. Seeded dates may exceed the simulator clock.
  const ordered = [...allCommits].sort((a, b) => a.timestamp - b.timestamp);
  const headHash = resolveHeadCommitHash(repo);
  const headBranch = getHeadBranchName(repo);

  // Reachable set from any ref or HEAD
  const reachable = new Set<string>();
  const refStarts = [
    ...Object.values(repo.refs.heads),
    ...Object.values(repo.refs.remotes).flatMap((r) => Object.values(r)),
    ...Object.values(repo.refs.tags).map((t) => {
      const o = repo.objects[t];
      return o?.type === 'tag' ? o.object : t;
    }),
  ];
  if (headHash) refStarts.push(headHash);
  const q = [...refStarts];
  while (q.length > 0) {
    const h = q.shift()!;
    if (reachable.has(h)) continue;
    reachable.add(h);
    const o = repo.objects[h];
    if (o?.type === 'commit') q.push(...o.parents);
  }

  // Assign lane per commit starting from branch heads walking first-parent
  const commitLane = new Map<string, number>();
  const commitColor = new Map<string, string>();
  const branchEntries = Object.entries(repo.refs.heads).sort(([a], [b]) => {
    if (a === 'main' || a === 'master') return -1;
    if (b === 'main' || b === 'master') return 1;
    return a.localeCompare(b);
  });

  // Lane allocation: 0 for main, alternating +1 (above), -1 (below), +2, -2...
  const laneAt = (i: number) => (i % 2 ? -1 : 1) * Math.ceil(i / 2);
  let nextLaneIdx = 1;

  const assignChain = (startHash: string, lane: number, color: string) => {
    let cur: string | undefined = startHash;
    while (cur && !commitLane.has(cur)) {
      commitLane.set(cur, lane);
      commitColor.set(cur, color);
      const obj: GitObject | undefined = repo.objects[cur];
      const nextParent: string | undefined = obj?.type === 'commit' ? obj.parents[0] : undefined;
      cur = nextParent;
    }
  };

  branchEntries.forEach(([bName, bHash], idx) => {
    if (commitLane.has(bHash)) return;
    const isMain = bName === 'main' || bName === 'master';
    const lane = isMain ? 0 : laneAt(nextLaneIdx++);
    assignChain(bHash, lane, getBranchColor(bName, idx));
  });

  if (headHash && !commitLane.has(headHash)) {
    assignChain(headHash, laneAt(nextLaneIdx++), BRANCH_PALETTE[3]);
  }

  // Any remaining unreachable/reflog commits
  for (const c of ordered) {
    if (!commitLane.has(c.hash)) {
      commitLane.set(c.hash, laneAt(nextLaneIdx++));
      commitColor.set(c.hash, '#64748b');
    }
  }

  const branchMap = new Map<string, string[]>();
  for (const [b, h] of Object.entries(repo.refs.heads)) {
    const list = branchMap.get(h) ?? [];
    list.push(b);
    branchMap.set(h, list);
  }

  const remoteBranchMap = new Map<string, string[]>();
  for (const [rem, bs] of Object.entries(repo.refs.remotes)) {
    for (const [b, h] of Object.entries(bs)) {
      const list = remoteBranchMap.get(h) ?? [];
      list.push(`${rem}/${b}`);
      remoteBranchMap.set(h, list);
    }
  }

  const tagMap = new Map<string, string[]>();
  for (const [tag, target] of Object.entries(repo.refs.tags)) {
    const obj = repo.objects[target];
    const h = obj?.type === 'tag' ? obj.object : target;
    const list = tagMap.get(h) ?? [];
    list.push(tag);
    tagMap.set(h, list);
  }

  const X_STEP = 135;
  const Y_STEP = 124;
  const BASE_Y = 180;

  const columns = new Map<string, number>();
  const lastColumn = new Map<number, number>();
  function place(commit: GitCommit): number {
    const known = columns.get(commit.hash);
    if (known !== undefined) return known;
    columns.set(commit.hash, 0);
    const parents = commit.parents.map(hash => {
      const parent = repo.objects[hash];
      return parent?.type === 'commit' ? place(parent) : -1;
    });
    const lane = commitLane.get(commit.hash) ?? 0;
    const column = 1 + Math.max(lastColumn.get(lane) ?? -1, ...parents);
    columns.set(commit.hash, column);
    lastColumn.set(lane, column);
    return column;
  }

  const nodes = ordered.map(commit => {
    const colIndex = place(commit);
    const lane = commitLane.get(commit.hash) ?? 0;
    const color = commitColor.get(commit.hash) ?? BRANCH_PALETTE[0];
    const branches = branchMap.get(commit.hash) ?? [];
    if (headHash === commit.hash && headBranch && !branches.includes(headBranch)) {
      branches.unshift(headBranch);
    }
    return {
      id: commit.hash,
      x: 60 + colIndex * X_STEP,
      y: BASE_Y + lane * Y_STEP,
      data: {
        commit,
        lane,
        color,
        pattern: (lane === 0 ? 'solid' : lane < 0 ? 'dashed' : 'dotted') as 'solid' | 'dashed' | 'dotted',
        headBranch,
        isHead: headHash === commit.hash,
        branches,
        remoteBranches: remoteBranchMap.get(commit.hash) ?? [],
        tags: tagMap.get(commit.hash) ?? [],
        isSelected: options.selectedCommitHash === commit.hash,
        isCompareA: options.compareA === commit.hash,
        isCompareB: options.compareB === commit.hash,
        isAncestorHighlight: options.highlightedAncestors?.has(commit.hash) ?? false,
        isReachable: reachable.has(commit.hash),
      },
    };
  });

  const edges: ComputedGraphLayout['edges'] = [];
  for (const c of ordered) {
    c.parents.forEach((pHash, pIdx) => {
      if (!repo.objects[pHash]) return;
      const edgeColor = pIdx === 0 ? (commitColor.get(c.hash) ?? '#3b82f6') : (commitColor.get(pHash) ?? '#a855f7');
      edges.push({
        id: `${pHash}->${c.hash}`,
        source: pHash,
        target: c.hash,
        color: edgeColor,
        isMergeEdge: pIdx > 0,
        animated: headHash === c.hash,
      });
    });
  }

  return { nodes, edges };
}
