import { branchNotMergedError, notAGitRepoError } from '../errors';
import { readTreeFlat, treeToIndexMap, treeToWorkingTree } from '../objects';
import { commandRegistry } from '../registry';
import {
  appendReflog,
  cloneUniverse,
  findDirtyOverwrites,
  getActiveRepo,
  getBranchAheadBehind,
  getHeadBranchName,
  isAncestor,
  resolveHeadCommitHash,
  resolveRevision,
  updateHead,
} from '../repo';
import { normalizePath } from '../vfs';
import { errResult, okResult } from './setup';
import type { RepositoryState, SimulationUniverse } from '../types';

function switchToTarget(
  universe: SimulationUniverse,
  targetExpr: string,
  options: { createBranch?: string; detach?: boolean; orphan?: string }
): ReturnType<typeof okResult> {
  const repo = getActiveRepo(universe);
  if (!repo.initialized) {
    const err = notAGitRepoError();
    return errResult(universe, err.stderr, 128, { educational: err.educational });
  }

  const next = cloneUniverse(universe);
  const nextRepo = getActiveRepo(next);
  next.clock += 1;

  const headHash = resolveHeadCommitHash(nextRepo);

  if (options.orphan) {
    const branchName = options.orphan;
    if (nextRepo.refs.heads[branchName]) {
      return errResult(universe, [`fatal: a branch named '${branchName}' already exists`], 128);
    }
    nextRepo.HEAD = { type: 'symbolic', ref: `refs/heads/${branchName}` };
    nextRepo.index = {};
    nextRepo.workingTree = {};
    return okResult(next, [`Switched to a new branch '${branchName}'`]);
  }

  if (options.createBranch) {
    const branchName = options.createBranch;
    if (nextRepo.refs.heads[branchName]) {
      return errResult(universe, [`fatal: a branch named '${branchName}' already exists`], 128);
    }
    const baseHash = targetExpr ? resolveRevision(nextRepo, targetExpr) : headHash;
    if (!baseHash && targetExpr) {
      return errResult(universe, [`fatal: '${targetExpr}' is not a commit and a branch '${branchName}' cannot be created from it`], 128);
    }
    if (baseHash) {
      const overwrites = findDirtyOverwrites(nextRepo, baseHash);
      if (overwrites.length > 0) {
        return errResult(universe, [
          'error: Your local changes to the following files would be overwritten by checkout:',
          ...overwrites.map((f) => `\t${f}`),
          'Please commit your changes or stash them before you switch branches.',
        ]);
      }
      nextRepo.refs.heads[branchName] = baseHash;
      applyTreeKeepingCleanUntracked(nextRepo, baseHash);
      appendReflog(nextRepo, {
        ref: `refs/heads/${branchName}`,
        oldHash: '0000000000000000000000000000000000000000',
        newHash: baseHash,
        action: 'branch',
        message: `Created from ${targetExpr || 'HEAD'}`,
        timestamp: next.clock,
      });
    }
    const prevBranch = getHeadBranchName(nextRepo) || 'detached HEAD';
    updateHead(
      nextRepo,
      { type: 'symbolic', ref: `refs/heads/${branchName}` },
      'checkout',
      `moving from ${prevBranch} to ${branchName}`,
      next.clock
    );
    return okResult(next, [`Switched to a new branch '${branchName}'`], {
      visualEvent: {
        operation: 'switch',
        summary: `Created and switched to branch '${branchName}'`,
        movedRefs: [
          { ref: 'HEAD', from: prevBranch, to: branchName },
          { ref: branchName, to: baseHash ?? undefined },
        ],
        steps: [
          {
            title: `Create branch '${branchName}'`,
            detail: baseHash ? `Pointed '${branchName}' to ${baseHash.slice(0, 7)}` : 'Created orphan branch pointer',
            highlightArea: 'repository',
          },
          {
            title: 'Move HEAD',
            detail: `HEAD now points to refs/heads/${branchName}`,
            highlightArea: 'head',
          },
        ],
      },
    });
  }

  // Handle `git switch -`
  let resolvedExpr = targetExpr;
  if (targetExpr === '-') {
    const prevMove = nextRepo.reflog.find((e) => e.action === 'checkout');
    const match = prevMove?.message.match(/^moving from (\S+) to /);
    if (!match) {
      return errResult(universe, ['fatal: invalid reference: -'], 128);
    }
    resolvedExpr = match[1];
  }

  // DWIM: if `git switch <name>` matches a single remote tracking branch `<remote>/<name>`
  let dwimRemote: { remote: string; branch: string; hash: string } | null = null;
  if (!options.detach && !nextRepo.refs.heads[resolvedExpr]) {
    const remoteMatches: Array<{ remote: string; branch: string; hash: string }> = [];
    for (const [rem, branches] of Object.entries(nextRepo.refs.remotes)) {
      if (branches[resolvedExpr]) {
        remoteMatches.push({ remote: rem, branch: resolvedExpr, hash: branches[resolvedExpr] });
      }
    }
    if (remoteMatches.length === 1) {
      dwimRemote = remoteMatches[0];
    }
  }

  const isLocalBranch = Boolean(nextRepo.refs.heads[resolvedExpr]) && !options.detach;
  const targetHash = dwimRemote ? dwimRemote.hash : resolveRevision(nextRepo, resolvedExpr);

  if (!targetHash) {
    return errResult(universe, [`error: pathspec '${resolvedExpr}' did not match any file(s) known to git`], 128);
  }

  const overwrites = findDirtyOverwrites(nextRepo, targetHash);
  if (overwrites.length > 0) {
    return errResult(universe, [
      'error: Your local changes to the following files would be overwritten by checkout:',
      ...overwrites.map((f) => `\t${f}`),
      'Please commit your changes or stash them before you switch branches.',
    ]);
  }

  const prevBranch = getHeadBranchName(nextRepo) || (headHash ? headHash.slice(0, 7) : 'none');
  applyTreeKeepingCleanUntracked(nextRepo, targetHash);

  if (dwimRemote) {
    nextRepo.refs.heads[dwimRemote.branch] = dwimRemote.hash;
    nextRepo.upstreams[dwimRemote.branch] = { remote: dwimRemote.remote, branch: dwimRemote.branch };
    updateHead(
      nextRepo,
      { type: 'symbolic', ref: `refs/heads/${dwimRemote.branch}` },
      'checkout',
      `moving from ${prevBranch} to ${dwimRemote.branch}`,
      next.clock
    );
    return okResult(
      next,
      [
        `branch '${dwimRemote.branch}' set up to track '${dwimRemote.remote}/${dwimRemote.branch}'.`,
        `Switched to a new branch '${dwimRemote.branch}'`,
      ],
      {
        visualEvent: {
          operation: 'switch',
          summary: `Created tracking branch '${dwimRemote.branch}' from '${dwimRemote.remote}/${dwimRemote.branch}'`,
          movedRefs: [{ ref: 'HEAD', from: prevBranch, to: dwimRemote.branch }],
          steps: [
            {
              title: 'Create tracking branch',
              detail: `Created '${dwimRemote.branch}' tracking '${dwimRemote.remote}/${dwimRemote.branch}'`,
              highlightArea: 'repository',
            },
            {
              title: 'Move HEAD & sync files',
              detail: `Switched HEAD to '${dwimRemote.branch}'`,
              highlightArea: 'head',
            },
          ],
        },
      }
    );
  }

  if (isLocalBranch) {
    updateHead(
      nextRepo,
      { type: 'symbolic', ref: `refs/heads/${resolvedExpr}` },
      'checkout',
      `moving from ${prevBranch} to ${resolvedExpr}`,
      next.clock
    );
    return okResult(next, [`Switched to branch '${resolvedExpr}'`], {
      visualEvent: {
        operation: 'switch',
        summary: `Switched HEAD to branch '${resolvedExpr}'`,
        movedRefs: [{ ref: 'HEAD', from: prevBranch, to: resolvedExpr }],
        steps: [
          {
            title: 'Update HEAD pointer',
            detail: `HEAD moved from ${prevBranch} to ${resolvedExpr}`,
            highlightArea: 'head',
          },
          {
            title: 'Sync index & working tree',
            detail: `Updated files to match ${resolvedExpr} (${targetHash.slice(0, 7)})`,
            highlightArea: 'working',
          },
        ],
      },
    });
  } else {
    updateHead(
      nextRepo,
      { type: 'detached', hash: targetHash },
      'checkout',
      `moving from ${prevBranch} to ${targetHash.slice(0, 7)}`,
      next.clock
    );
    return okResult(
      next,
      [
        `Note: switching to '${resolvedExpr}'.`,
        '',
        'You are in \'detached HEAD\' state. You can look around, make experimental',
        'changes and commit them, or switch back to a branch with `git switch -`.',
        '',
        `HEAD is now at ${targetHash.slice(0, 7)}`,
      ],
      {
        visualEvent: {
          operation: 'switch',
          summary: `Detached HEAD at ${targetHash.slice(0, 7)}`,
          movedRefs: [{ ref: 'HEAD', from: prevBranch, to: targetHash }],
          steps: [
            {
              title: 'Detach HEAD',
              detail: `HEAD now points directly to commit ${targetHash.slice(0, 7)} instead of a branch`,
              highlightArea: 'head',
            },
          ],
        },
        educational: {
          title: 'You Entered Detached HEAD State',
          whatHappened: `HEAD now points directly to commit ${targetHash.slice(0, 7)} rather than a branch name.`,
          whyItHappened:
            'Checking out a commit hash, tag, or remote branch detaches HEAD. New commits created here won’t belong to any branch unless you create one.',
          suggestedCommand: 'git switch -c <new-branch-name>',
          suggestedEffect: 'Creates a new branch at this commit and reattaches HEAD.',
        },
      }
    );
  }
}

export function applyTreeKeepingCleanUntracked(repo: RepositoryState, targetHash: string): void {
  const headHash = resolveHeadCommitHash(repo);
  const headFiles = headHash ? readTreeFlat(repo, headHash) : {};
  const targetFiles = treeToWorkingTree(repo, targetHash);
  const targetFlat = readTreeFlat(repo, targetHash);
  const nextIndex = treeToIndexMap(repo, targetHash);
  const nextWT: Record<string, string> = {};

  for (const [p, content] of Object.entries(targetFiles)) {
    nextWT[p] = content;
  }

  // Preserve untracked files AND non-conflicting uncommitted/staged edits (where HEAD == target)
  for (const [p, content] of Object.entries(repo.workingTree)) {
    const isUntracked = !headFiles[p] && !repo.index[p];
    if (isUntracked && targetFiles[p] === undefined) {
      nextWT[p] = content;
      continue;
    }
    const hHash = headFiles[p]?.hash;
    const tHash = targetFlat[p]?.hash;
    if (hHash === tHash) {
      const wtChanged = headFiles[p]?.content !== content;
      const stagedChanged = repo.index[p]?.[0]?.hash !== hHash;
      if (wtChanged) nextWT[p] = content;
      if (stagedChanged && repo.index[p]) nextIndex[p] = repo.index[p];
    }
  }

  // Preserve non-conflicting deletion in working tree or staging area
  for (const p of Object.keys(headFiles)) {
    if (headFiles[p]?.hash === targetFlat[p]?.hash) {
      if (repo.workingTree[p] === undefined) delete nextWT[p];
      if (!repo.index[p]) delete nextIndex[p];
    }
  }

  repo.workingTree = nextWT;
  repo.index = nextIndex;
}

export function registerBranchingCommands(): void {
  commandRegistry.register({
    name: 'branch',
    category: 'branching',
    support: 'full',
    summary: 'List, create, rename, or delete branches',
    syntax: 'git branch [-a|-r] [-d|-D <branch>] [-m [<old>] <new>] [<name> [<start-point>]]',
    docsUrl: 'https://git-scm.com/docs/git-branch',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      next.clock += 1;

      // Delete branch
      if (cmd.flags.d || cmd.flags.D) {
        const force = Boolean(cmd.flags.D);
        const target = cmd.args[0];
        if (!target) return errResult(universe, ['fatal: branch name required'], 128);
        if (!nextRepo.refs.heads[target]) {
          return errResult(universe, [`error: branch '${target}' not found.`]);
        }
        const curBranch = getHeadBranchName(nextRepo);
        if (curBranch === target) {
          return errResult(universe, [`error: Cannot delete branch '${target}' checked out at '/${nextRepo.name}'.`]);
        }
        const targetHash = nextRepo.refs.heads[target];
        const headHash = resolveHeadCommitHash(nextRepo);
        if (!force && headHash && !isAncestor(nextRepo, targetHash, headHash)) {
          return errResult(
            universe,
            [
              `error: The branch '${target}' is not fully merged.`,
              `If you are sure you want to delete it, run 'git branch -D ${target}'.`,
            ],
            1,
            { educational: branchNotMergedError(target) }
          );
        }
        delete nextRepo.refs.heads[target];
        delete nextRepo.upstreams[target];
        return okResult(next, [`Deleted branch ${target} (was ${targetHash.slice(0, 7)}).`], {
          visualEvent: {
            operation: 'branch',
            summary: `Deleted branch '${target}'`,
            movedRefs: [{ ref: target, from: targetHash }],
            steps: [
              {
                title: 'Delete branch pointer',
                detail: `Removed refs/heads/${target} (commit ${targetHash.slice(0, 7)} still exists in object store/reflog)`,
                highlightArea: 'repository',
              },
            ],
          },
        });
      }

      // Rename branch
      if (cmd.flags.m || cmd.flags.M) {
        if (cmd.args.length === 0) return errResult(universe, ['fatal: branch name required'], 128);
        const oldName = cmd.args.length >= 2 ? cmd.args[0] : getHeadBranchName(nextRepo);
        const newName = cmd.args.length >= 2 ? cmd.args[1] : cmd.args[0];
        if (!oldName || !nextRepo.refs.heads[oldName]) {
          return errResult(universe, [`error: refname refs/heads/${oldName} not found`]);
        }
        if (nextRepo.refs.heads[newName] && !cmd.flags.M) {
          return errResult(universe, [`fatal: A branch named '${newName}' already exists.`], 128);
        }
        nextRepo.refs.heads[newName] = nextRepo.refs.heads[oldName];
        delete nextRepo.refs.heads[oldName];
        if (nextRepo.upstreams[oldName]) {
          nextRepo.upstreams[newName] = nextRepo.upstreams[oldName];
          delete nextRepo.upstreams[oldName];
        }
        if (getHeadBranchName(nextRepo) === oldName) {
          nextRepo.HEAD = { type: 'symbolic', ref: `refs/heads/${newName}` };
        }
        return okResult(next, []);
      }

      // Create branch
      if (cmd.args.length > 0 && !cmd.flags.a && !cmd.flags.r) {
        const name = cmd.args[0];
        if (nextRepo.refs.heads[name]) {
          return errResult(universe, [`fatal: a branch named '${name}' already exists`], 128);
        }
        const startHash = cmd.args[1]
          ? resolveRevision(nextRepo, cmd.args[1])
          : resolveHeadCommitHash(nextRepo);
        if (!startHash) {
          return errResult(universe, [`fatal: not a valid object name: '${cmd.args[1] || 'HEAD'}'`], 128);
        }
        nextRepo.refs.heads[name] = startHash;
        return okResult(next, [], {
          visualEvent: {
            operation: 'branch',
            summary: `Created branch '${name}' at ${startHash.slice(0, 7)}`,
            movedRefs: [{ ref: name, to: startHash }],
            steps: [
              {
                title: 'Create branch pointer',
                detail: `Created '${name}' pointing to ${startHash.slice(0, 7)} (HEAD remains unchanged)`,
                highlightArea: 'repository',
              },
            ],
          },
        });
      }

      // Show current branch name
      if (cmd.flags['show-current']) {
        const cur = getHeadBranchName(nextRepo);
        return okResult(universe, cur ? [cur] : []);
      }

      // List branches
      const cur = getHeadBranchName(nextRepo);
      const verbose = Boolean(cmd.flags.v || cmd.flags.vv);
      const lines: string[] = [];
      if (!cmd.flags.r) {
        for (const b of Object.keys(nextRepo.refs.heads).sort()) {
          const prefix = b === cur ? '* ' : '  ';
          if (verbose) {
            const h = nextRepo.refs.heads[b];
            const obj = nextRepo.objects[h];
            const msg = obj?.type === 'commit' ? obj.message.split('\n')[0] : '';
            const tr = cmd.flags.vv ? getBranchAheadBehind(nextRepo, b) : null;
            const trNote = tr
              ? ` [${tr.upstream}${tr.ahead || tr.behind ? `: ahead ${tr.ahead}, behind ${tr.behind}` : ''}]`
              : '';
            lines.push(`${prefix}${b.padEnd(16)} ${h.slice(0, 7)}${trNote} ${msg}`);
          } else {
            lines.push(`${prefix}${b}`);
          }
        }
      }
      if (cmd.flags.a || cmd.flags.r) {
        for (const [rem, branches] of Object.entries(nextRepo.refs.remotes)) {
          for (const b of Object.keys(branches).sort()) {
            lines.push(`  remotes/${rem}/${b}`);
          }
        }
      }
      return okResult(universe, lines);
    },
  });

  commandRegistry.register({
    name: 'switch',
    category: 'branching',
    support: 'full',
    summary: 'Switch branches or create a new branch',
    syntax: 'git switch [-c <new-branch>] [--orphan <branch>] [--detach] <branch|commit|->',
    docsUrl: 'https://git-scm.com/docs/git-switch',
    handler: (universe, cmd) => {
      if (typeof cmd.flags.orphan === 'string') {
        return switchToTarget(universe, '', { orphan: cmd.flags.orphan });
      }
      const createName = typeof cmd.flags.c === 'string' ? cmd.flags.c : typeof cmd.flags.C === 'string' ? cmd.flags.C : undefined;
      if (createName) {
        return switchToTarget(universe, cmd.args[0] || '', { createBranch: createName });
      }
      const target = cmd.args[0];
      if (!target) {
        return errResult(universe, ['fatal: missing branch or commit argument'], 128);
      }
      return switchToTarget(universe, target, { detach: Boolean(cmd.flags.detach || cmd.flags.d) });
    },
  });

  commandRegistry.register({
    name: 'checkout',
    category: 'branching',
    support: 'full',
    summary: 'Switch branches or restore working tree files',
    syntax: 'git checkout [-b <new-branch>] <branch|commit> | git checkout -- <file>',
    docsUrl: 'https://git-scm.com/docs/git-checkout',
    handler: (universe, cmd) => {
      // File checkout: `git checkout -- file`
      if (cmd.raw.includes(' -- ') && cmd.args.length > 0) {
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        for (const arg of cmd.args) {
          const path = normalizePath(arg, universe.cwd);
          const idx = nextRepo.index[path]?.[0];
          if (!idx) {
            return errResult(universe, [`error: pathspec '${arg}' did not match any file(s) known to git`]);
          }
          const obj = nextRepo.objects[idx.hash];
          if (obj && obj.type === 'blob') {
            nextRepo.workingTree[path] = obj.content;
          }
        }
        return okResult(next, []);
      }

      const createName = typeof cmd.flags.b === 'string' ? cmd.flags.b : typeof cmd.flags.B === 'string' ? cmd.flags.B : undefined;
      if (createName) {
        return switchToTarget(universe, cmd.args[0] || '', { createBranch: createName });
      }
      const target = cmd.args[0];
      if (!target) {
        return errResult(universe, ['error: you must specify a branch or commit to checkout']);
      }
      return switchToTarget(universe, target, {});
    },
  });
}
