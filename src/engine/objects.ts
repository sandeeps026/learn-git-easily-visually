import { computeGitObjectHash } from './hash';
import type {
  GitBlob,
  GitCommit,
  GitObject,
  GitObjectType,
  GitSignature,
  GitTagObject,
  GitTree,
  GitTreeEntry,
  IndexEntry,
  IndexMap,
  RepositoryState,
} from './types';

export function createBlob(content: string): GitBlob {
  const hash = computeGitObjectHash('blob', content);
  return { type: 'blob', hash, content };
}

export function serializeTreeBody(entries: Record<string, GitTreeEntry>): string {
  const sorted = Object.values(entries).sort((a, b) => {
    const nameA = a.type === 'tree' ? `${a.name}/` : a.name;
    const nameB = b.type === 'tree' ? `${b.name}/` : b.name;
    return nameA < nameB ? -1 : nameA > nameB ? 1 : 0;
  });
  return sorted.map((e) => `${e.mode} ${e.type} ${e.hash}\t${e.name}`).join('\n');
}

export function createTree(entries: Record<string, GitTreeEntry>): GitTree {
  const body = serializeTreeBody(entries);
  const hash = computeGitObjectHash('tree', body);
  return { type: 'tree', hash, entries };
}

export function serializeCommitBody(params: {
  tree: string;
  parents: string[];
  author: GitSignature;
  committer: GitSignature;
  message: string;
}): string {
  const lines: string[] = [`tree ${params.tree}`];
  for (const p of params.parents) {
    lines.push(`parent ${p}`);
  }
  lines.push(
    `author ${params.author.name} <${params.author.email}> ${params.author.timestamp} ${params.author.timezone}`,
    `committer ${params.committer.name} <${params.committer.email}> ${params.committer.timestamp} ${params.committer.timezone}`,
    '',
    params.message
  );
  return lines.join('\n');
}

export function createCommitObject(params: {
  tree: string;
  parents: string[];
  author: GitSignature;
  committer: GitSignature;
  message: string;
}): GitCommit {
  const body = serializeCommitBody(params);
  const hash = computeGitObjectHash('commit', body);
  return {
    type: 'commit',
    hash,
    tree: params.tree,
    parents: [...params.parents],
    author: params.author,
    committer: params.committer,
    message: params.message,
    timestamp: params.committer.timestamp,
  };
}

export function createTagObject(params: {
  object: string;
  objectType: GitObjectType;
  tag: string;
  tagger: GitSignature;
  message: string;
}): GitTagObject {
  const body = [
    `object ${params.object}`,
    `type ${params.objectType}`,
    `tag ${params.tag}`,
    `tagger ${params.tagger.name} <${params.tagger.email}> ${params.tagger.timestamp} ${params.tagger.timezone}`,
    '',
    params.message,
  ].join('\n');
  const hash = computeGitObjectHash('tag', body);
  return {
    type: 'tag',
    hash,
    ...params,
  };
}

/**
 * Builds nested GitTree objects from a flat stage-0 index or path->hash map
 * and inserts them into `objects` (mutating the clone passed in).
 */
export function writeTreeFromFiles(
  objects: Record<string, GitObject>,
  files: Record<string, { hash: string; mode: '100644' | '100755' }>
): string {
  interface DirNode {
    files: Record<string, { hash: string; mode: '100644' | '100755' }>;
    dirs: Record<string, DirNode>;
  }

  const root: DirNode = { files: {}, dirs: {} };

  for (const [path, info] of Object.entries(files)) {
    const parts = path.split('/').filter(Boolean);
    let cur = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      if (!cur.dirs[seg]) {
        cur.dirs[seg] = { files: {}, dirs: {} };
      }
      cur = cur.dirs[seg];
    }
    const fileName = parts[parts.length - 1];
    if (fileName) {
      cur.files[fileName] = info;
    }
  }

  function buildNode(node: DirNode): string {
    const entries: Record<string, GitTreeEntry> = {};
    for (const [name, info] of Object.entries(node.files)) {
      entries[name] = { mode: info.mode, type: 'blob', name, hash: info.hash };
    }
    for (const [dirName, child] of Object.entries(node.dirs)) {
      const childHash = buildNode(child);
      entries[dirName] = { mode: '040000', type: 'tree', name: dirName, hash: childHash };
    }
    const tree = createTree(entries);
    objects[tree.hash] = tree;
    return tree.hash;
  }

  return buildNode(root);
}

export function writeTreeFromIndex(
  objects: Record<string, GitObject>,
  index: IndexMap
): { treeHash: string; hasConflicts: boolean } {
  const files: Record<string, { hash: string; mode: '100644' | '100755' }> = {};
  for (const [path, entries] of Object.entries(index)) {
    if (entries.some((e) => e.stage !== 0)) {
      return { treeHash: '', hasConflicts: true };
    }
    const entry = entries[0];
    if (entry) {
      files[path] = { hash: entry.hash, mode: entry.mode };
    }
  }
  return { treeHash: writeTreeFromFiles(objects, files), hasConflicts: false };
}

/**
 * Flattens a commit or tree hash into a path -> { hash, mode, content } map.
 */
export function readTreeFlat(
  repo: RepositoryState,
  treeOrCommitHash: string
): Record<string, { hash: string; mode: '100644' | '100755'; content: string }> {
  const obj = repo.objects[treeOrCommitHash];
  if (!obj) return {};
  const treeHash = obj.type === 'commit' ? obj.tree : obj.type === 'tree' ? obj.hash : null;
  if (!treeHash) return {};

  const out: Record<string, { hash: string; mode: '100644' | '100755'; content: string }> = {};

  function walk(tHash: string, prefix: string): void {
    const tObj = repo.objects[tHash];
    if (!tObj || tObj.type !== 'tree') return;
    for (const entry of Object.values(tObj.entries)) {
      const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.type === 'tree') {
        walk(entry.hash, fullPath);
      } else {
        const blob = repo.objects[entry.hash];
        const content = blob && blob.type === 'blob' ? blob.content : '';
        out[fullPath] = {
          hash: entry.hash,
          mode: entry.mode === '100755' ? '100755' : '100644',
          content,
        };
      }
    }
  }

  walk(treeHash, '');
  return out;
}

export function treeToIndexMap(
  repo: RepositoryState,
  treeOrCommitHash: string
): IndexMap {
  const flat = readTreeFlat(repo, treeOrCommitHash);
  const index: IndexMap = {};
  for (const [path, info] of Object.entries(flat)) {
    const entry: IndexEntry = {
      path,
      hash: info.hash,
      mode: info.mode,
      stage: 0,
    };
    index[path] = [entry];
  }
  return index;
}

export function treeToWorkingTree(
  repo: RepositoryState,
  treeOrCommitHash: string
): Record<string, string> {
  const flat = readTreeFlat(repo, treeOrCommitHash);
  const wt: Record<string, string> = {};
  for (const [path, info] of Object.entries(flat)) {
    wt[path] = info.content;
  }
  return wt;
}
