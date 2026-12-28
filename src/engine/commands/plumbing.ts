import { notAGitRepoError } from '../errors';
import { createBlob, createCommitObject, serializeCommitBody, serializeTreeBody, writeTreeFromIndex } from '../objects';
import { commandRegistry } from '../registry';
import {
  cloneUniverse,
  findMergeBase,
  getActiveRepo,
  getCommitAncestors,
  getHeadBranchName,
  listCommitsReachable,
  makeSignature,
  resolveHeadCommitHash,
  resolveRevision,
} from '../repo';
import { normalizePath } from '../vfs';
import { errResult, okResult } from './setup';

export function registerPlumbingCommands(): void {
  commandRegistry.register({
    name: 'cat-file',
    category: 'plumbing',
    support: 'full',
    summary: 'Inspect type, size, or content of repository objects',
    syntax: 'git cat-file (-t|-s|-p) <object>',
    docsUrl: 'https://git-scm.com/docs/git-cat-file',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const target = cmd.args[0];
      if (!target) return errResult(universe, ['usage: git cat-file (-t|-s|-p) <object>']);
      const hash = resolveRevision(repo, target);
      if (!hash || !repo.objects[hash]) {
        return errResult(universe, [`fatal: Not a valid object name ${target}`], 128);
      }
      const obj = repo.objects[hash];
      if (cmd.flags.t) return okResult(universe, [obj.type]);

      let body = '';
      if (obj.type === 'blob') body = obj.content;
      else if (obj.type === 'tree') body = serializeTreeBody(obj.entries);
      else if (obj.type === 'commit') body = serializeCommitBody(obj);
      else body = `${obj.object}\n${obj.tag}\n${obj.message}`;

      if (cmd.flags.s) {
        return okResult(universe, [String(new TextEncoder().encode(body).length)]);
      }
      return okResult(universe, body.split('\n'));
    },
  });

  commandRegistry.register({
    name: 'hash-object',
    category: 'plumbing',
    support: 'full',
    summary: 'Compute object ID and optionally create a blob in the object database',
    syntax: 'git hash-object [-w] <file>',
    docsUrl: 'https://git-scm.com/docs/git-hash-object',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const file = cmd.args[0];
      if (!file) return errResult(universe, ['usage: git hash-object [-w] <file>']);
      const path = normalizePath(file, universe.cwd);
      const content = repo.workingTree[path];
      if (content === undefined) {
        return errResult(universe, [`fatal: Cannot open '${file}': No such file`], 128);
      }
      const blob = createBlob(content);
      if (cmd.flags.w) {
        const next = cloneUniverse(universe);
        getActiveRepo(next).objects[blob.hash] = blob;
        return okResult(next, [blob.hash]);
      }
      return okResult(universe, [blob.hash]);
    },
  });

  commandRegistry.register({
    name: 'ls-files',
    category: 'plumbing',
    support: 'full',
    summary: 'Show information about files in the index (staging area)',
    syntax: 'git ls-files [-s|-u]',
    docsUrl: 'https://git-scm.com/docs/git-ls-files',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const lines: string[] = [];
      for (const p of Object.keys(repo.index).sort()) {
        for (const e of repo.index[p]) {
          if (cmd.flags.u && e.stage === 0) continue;
          if (cmd.flags.s || cmd.flags.stage || cmd.flags.u) {
            lines.push(`${e.mode} ${e.hash} ${e.stage}\t${e.path}`);
          } else {
            lines.push(e.path);
          }
        }
      }
      return okResult(universe, lines);
    },
  });

  commandRegistry.register({
    name: 'ls-tree',
    category: 'plumbing',
    support: 'full',
    summary: 'List the contents of a tree object',
    syntax: 'git ls-tree [-r] <tree-ish>',
    docsUrl: 'https://git-scm.com/docs/git-ls-tree',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const target = cmd.args[0] || 'HEAD';
      const hash = resolveRevision(repo, target);
      if (!hash || !repo.objects[hash]) {
        return errResult(universe, [`fatal: Not a valid object name ${target}`], 128);
      }
      const obj = repo.objects[hash];
      const rootTree = obj.type === 'commit' ? obj.tree : obj.type === 'tree' ? obj.hash : null;
      if (!rootTree) return errResult(universe, ['fatal: not a tree object'], 128);

      const lines: string[] = [];
      const recursive = Boolean(cmd.flags.r);
      function walk(tHash: string, prefix: string): void {
        const t = repo.objects[tHash];
        if (!t || t.type !== 'tree') return;
        for (const entry of Object.values(t.entries).sort((a, b) => a.name.localeCompare(b.name))) {
          const full = prefix ? `${prefix}/${entry.name}` : entry.name;
          if (entry.type === 'tree' && recursive) {
            walk(entry.hash, full);
          } else {
            lines.push(`${entry.mode} ${entry.type} ${entry.hash}\t${full}`);
          }
        }
      }
      walk(rootTree, '');
      return okResult(universe, lines);
    },
  });

  commandRegistry.register({
    name: 'rev-parse',
    category: 'plumbing',
    support: 'full',
    summary: 'Resolve Git revisions or print repository flags',
    syntax: 'git rev-parse [--abbrev-ref] [--short] <rev>...',
    docsUrl: 'https://git-scm.com/docs/git-rev-parse',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      if (cmd.flags['is-inside-work-tree']) return okResult(universe, ['true']);
      const target = cmd.args[0] || 'HEAD';
      if (cmd.flags['abbrev-ref'] && target === 'HEAD') {
        return okResult(universe, [getHeadBranchName(repo) || 'HEAD']);
      }
      const hash = resolveRevision(repo, target);
      if (!hash) return errResult(universe, [`fatal: ambiguous argument '${target}': unknown revision`], 128);
      return okResult(universe, [cmd.flags.short ? hash.slice(0, 7) : hash]);
    },
  });

  commandRegistry.register({
    name: 'rev-list',
    category: 'plumbing',
    support: 'full',
    summary: 'List commit objects in reverse chronological order',
    syntax: 'git rev-list [--count] <commit> | <A>..<B>',
    docsUrl: 'https://git-scm.com/docs/git-rev-list',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const arg = cmd.args[0] || 'HEAD';
      let commits;
      if (arg.includes('..')) {
        const [a, b] = arg.split('..');
        const hA = resolveRevision(repo, a || 'HEAD');
        const hB = resolveRevision(repo, b || 'HEAD');
        if (!hA || !hB) return errResult(universe, [`fatal: bad revision '${arg}'`], 128);
        const ancA = getCommitAncestors(repo, hA);
        commits = listCommitsReachable(repo, [hB]).filter((c) => !ancA.has(c.hash));
      } else {
        const h = resolveRevision(repo, arg);
        if (!h) return errResult(universe, [`fatal: bad revision '${arg}'`], 128);
        commits = listCommitsReachable(repo, [h]);
      }
      if (cmd.flags.count) return okResult(universe, [String(commits.length)]);
      return okResult(universe, commits.map((c) => c.hash));
    },
  });

  commandRegistry.register({
    name: 'symbolic-ref',
    category: 'plumbing',
    support: 'full',
    summary: 'Read, modify and delete symbolic refs such as HEAD',
    syntax: 'git symbolic-ref <name> [<ref>]',
    docsUrl: 'https://git-scm.com/docs/git-symbolic-ref',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const name = cmd.args[0] || 'HEAD';
      if (name !== 'HEAD') return errResult(universe, [`fatal: Ref ${name} is not a symbolic ref`], 128);
      if (!cmd.args[1]) {
        if (repo.HEAD.type !== 'symbolic') return errResult(universe, ['fatal: ref HEAD is not a symbolic ref'], 128);
        return okResult(universe, [repo.HEAD.ref]);
      }
      const next = cloneUniverse(universe);
      getActiveRepo(next).HEAD = { type: 'symbolic', ref: cmd.args[1] };
      return okResult(next, []);
    },
  });

  commandRegistry.register({
    name: 'update-ref',
    category: 'plumbing',
    support: 'full',
    summary: 'Update the object name stored in a ref safely',
    syntax: 'git update-ref <ref> <newvalue>',
    docsUrl: 'https://git-scm.com/docs/git-update-ref',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const ref = cmd.args[0];
      const val = cmd.args[1];
      if (!ref || !val) return errResult(universe, ['usage: git update-ref <ref> <newvalue>']);
      const hash = resolveRevision(repo, val);
      if (!hash) return errResult(universe, [`fatal: ${val}: not a valid SHA1`], 128);
      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      if (ref.startsWith('refs/heads/')) nextRepo.refs.heads[ref.slice('refs/heads/'.length)] = hash;
      else if (ref === 'HEAD') nextRepo.HEAD = { type: 'detached', hash };
      return okResult(next, []);
    },
  });

  commandRegistry.register({
    name: 'write-tree',
    category: 'plumbing',
    support: 'full',
    summary: 'Create a tree object from the current index',
    syntax: 'git write-tree',
    docsUrl: 'https://git-scm.com/docs/git-write-tree',
    handler: (universe) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      const { treeHash, hasConflicts } = writeTreeFromIndex(nextRepo.objects, nextRepo.index);
      if (hasConflicts) return errResult(universe, ['error: index has unmerged entries'], 128);
      return okResult(next, [treeHash]);
    },
  });

  commandRegistry.register({
    name: 'read-tree',
    category: 'plumbing',
    support: 'full',
    summary: 'Reads tree information into the index',
    syntax: 'git read-tree <tree-ish>',
    docsUrl: 'https://git-scm.com/docs/git-read-tree',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const target = cmd.args[0];
      if (!target) return errResult(universe, ['usage: git read-tree <tree-ish>']);
      const hash = resolveRevision(repo, target);
      if (!hash) return errResult(universe, [`fatal: Not a valid object name ${target}`], 128);
      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      // Import lazily via dynamic ref — use treeToIndexMap directly from objects
      return importReadTree(next, nextRepo, hash);
    },
  });

  commandRegistry.register({
    name: 'commit-tree',
    category: 'plumbing',
    support: 'full',
    summary: 'Create a new commit object from a tree object',
    syntax: 'git commit-tree <tree> [-p <parent>] -m <message>',
    docsUrl: 'https://git-scm.com/docs/git-commit-tree',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const treeExpr = cmd.args[0];
      const msg = typeof cmd.flags.m === 'string' ? cmd.flags.m : 'Manual commit-tree';
      const treeHash = treeExpr ? resolveRevision(repo, treeExpr) : null;
      if (!treeHash || repo.objects[treeHash]?.type !== 'tree') {
        return errResult(universe, [`fatal: not a valid tree object ${treeExpr}`], 128);
      }
      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      next.clock += 1;
      const parents: string[] = [];
      if (typeof cmd.flags.p === 'string') {
        const p = resolveRevision(nextRepo, cmd.flags.p);
        if (p) parents.push(p);
      }
      const sig = makeSignature(nextRepo, next.clock);
      const commit = createCommitObject({ tree: treeHash, parents, author: sig, committer: sig, message: msg });
      nextRepo.objects[commit.hash] = commit;
      return okResult(next, [commit.hash]);
    },
  });

  commandRegistry.register({
    name: 'merge-base',
    category: 'plumbing',
    support: 'full',
    summary: 'Find best common ancestor between two commits',
    syntax: 'git merge-base <commit1> <commit2>',
    docsUrl: 'https://git-scm.com/docs/git-merge-base',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      if (cmd.args.length < 2) return errResult(universe, ['usage: git merge-base <commit1> <commit2>']);
      const a = resolveRevision(repo, cmd.args[0]);
      const b = resolveRevision(repo, cmd.args[1]);
      if (!a || !b) return errResult(universe, ['fatal: Not a valid commit name'], 128);
      const base = findMergeBase(repo, a, b);
      return base ? okResult(universe, [base]) : errResult(universe, [], 1);
    },
  });

  commandRegistry.register({
    name: 'fsck',
    category: 'plumbing',
    support: 'full',
    summary: 'Verify connectivity and validity of objects in the database',
    syntax: 'git fsck',
    docsUrl: 'https://git-scm.com/docs/git-fsck',
    handler: (universe) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const reachable = new Set<string>();
      const starts = [
        ...Object.values(repo.refs.heads),
        ...Object.values(repo.refs.remotes).flatMap((r) => Object.values(r)),
        ...Object.values(repo.refs.tags),
      ];
      const head = resolveHeadCommitHash(repo);
      if (head) starts.push(head);
      const queue = [...starts];
      while (queue.length > 0) {
        const h = queue.shift()!;
        if (reachable.has(h)) continue;
        reachable.add(h);
        const obj = repo.objects[h];
        if (!obj) continue;
        if (obj.type === 'commit') queue.push(obj.tree, ...obj.parents);
        else if (obj.type === 'tree') queue.push(...Object.values(obj.entries).map((e) => e.hash));
        else if (obj.type === 'tag') queue.push(obj.object);
      }
      const dangling = Object.values(repo.objects)
        .filter((o) => !reachable.has(o.hash))
        .map((o) => `dangling ${o.type} ${o.hash}`);
      return okResult(universe, [
        `Checking object directories: 100% (${Object.keys(repo.objects).length}/${Object.keys(repo.objects).length}), done.`,
        ...dangling,
      ]);
    },
  });
}

import { treeToIndexMap } from '../objects';
import type { RepositoryState, SimulationUniverse } from '../types';

function importReadTree(next: SimulationUniverse, nextRepo: RepositoryState, hash: string) {
  nextRepo.index = treeToIndexMap(nextRepo, hash);
  return okResult(next, []);
}
