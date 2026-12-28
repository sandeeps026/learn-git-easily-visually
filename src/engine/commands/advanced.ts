import { computeFileDiff, formatUnifiedDiff } from '../diff';
import { notAGitRepoError } from '../errors';
import { createBlob, readTreeFlat, treeToIndexMap, treeToWorkingTree } from '../objects';
import { commandRegistry } from '../registry';
import {
  cloneUniverse,
  createCommitFromIndex,
  getActiveRepo,
  getCommitAncestors,
  getHeadBranchName,
  listCommitsReachable,
  resolveHeadCommitHash,
  resolveRevision,
} from '../repo';
import { applyTreeKeepingCleanUntracked } from './branching';
import { errResult, okResult } from './setup';
import type { SimulationUniverse } from '../types';

export function registerAdvancedCommands(): void {
  commandRegistry.register({
    name: 'bisect',
    category: 'advanced',
    support: 'full',
    summary: 'Use binary search to find the commit that introduced a bug',
    syntax: 'git bisect start | bad [<rev>] | good [<rev>] | skip | reset | log',
    docsUrl: 'https://git-scm.com/docs/git-bisect',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const sub = cmd.args[0];
      if (!sub) return errResult(universe, ['usage: git bisect [start|bad|good|skip|reset|log]']);

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);

      if (sub === 'start') {
        nextRepo.bisectState = {
          bad: null,
          good: [],
          skipped: [],
          current: resolveHeadCommitHash(nextRepo),
          originalHead: JSON.parse(JSON.stringify(nextRepo.HEAD)),
          candidates: [],
          log: ['git bisect start'],
        };
        if (cmd.args[1]) {
          const badH = resolveRevision(nextRepo, cmd.args[1]);
          if (badH) nextRepo.bisectState.bad = badH;
        }
        if (cmd.args[2]) {
          const goodH = resolveRevision(nextRepo, cmd.args[2]);
          if (goodH) nextRepo.bisectState.good.push(goodH);
        }
        if (nextRepo.bisectState.bad && nextRepo.bisectState.good.length > 0) {
          return advanceBisect(next);
        }
        return okResult(next, ['status: waiting for both good and bad commits']);
      }

      if (sub === 'reset') {
        if (!nextRepo.bisectState) return okResult(next, ['We are not bisecting.']);
        nextRepo.HEAD = nextRepo.bisectState.originalHead;
        const h = resolveHeadCommitHash(nextRepo);
        if (h) applyTreeKeepingCleanUntracked(nextRepo, h);
        nextRepo.bisectState = null;
        return okResult(next, ['Previous HEAD position restored. Bisect ended.']);
      }

      if (sub === 'log') {
        if (!nextRepo.bisectState) return errResult(universe, ['We are not bisecting.']);
        return okResult(next, nextRepo.bisectState.log);
      }

      if (!nextRepo.bisectState) {
        return errResult(universe, ['You need to start by "git bisect start"']);
      }

      if (sub === 'bad') {
        const target = cmd.args[1] ? resolveRevision(nextRepo, cmd.args[1]) : resolveHeadCommitHash(nextRepo);
        if (!target) return errResult(universe, ['fatal: invalid commit']);
        nextRepo.bisectState.bad = target;
        nextRepo.bisectState.log.push(`git bisect bad ${target.slice(0, 7)}`);
        return advanceBisect(next);
      }

      if (sub === 'good') {
        const target = cmd.args[1] ? resolveRevision(nextRepo, cmd.args[1]) : resolveHeadCommitHash(nextRepo);
        if (!target) return errResult(universe, ['fatal: invalid commit']);
        nextRepo.bisectState.good.push(target);
        nextRepo.bisectState.log.push(`git bisect good ${target.slice(0, 7)}`);
        return advanceBisect(next);
      }

      if (sub === 'skip') {
        const cur = nextRepo.bisectState.current;
        if (cur) nextRepo.bisectState.skipped.push(cur);
        nextRepo.bisectState.log.push(`git bisect skip ${cur?.slice(0, 7) ?? ''}`);
        return advanceBisect(next);
      }

      return errResult(universe, [`Unknown bisect subcommand: ${sub}`]);
    },
  });

  commandRegistry.register({
    name: 'grep',
    category: 'advanced',
    support: 'full',
    summary: 'Print lines matching a pattern in tracked files',
    syntax: 'git grep [-n] [-i] <pattern> [<rev>]',
    docsUrl: 'https://git-scm.com/docs/git-grep',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const pattern = cmd.args[0];
      if (!pattern) return errResult(universe, ['fatal: no pattern given.'], 128);

      const flags = cmd.flags.i ? 'i' : '';
      const rx = new RegExp(pattern, flags);
      const showLine = Boolean(cmd.flags.n);
      const rev = cmd.args[1] ? resolveRevision(repo, cmd.args[1]) : null;
      const files = rev
        ? Object.fromEntries(Object.entries(readTreeFlat(repo, rev)).map(([k, v]) => [k, v.content]))
        : Object.fromEntries(
            Object.keys(repo.index)
              .filter((p) => repo.workingTree[p] !== undefined)
              .map((p) => [p, repo.workingTree[p]])
          );

      const lines: string[] = [];
      for (const p of Object.keys(files).sort()) {
        const fileLines = files[p].split('\n');
        fileLines.forEach((ln, idx) => {
          if (rx.test(ln)) {
            lines.push(showLine ? `${p}:${idx + 1}:${ln}` : `${p}:${ln}`);
          }
        });
      }
      return lines.length > 0 ? okResult(universe, lines) : errResult(universe, [], 1);
    },
  });

  commandRegistry.register({
    name: 'notes',
    category: 'advanced',
    support: 'full',
    summary: 'Add or inspect object notes without changing commit hashes',
    syntax: 'git notes [add -m <msg>|show|list|remove] [<commit>]',
    docsUrl: 'https://git-scm.com/docs/git-notes',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const sub = cmd.args[0] || 'list';
      const target = cmd.args[1] || 'HEAD';
      const hash = resolveRevision(repo, target);

      if (sub === 'list') {
        return okResult(
          universe,
          Object.entries(repo.notes).map(([h, note]) => `${h.slice(0, 7)} -> ${note}`)
        );
      }
      if (!hash) return errResult(universe, [`fatal: bad revision '${target}'`], 128);
      if (sub === 'show') {
        const note = repo.notes[hash];
        return note ? okResult(universe, [note]) : errResult(universe, [`error: no note found for object ${hash}`]);
      }
      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      if (sub === 'add') {
        const msg = typeof cmd.flags.m === 'string' ? cmd.flags.m : '';
        if (!msg) return errResult(universe, ['error: specify note text with -m']);
        nextRepo.notes[hash] = msg;
        return okResult(next, [`Added note to ${hash.slice(0, 7)}`]);
      }
      if (sub === 'remove') {
        delete nextRepo.notes[hash];
        return okResult(next, [`Removed note from ${hash.slice(0, 7)}`]);
      }
      return errResult(universe, [`Unknown notes subcommand: ${sub}`]);
    },
  });

  commandRegistry.register({
    name: 'worktree',
    category: 'advanced',
    support: 'partial',
    summary: 'Manage multiple virtual working trees attached to the repository',
    syntax: 'git worktree list | add <path> [<branch>] | remove <path>',
    docsUrl: 'https://git-scm.com/docs/git-worktree',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const sub = cmd.args[0] || 'list';
      if (sub === 'list') {
        const headHash = resolveHeadCommitHash(repo) ?? '0000000';
        const lines = [
          `/${repo.name}  ${headHash.slice(0, 7)} [${getHeadBranchName(repo) || 'detached HEAD'}]`,
          ...repo.worktrees.map(
            (w) => `${w.path}  ${w.headHash.slice(0, 7)} [${w.branch || 'detached HEAD'}]`
          ),
        ];
        return okResult(universe, lines);
      }
      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      if (sub === 'add') {
        const path = cmd.args[1];
        const branch = cmd.args[2] || null;
        if (!path) return errResult(universe, ['usage: git worktree add <path> [<branch>]']);
        const headHash = (branch && nextRepo.refs.heads[branch]) || resolveHeadCommitHash(nextRepo) || '';
        nextRepo.worktrees.push({ id: `wt-${nextRepo.worktrees.length + 1}`, path, branch, headHash });
        return okResult(next, [`Preparing worktree (checking out '${branch || headHash.slice(0, 7)}') at ${path}`]);
      }
      if (sub === 'remove') {
        const path = cmd.args[1];
        nextRepo.worktrees = nextRepo.worktrees.filter((w) => w.path !== path);
        return okResult(next, [`Removed worktree '${path}'`]);
      }
      return errResult(universe, [`Unknown worktree subcommand: ${sub}`]);
    },
  });

  commandRegistry.register({
    name: 'submodule',
    category: 'advanced',
    support: 'partial',
    summary: 'Inspect or add simulated submodule pointers',
    syntax: 'git submodule status | add <url> <path> | update',
    docsUrl: 'https://git-scm.com/docs/git-submodule',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const sub = cmd.args[0] || 'status';
      if (sub === 'status') {
        return okResult(
          universe,
          repo.submodules.map((s) => ` ${s.commitHash.slice(0, 7)} ${s.path} (${s.url})`)
        );
      }
      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      if (sub === 'add') {
        const url = cmd.args[1];
        const path = cmd.args[2] || url?.split('/').pop()?.replace('.git', '') || 'sub';
        if (!url) return errResult(universe, ['usage: git submodule add <url> [<path>]']);
        const hash = resolveHeadCommitHash(nextRepo) || 'a'.repeat(40);
        nextRepo.submodules.push({ name: path, path, url, commitHash: hash });
        const existingGitmodules = nextRepo.workingTree['.gitmodules'] || '';
        nextRepo.workingTree['.gitmodules'] =
          existingGitmodules + `[submodule "${path}"]\n\tpath = ${path}\n\turl = ${url}\n`;
        const blob = createBlob(nextRepo.workingTree['.gitmodules']);
        nextRepo.objects[blob.hash] = blob;
        nextRepo.index['.gitmodules'] = [{ path: '.gitmodules', hash: blob.hash, mode: '100644', stage: 0 }];
        return okResult(next, [`Added simulated submodule '${path}' (${url})`]);
      }
      if (sub === 'update') {
        return okResult(next, ['Submodules are synchronized with recorded commit pointers.']);
      }
      return errResult(universe, [`Unknown submodule subcommand: ${sub}`]);
    },
  });

  commandRegistry.register({
    name: 'archive',
    category: 'advanced',
    support: 'partial',
    summary: 'List/create a virtual archive manifest of files from a named tree',
    syntax: 'git archive <tree-ish>',
    docsUrl: 'https://git-scm.com/docs/git-archive',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const rev = cmd.args[0] || 'HEAD';
      const hash = resolveRevision(repo, rev);
      if (!hash) return errResult(universe, [`fatal: Not a valid object name: ${rev}`], 128);
      const files = readTreeFlat(repo, hash);
      return okResult(universe, [
        `Virtual tar manifest for ${rev} (${hash.slice(0, 7)}):`,
        ...Object.keys(files).sort().map((p) => `  ${p} (${files[p].content.length} bytes)`),
      ]);
    },
  });

  commandRegistry.register({
    name: 'format-patch',
    category: 'advanced',
    support: 'partial',
    summary: 'Prepare patches for email submission from commit range',
    syntax: 'git format-patch <since>',
    docsUrl: 'https://git-scm.com/docs/git-format-patch',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const since = cmd.args[0] ? resolveRevision(repo, cmd.args[0]) : null;
      const head = resolveHeadCommitHash(repo);
      if (!head) return errResult(universe, ['fatal: no HEAD commit']);
      const sinceAnc = since ? getCommitAncestors(repo, since) : new Set<string>();
      const commits = listCommitsReachable(repo, [head])
        .filter((c) => !sinceAnc.has(c.hash))
        .reverse();
      const lines: string[] = [];
      commits.forEach((c, i) => {
        lines.push(`From ${c.hash} Mon Sep 17 00:00:00 2001`);
        lines.push(`From: ${c.author.name} <${c.author.email}>`);
        lines.push(`Subject: [PATCH ${i + 1}/${commits.length}] ${c.message}`);
        const pFiles = c.parents[0] ? readTreeFlat(repo, c.parents[0]) : {};
        const cFiles = readTreeFlat(repo, c.hash);
        for (const p of new Set([...Object.keys(pFiles), ...Object.keys(cFiles)])) {
          const d = computeFileDiff(p, pFiles[p]?.content, cFiles[p]?.content);
          if (d) lines.push(...formatUnifiedDiff(d));
        }
        lines.push('-- ');
      });
      return okResult(universe, lines);
    },
  });

  commandRegistry.register({
    name: 'apply',
    category: 'advanced',
    support: 'partial',
    summary: 'Apply a patch summary or commit diff to working tree',
    syntax: 'git apply <commit-or-patch>',
    docsUrl: 'https://git-scm.com/docs/git-apply',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const rev = cmd.args[0];
      if (!rev) return errResult(universe, ['usage: git apply <commit-ref>']);
      const h = resolveRevision(repo, rev);
      if (!h) return errResult(universe, ['error: patch input could not be resolved in browser VFS']);
      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      const files = treeToWorkingTree(nextRepo, h);
      Object.assign(nextRepo.workingTree, files);
      return okResult(next, [`Applied changes from ${h.slice(0, 7)} to working tree.`]);
    },
  });

  commandRegistry.register({
    name: 'am',
    category: 'advanced',
    support: 'partial',
    summary: 'Apply a series of patches from a mailbox / commit',
    syntax: 'git am <commit-ref>',
    docsUrl: 'https://git-scm.com/docs/git-am',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const rev = cmd.args[0];
      const h = rev ? resolveRevision(repo, rev) : null;
      if (!h) return errResult(universe, ['usage: git am <commit-ref>']);
      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      next.clock += 1;
      const src = nextRepo.objects[h];
      const msg = src && src.type === 'commit' ? src.message : 'Applied patch';
      nextRepo.index = treeToIndexMap(nextRepo, h);
      nextRepo.workingTree = treeToWorkingTree(nextRepo, h);
      const res = createCommitFromIndex(nextRepo, msg, next.clock);
      return okResult(next, [`Applying: ${msg} (${res.commit?.hash.slice(0, 7)})`]);
    },
  });

  commandRegistry.register({
    name: 'rerere',
    category: 'advanced',
    support: 'partial',
    summary: 'Reuse recorded resolution of conflicted merges',
    syntax: 'git rerere [status|clear]',
    docsUrl: 'https://git-scm.com/docs/git-rerere',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const sub = cmd.args[0] || 'status';
      if (sub === 'clear') {
        const next = cloneUniverse(universe);
        getActiveRepo(next).rerere = {};
        return okResult(next, ['Cleared recorded rerere resolutions.']);
      }
      const keys = Object.keys(repo.rerere);
      return okResult(universe, keys.length ? keys : ['No recorded conflict resolutions.']);
    },
  });

  commandRegistry.register({
    name: 'sparse-checkout',
    category: 'advanced',
    support: 'partial',
    summary: 'Manage sparse-checkout path filters',
    syntax: 'git sparse-checkout [init|set <dir>...|list|disable]',
    docsUrl: 'https://git-scm.com/docs/git-sparse-checkout',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const sub = cmd.args[0] || 'list';
      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      if (sub === 'list') {
        return okResult(next, nextRepo.sparseCheckout ?? ['(sparse-checkout disabled)']);
      }
      if (sub === 'init') {
        nextRepo.sparseCheckout = [];
        return okResult(next, ['Sparse checkout initialized.']);
      }
      if (sub === 'set') {
        nextRepo.sparseCheckout = cmd.args.slice(1);
        return okResult(next, [`Sparse checkout patterns set: ${nextRepo.sparseCheckout.join(', ')}`]);
      }
      if (sub === 'disable') {
        nextRepo.sparseCheckout = null;
        return okResult(next, ['Sparse checkout disabled.']);
      }
      return errResult(universe, [`Unknown sparse-checkout subcommand: ${sub}`]);
    },
  });

  commandRegistry.register({
    name: 'range-diff',
    category: 'advanced',
    support: 'partial',
    summary: 'Compare two commit ranges (e.g., before and after a rebase)',
    syntax: 'git range-diff <range1> <range2>',
    docsUrl: 'https://git-scm.com/docs/git-range-diff',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const a = cmd.args[0] ? resolveRevision(repo, cmd.args[0]) : null;
      const b = cmd.args[1] ? resolveRevision(repo, cmd.args[1]) : null;
      if (!a || !b) return errResult(universe, ['usage: git range-diff <rev1> <rev2>']);
      const objA = repo.objects[a];
      const objB = repo.objects[b];
      return okResult(universe, [
        `1: ${a.slice(0, 7)} -> ${b.slice(0, 7)}: ${objA?.type === 'commit' ? objA.message : a} => ${objB?.type === 'commit' ? objB.message : b}`,
      ]);
    },
  });

  commandRegistry.register({
    name: 'bundle',
    category: 'advanced',
    support: 'unsupported',
    summary: 'Move objects and refs by binary archive (not supported in browser VFS)',
    syntax: 'git bundle <subcommand>',
    docsUrl: 'https://git-scm.com/docs/git-bundle',
    unsupportedReason:
      'git bundle produces compressed binary packfiles for offline OS transfer. Use Export Repository JSON in Git Playground instead.',
    handler: (universe) =>
      errResult(
        universe,
        [
          'git-bundle is not supported in the browser simulator (binary packfile archives are outside VFS scope).',
          'Tip: Use Sandbox -> Export Snapshot (JSON) to share or archive repositories.',
        ],
        1,
        {
          educational: {
            title: 'Unsupported Command: git bundle',
            whatHappened: 'git bundle writes compressed binary Git packfiles to disk.',
            whyItHappened: 'Git Playground simulates objects in JSON rather than binary zlib packfiles.',
            suggestedCommand: 'git help',
            suggestedEffect: 'Shows supported Git commands and alternatives.',
          },
        }
      ),
  });
}

function advanceBisect(universe: SimulationUniverse): ReturnType<typeof okResult> {
  const repo = getActiveRepo(universe);
  const b = repo.bisectState!;
  if (!b.bad || b.good.length === 0) {
    return okResult(universe, ['Waiting for both good and bad commits.']);
  }

  const badAnc = getCommitAncestors(repo, b.bad);
  const goodAnc = new Set<string>();
  for (const g of b.good) {
    for (const h of getCommitAncestors(repo, g)) goodAnc.add(h);
  }

  const candidates = listCommitsReachable(repo, [b.bad])
    .filter((c) => badAnc.has(c.hash) && !goodAnc.has(c.hash) && !b.skipped.includes(c.hash))
    .reverse();

  b.candidates = candidates.map((c) => c.hash);

  if (candidates.length <= 1) {
    const culprit = candidates[0] ?? repo.objects[b.bad];
    return okResult(universe, [
      `${culprit.hash} is the first bad commit`,
      culprit.type === 'commit' ? `commit message: ${culprit.message}` : '',
    ]);
  }

  const mid = candidates[Math.floor(candidates.length / 2)];
  b.current = mid.hash;
  repo.HEAD = { type: 'detached', hash: mid.hash };
  applyTreeKeepingCleanUntracked(repo, mid.hash);

  return okResult(universe, [
    `Bisecting: ${candidates.length} revision(s) left to test after this`,
    `[${mid.hash.slice(0, 7)}] ${mid.message.split('\n')[0]}`,
  ]);
}
