import { createBlob, createCommitObject, readTreeFlat, writeTreeFromFiles } from './objects';
import { isIgnoredPath, parseGitignore } from './vfs';
import type {
  FileStatusEntry,
  GitCommit,
  GitSignature,
  HeadState,
  IndexMap,
  ReflogEntry,
  RepositoryState,
  SimulationUniverse,
} from './types';

export function cloneRepoState(repo: RepositoryState): RepositoryState {
  return JSON.parse(JSON.stringify(repo)) as RepositoryState;
}

export function cloneUniverse(universe: SimulationUniverse): SimulationUniverse {
  return JSON.parse(JSON.stringify(universe)) as SimulationUniverse;
}

export function createEmptyRepo(id = 'local', name = 'project', initialized = true): RepositoryState {
  return {
    id,
    name,
    initialized,
    bare: false,
    objects: {},
    workingTree: {},
    emptyDirs: [],
    index: {},
    HEAD: { type: 'symbolic', ref: 'refs/heads/main' },
    refs: {
      heads: {},
      remotes: {},
      tags: {},
    },
    upstreams: {},
    remotes: {},
    stashes: [],
    reflog: [],
    config: {
      'user.name': 'Developer',
      'user.email': 'dev@gitplayground.dev',
      'init.defaultBranch': 'main',
    },
    notes: {},
    rerere: {},
    sparseCheckout: null,
    worktrees: [],
    submodules: [],
    mergeState: null,
    rebaseState: null,
    cherryPickState: null,
    revertState: null,
    bisectState: null,
  };
}

export function createUniverse(repo?: RepositoryState): SimulationUniverse {
  const r = repo ?? createEmptyRepo('local', 'project', true);
  return {
    activeRepoId: r.id,
    repos: { [r.id]: r },
    cwd: '/',
    clock: 1700000000,
  };
}

export function getActiveRepo(universe: SimulationUniverse): RepositoryState {
  return universe.repos[universe.activeRepoId];
}

export function getHeadBranchName(repo: RepositoryState): string | null {
  if (repo.HEAD.type === 'symbolic' && repo.HEAD.ref.startsWith('refs/heads/')) {
    return repo.HEAD.ref.slice('refs/heads/'.length);
  }
  return null;
}

export function resolveHeadCommitHash(repo: RepositoryState): string | null {
  if (repo.HEAD.type === 'detached') {
    return repo.HEAD.hash;
  }
  const branch = getHeadBranchName(repo);
  if (branch) {
    return repo.refs.heads[branch] ?? null;
  }
  return null;
}

export function makeSignature(repo: RepositoryState, timestamp: number): GitSignature {
  return {
    name: repo.config['user.name'] || 'Developer',
    email: repo.config['user.email'] || 'dev@gitplayground.dev',
    timestamp,
    timezone: '+0000',
  };
}

export function appendReflog(
  repo: RepositoryState,
  params: {
    ref: string;
    oldHash: string;
    newHash: string;
    action: string;
    message: string;
    timestamp: number;
  }
): void {
  const entry: ReflogEntry = {
    id: `${params.timestamp}-${repo.reflog.length}`,
    ...params,
  };
  repo.reflog.unshift(entry);
}

/**
 * Resolves Git revisions:
 * - HEAD, @
 * - refs/heads/..., branch, origin/branch, tag
 * - HEAD~N, branch~N, HEAD^, HEAD^2
 * - HEAD@{N}
 * - 4+ char commit SHA prefix
 */
export function resolveRevision(repo: RepositoryState, expr: string): string | null {
  if (!expr) return null;

  // Reflog syntax: HEAD@{n} or branch@{n}
  const reflogMatch = expr.match(/^(.+)@\{(\d+)\}$/);
  if (reflogMatch) {
    const target = reflogMatch[1];
    const idx = parseInt(reflogMatch[2], 10);
    const matching =
      target === 'HEAD' || target === '@'
        ? repo.reflog.filter((r) => r.ref === 'HEAD')
        : repo.reflog.filter((r) => r.ref === `refs/heads/${target}` || r.ref === target);
    return matching[idx]?.newHash ?? null;
  }

  // Parse trailing ~N and ^M modifiers
  let baseExpr = expr;
  const modifiers: Array<{ type: '~' | '^'; count: number }> = [];
  while (true) {
    const tilde = baseExpr.match(/^(.*)~(\d*)$/);
    if (tilde) {
      modifiers.unshift({ type: '~', count: tilde[2] ? parseInt(tilde[2], 10) : 1 });
      baseExpr = tilde[1];
      continue;
    }
    const caret = baseExpr.match(/^(.*)\^(\d*)$/);
    if (caret) {
      modifiers.unshift({ type: '^', count: caret[2] ? parseInt(caret[2], 10) : 1 });
      baseExpr = caret[1];
      continue;
    }
    break;
  }

  let hash: string | null = null;
  if (baseExpr === 'HEAD' || baseExpr === '@') {
    hash = resolveHeadCommitHash(repo);
  } else if (baseExpr.startsWith('refs/heads/')) {
    hash = repo.refs.heads[baseExpr.slice('refs/heads/'.length)] ?? null;
  } else if (baseExpr.startsWith('refs/tags/')) {
    hash = derefTag(repo, baseExpr.slice('refs/tags/'.length));
  } else if (baseExpr.startsWith('refs/remotes/')) {
    const rest = baseExpr.slice('refs/remotes/'.length);
    const slash = rest.indexOf('/');
    if (slash !== -1) {
      hash = repo.refs.remotes[rest.slice(0, slash)]?.[rest.slice(slash + 1)] ?? null;
    }
  } else if (repo.refs.heads[baseExpr]) {
    hash = repo.refs.heads[baseExpr];
  } else if (repo.refs.tags[baseExpr]) {
    hash = derefTag(repo, baseExpr);
  } else {
    // Check remote-tracking shorthand like origin/main
    const slash = baseExpr.indexOf('/');
    if (slash !== -1) {
      const rem = baseExpr.slice(0, slash);
      const br = baseExpr.slice(slash + 1);
      if (repo.refs.remotes[rem]?.[br]) {
        hash = repo.refs.remotes[rem][br];
      }
    }
    // Check object hash prefix
    if (!hash && baseExpr.length >= 4) {
      const matches = Object.keys(repo.objects).filter((k) => k.startsWith(baseExpr));
      if (matches.length === 1) {
        hash = matches[0];
      }
    }
  }

  if (!hash) return null;

  let resolved: string = hash;
  for (const mod of modifiers) {
    if (mod.type === '~') {
      for (let i = 0; i < mod.count; i++) {
        const obj = repo.objects[resolved];
        if (!obj || obj.type !== 'commit' || obj.parents.length === 0) return null;
        resolved = obj.parents[0];
      }
    } else {
      if (mod.count === 0) continue;
      const obj = repo.objects[resolved];
      if (!obj || obj.type !== 'commit') return null;
      const parent: string | undefined = obj.parents[mod.count - 1];
      if (!parent) return null;
      resolved = parent;
    }
  }

  return resolved;
}

export function derefTag(repo: RepositoryState, tagName: string): string | null {
  const target = repo.refs.tags[tagName];
  if (!target) return null;
  const obj = repo.objects[target];
  if (obj && obj.type === 'tag') {
    return obj.object;
  }
  return target;
}

export function getCommitAncestors(repo: RepositoryState, startHash: string): Set<string> {
  const visited = new Set<string>();
  const queue = [startHash];
  while (queue.length > 0) {
    const h = queue.shift()!;
    if (visited.has(h)) continue;
    visited.add(h);
    const obj = repo.objects[h];
    if (obj && obj.type === 'commit') {
      for (const p of obj.parents) {
        if (!visited.has(p)) queue.push(p);
      }
    }
  }
  return visited;
}

export function isAncestor(repo: RepositoryState, ancestorHash: string, descendantHash: string): boolean {
  return getCommitAncestors(repo, descendantHash).has(ancestorHash);
}

/**
 * Finds lowest common ancestor (merge-base) between two commits using BFS distance.
 */
export function findMergeBase(repo: RepositoryState, hashA: string, hashB: string): string | null {
  const ancA = new Map<string, number>();
  const qA: Array<{ hash: string; dist: number }> = [{ hash: hashA, dist: 0 }];
  while (qA.length > 0) {
    const { hash, dist } = qA.shift()!;
    if (ancA.has(hash)) continue;
    ancA.set(hash, dist);
    const obj = repo.objects[hash];
    if (obj && obj.type === 'commit') {
      for (const p of obj.parents) {
        qA.push({ hash: p, dist: dist + 1 });
      }
    }
  }

  let best: { hash: string; score: number } | null = null;
  const visitedB = new Set<string>();
  const qB: Array<{ hash: string; dist: number }> = [{ hash: hashB, dist: 0 }];
  while (qB.length > 0) {
    const { hash, dist } = qB.shift()!;
    if (visitedB.has(hash)) continue;
    visitedB.add(hash);
    if (ancA.has(hash)) {
      const score = ancA.get(hash)! + dist;
      if (!best || score < best.score) {
        best = { hash, score };
      }
    }
    const obj = repo.objects[hash];
    if (obj && obj.type === 'commit') {
      for (const p of obj.parents) {
        qB.push({ hash: p, dist: dist + 1 });
      }
    }
  }

  return best?.hash ?? null;
}

export function listCommitsReachable(repo: RepositoryState, startHashes: string[]): GitCommit[] {
  const seen = new Set<string>();
  const commits: GitCommit[] = [];
  const queue = [...startHashes];
  while (queue.length > 0) {
    const h = queue.shift()!;
    if (seen.has(h)) continue;
    seen.add(h);
    const obj = repo.objects[h];
    if (obj && obj.type === 'commit') {
      commits.push(obj);
      for (const p of obj.parents) {
        if (!seen.has(p)) queue.push(p);
      }
    }
  }
  return commits.sort((a, b) => b.timestamp - a.timestamp);
}

export function getAllCommits(repo: RepositoryState): GitCommit[] {
  return Object.values(repo.objects)
    .filter((o): o is GitCommit => o.type === 'commit')
    .sort((a, b) => b.timestamp - a.timestamp);
}

export function computeStatus(repo: RepositoryState): FileStatusEntry[] {
  const headHash = resolveHeadCommitHash(repo);
  const headFiles = headHash ? readTreeFlat(repo, headHash) : {};
  const ignorePatterns = parseGitignore(repo.workingTree);

  const allPaths = new Set<string>([
    ...Object.keys(headFiles),
    ...Object.keys(repo.index),
    ...Object.keys(repo.workingTree),
  ]);

  const entries: FileStatusEntry[] = [];

  for (const path of Array.from(allPaths).sort()) {
    const headEntry = headFiles[path];
    const indexEntries = repo.index[path] ?? [];
    const wtContent = repo.workingTree[path];
    const hasConflict = indexEntries.some((e) => e.stage !== 0);
    const stage0 = indexEntries.find((e) => e.stage === 0);

    let staged: FileStatusEntry['staged'] = null;
    let unstaged: FileStatusEntry['unstaged'] = null;
    const ignored = isIgnoredPath(path, ignorePatterns) && !headEntry && indexEntries.length === 0;

    if (hasConflict) {
      staged = 'U';
      unstaged = 'U';
    } else {
      if (!headEntry && stage0) staged = 'A';
      else if (headEntry && !stage0) staged = 'D';
      else if (headEntry && stage0 && headEntry.hash !== stage0.hash) staged = 'M';

      if (stage0 && wtContent === undefined) {
        unstaged = 'D';
      } else if (stage0 && wtContent !== undefined) {
        const wtHash = createBlob(wtContent).hash;
        if (wtHash !== stage0.hash) unstaged = 'M';
      } else if (!stage0 && wtContent !== undefined && !ignored) {
        unstaged = '?';
      }
    }

    if (staged || unstaged) {
      entries.push({ path, staged, unstaged, ignored });
    }
  }

  return entries;
}

export function getBranchAheadBehind(
  repo: RepositoryState,
  branchName: string
): { ahead: number; behind: number; upstream: string } | null {
  const up = repo.upstreams[branchName];
  if (!up) return null;
  const localHash = repo.refs.heads[branchName];
  const remoteHash = repo.refs.remotes[up.remote]?.[up.branch];
  if (!localHash || !remoteHash) return null;
  const localAnc = getCommitAncestors(repo, localHash);
  const remoteAnc = getCommitAncestors(repo, remoteHash);
  let ahead = 0;
  let behind = 0;
  for (const h of localAnc) if (!remoteAnc.has(h)) ahead++;
  for (const h of remoteAnc) if (!localAnc.has(h)) behind++;
  return { ahead, behind, upstream: `${up.remote}/${up.branch}` };
}

export function createCommitFromIndex(
  repo: RepositoryState,
  message: string,
  timestamp: number,
  extraParents: string[] = []
): { commit: GitCommit | null; error?: string } {
  const files: Record<string, { hash: string; mode: '100644' | '100755' }> = {};
  for (const [path, entries] of Object.entries(repo.index)) {
    if (entries.some((e) => e.stage !== 0)) {
      return { commit: null, error: 'Cannot commit while unresolved conflicts exist in index.' };
    }
    if (entries[0]) {
      files[path] = { hash: entries[0].hash, mode: entries[0].mode };
    }
  }
  const treeHash = writeTreeFromFiles(repo.objects, files);
  const headHash = resolveHeadCommitHash(repo);
  const parents = headHash ? [headHash, ...extraParents] : [...extraParents];
  const sig = makeSignature(repo, timestamp);
  const commit = createCommitObject({
    tree: treeHash,
    parents,
    author: sig,
    committer: sig,
    message,
  });
  repo.objects[commit.hash] = commit;

  const branch = getHeadBranchName(repo);
  const oldHash = headHash ?? '0000000000000000000000000000000000000000';
  if (branch) {
    repo.refs.heads[branch] = commit.hash;
    appendReflog(repo, {
      ref: `refs/heads/${branch}`,
      oldHash,
      newHash: commit.hash,
      action: headHash ? 'commit' : 'commit (initial)',
      message: commit.message.split('\n')[0],
      timestamp,
    });
  } else {
    repo.HEAD = { type: 'detached', hash: commit.hash };
  }
  appendReflog(repo, {
    ref: 'HEAD',
    oldHash,
    newHash: commit.hash,
    action: headHash ? 'commit' : 'commit (initial)',
    message: commit.message.split('\n')[0],
    timestamp,
  });

  return { commit };
}

export function stageFilesToIndex(
  repo: RepositoryState,
  paths: string[],
  index: IndexMap = repo.index
): string[] {
  const staged: string[] = [];
  for (const path of paths) {
    const content = repo.workingTree[path];
    if (content === undefined) {
      if (index[path]) {
        delete index[path];
        staged.push(path);
      }
    } else {
      const blob = createBlob(content);
      repo.objects[blob.hash] = blob;
      index[path] = [{ path, hash: blob.hash, mode: '100644', stage: 0 }];
      staged.push(path);
    }
  }
  return staged;
}

export function updateHead(
  repo: RepositoryState,
  newHead: HeadState,
  action: string,
  message: string,
  timestamp: number
): void {
  const oldHash = resolveHeadCommitHash(repo) ?? '0000000000000000000000000000000000000000';
  repo.HEAD = newHead;
  const newHash = resolveHeadCommitHash(repo) ?? oldHash;
  appendReflog(repo, {
    ref: 'HEAD',
    oldHash,
    newHash,
    action,
    message,
    timestamp,
  });
}

/**
 * Checks if switching/resetting from oldTree to targetHash would overwrite uncommitted changes.
 */
export function findDirtyOverwrites(
  repo: RepositoryState,
  targetHash: string
): string[] {
  const headHash = resolveHeadCommitHash(repo);
  const headFiles = headHash ? readTreeFlat(repo, headHash) : {};
  const targetFiles = readTreeFlat(repo, targetHash);
  const status = computeStatus(repo);
  const dirtyPaths = new Set(status.map((s) => s.path));
  const conflicts: string[] = [];

  for (const path of dirtyPaths) {
    const hHash = headFiles[path]?.hash;
    const tHash = targetFiles[path]?.hash;
    if (hHash !== tHash) {
      conflicts.push(path);
    }
  }
  return conflicts;
}

export function seedInitialCommit(
  repo: RepositoryState,
  files: Record<string, string>,
  message: string,
  timestamp: number,
  authorOverride?: Partial<GitSignature>
): GitCommit {
  for (const [p, content] of Object.entries(files)) {
    repo.workingTree[p] = content;
    const blob = createBlob(content);
    repo.objects[blob.hash] = blob;
    repo.index[p] = [{ path: p, hash: blob.hash, mode: '100644', stage: 0 }];
  }
  const treeHash = writeTreeFromFiles(
    repo.objects,
    Object.fromEntries(
      Object.entries(repo.index).map(([p, e]) => [p, { hash: e[0].hash, mode: e[0].mode }])
    )
  );
  const headHash = resolveHeadCommitHash(repo);
  const sig: GitSignature = {
    ...makeSignature(repo, timestamp),
    ...authorOverride,
    timestamp,
  };
  const commit = createCommitObject({
    tree: treeHash,
    parents: headHash ? [headHash] : [],
    author: sig,
    committer: sig,
    message,
  });
  repo.objects[commit.hash] = commit;
  const branch = getHeadBranchName(repo) ?? 'main';
  const oldHash = headHash ?? '0000000000000000000000000000000000000000';
  repo.refs.heads[branch] = commit.hash;
  appendReflog(repo, {
    ref: `refs/heads/${branch}`,
    oldHash,
    newHash: commit.hash,
    action: headHash ? 'commit' : 'commit (initial)',
    message,
    timestamp,
  });
  appendReflog(repo, {
    ref: 'HEAD',
    oldHash,
    newHash: commit.hash,
    action: headHash ? 'commit' : 'commit (initial)',
    message,
    timestamp,
  });
  return commit;
}
