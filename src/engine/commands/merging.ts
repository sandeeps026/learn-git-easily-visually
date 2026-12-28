import { threeWayMergeText } from '../diff';
import { mergeConflictExplanation, notAGitRepoError } from '../errors';
import { createBlob, readTreeFlat, treeToIndexMap, treeToWorkingTree } from '../objects';
import { commandRegistry } from '../registry';
import {
  appendReflog,
  cloneUniverse,
  createCommitFromIndex,
  findDirtyOverwrites,
  findMergeBase,
  getActiveRepo,
  getHeadBranchName,
  isAncestor,
  resolveHeadCommitHash,
  resolveRevision,
} from '../repo';
import { errResult, okResult } from './setup';
import type { RepositoryState, SimulationUniverse } from '../types';

export function performThreeWayMergeIntoRepo(
  repo: RepositoryState,
  baseHash: string | null,
  oursHash: string | null,
  theirsHash: string | null,
  oursLabel: string,
  theirsLabel: string
): { conflicts: string[]; changedFiles: string[] } {
  const baseFiles = baseHash ? readTreeFlat(repo, baseHash) : {};
  const oursFiles = oursHash ? readTreeFlat(repo, oursHash) : {};
  const theirsFiles = theirsHash ? readTreeFlat(repo, theirsHash) : {};

  const allPaths = new Set([
    ...Object.keys(baseFiles),
    ...Object.keys(oursFiles),
    ...Object.keys(theirsFiles),
  ]);

  const conflicts: string[] = [];
  const changedFiles: string[] = [];

  for (const path of Array.from(allPaths).sort()) {
    const b = baseFiles[path];
    const o = oursFiles[path];
    const t = theirsFiles[path];

    const bContent = b?.content;
    const oContent = o?.content;
    const tContent = t?.content;

    if (oContent === tContent) {
      if (oContent !== undefined) {
        repo.workingTree[path] = oContent;
        repo.index[path] = [{ path, hash: o!.hash, mode: o!.mode, stage: 0 }];
      } else {
        delete repo.workingTree[path];
        delete repo.index[path];
      }
      continue;
    }

    if (oContent === bContent) {
      // Only theirs changed
      changedFiles.push(path);
      if (tContent !== undefined) {
        repo.workingTree[path] = tContent;
        repo.index[path] = [{ path, hash: t!.hash, mode: t!.mode, stage: 0 }];
      } else {
        delete repo.workingTree[path];
        delete repo.index[path];
      }
      continue;
    }

    if (tContent === bContent) {
      // Only ours changed
      if (oContent !== undefined) {
        repo.workingTree[path] = oContent;
        repo.index[path] = [{ path, hash: o!.hash, mode: o!.mode, stage: 0 }];
      } else {
        delete repo.workingTree[path];
        delete repo.index[path];
      }
      continue;
    }

    // Both modified (or delete/modify conflict)
    if (oContent === undefined || tContent === undefined) {
      conflicts.push(path);
      changedFiles.push(path);
      const conflictText = [
        `<<<<<<< ${oursLabel}`,
        oContent ?? '(deleted)',
        '=======',
        tContent ?? '(deleted)',
        `>>>>>>> ${theirsLabel}`,
      ].join('\n');
      repo.workingTree[path] = conflictText;
      repo.index[path] = [
        ...(b ? [{ path, hash: b.hash, mode: b.mode, stage: 1 as const }] : []),
        ...(o ? [{ path, hash: o.hash, mode: o.mode, stage: 2 as const }] : []),
        ...(t ? [{ path, hash: t.hash, mode: t.mode, stage: 3 as const }] : []),
      ];
      continue;
    }

    const res = threeWayMergeText(bContent ?? '', oContent, tContent, oursLabel, theirsLabel);
    changedFiles.push(path);
    if (res.hasConflict) {
      conflicts.push(path);
      repo.workingTree[path] = res.merged;
      repo.index[path] = [
        ...(b ? [{ path, hash: b.hash, mode: b.mode, stage: 1 as const }] : []),
        { path, hash: o!.hash, mode: o!.mode, stage: 2 },
        { path, hash: t!.hash, mode: t!.mode, stage: 3 },
      ];
    } else {
      const blob = createBlob(res.merged);
      repo.objects[blob.hash] = blob;
      repo.workingTree[path] = res.merged;
      repo.index[path] = [{ path, hash: blob.hash, mode: '100644', stage: 0 }];
    }
  }

  return { conflicts, changedFiles };
}

export function executeMerge(
  universe: SimulationUniverse,
  targetExpr: string,
  options: { noFf?: boolean; ffOnly?: boolean; squash?: boolean; message?: string }
): ReturnType<typeof okResult> {
  const repo = getActiveRepo(universe);
  if (!repo.initialized) {
    const err = notAGitRepoError();
    return errResult(universe, err.stderr, 128, { educational: err.educational });
  }

  const next = cloneUniverse(universe);
  const nextRepo = getActiveRepo(next);
  next.clock += 1;

  if (nextRepo.mergeState) {
    return errResult(universe, ['error: Merging is not possible because you have unmerged files.'], 128);
  }

  const headHash = resolveHeadCommitHash(nextRepo);
  const targetHash = resolveRevision(nextRepo, targetExpr);
  if (!targetHash) {
    return errResult(universe, [`merge: ${targetExpr} - not something we can merge`]);
  }
  if (!headHash) {
    // Empty branch fast-forward
    const branch = getHeadBranchName(nextRepo);
    if (branch) nextRepo.refs.heads[branch] = targetHash;
    else nextRepo.HEAD = { type: 'detached', hash: targetHash };
    nextRepo.index = treeToIndexMap(nextRepo, targetHash);
    nextRepo.workingTree = treeToWorkingTree(nextRepo, targetHash);
    return okResult(next, [`Fast-forward to ${targetHash.slice(0, 7)}`]);
  }

  if (headHash === targetHash || isAncestor(nextRepo, targetHash, headHash)) {
    return okResult(next, ['Already up to date.']);
  }

  const overwrites = findDirtyOverwrites(nextRepo, targetHash);
  if (overwrites.length > 0) {
    return errResult(universe, [
      'error: Your local changes to the following files would be overwritten by merge:',
      ...overwrites.map((f) => `\t${f}`),
      'Please commit your changes or stash them before you merge.',
    ]);
  }

  const canFF = isAncestor(nextRepo, headHash, targetHash);
  const curBranch = getHeadBranchName(nextRepo) || 'HEAD';

  if (canFF && !options.noFf && !options.squash) {
    if (curBranch !== 'HEAD') {
      nextRepo.refs.heads[curBranch] = targetHash;
      appendReflog(nextRepo, {
        ref: `refs/heads/${curBranch}`,
        oldHash: headHash,
        newHash: targetHash,
        action: 'merge',
        message: `${targetExpr}: Fast-forward`,
        timestamp: next.clock,
      });
    } else {
      nextRepo.HEAD = { type: 'detached', hash: targetHash };
    }
    appendReflog(nextRepo, {
      ref: 'HEAD',
      oldHash: headHash,
      newHash: targetHash,
      action: 'merge',
      message: `${targetExpr}: Fast-forward`,
      timestamp: next.clock,
    });
    nextRepo.index = treeToIndexMap(nextRepo, targetHash);
    nextRepo.workingTree = treeToWorkingTree(nextRepo, targetHash);

    return okResult(
      next,
      [
        `Updating ${headHash.slice(0, 7)}..${targetHash.slice(0, 7)}`,
        'Fast-forward',
      ],
      {
        visualEvent: {
          operation: 'merge',
          summary: `Fast-forward merged '${targetExpr}' into '${curBranch}'`,
          movedRefs: [{ ref: curBranch, from: headHash, to: targetHash }],
          steps: [
            {
              title: 'Check ancestry',
              detail: `${curBranch} is a direct ancestor of ${targetExpr}, so no new merge commit is needed`,
              highlightArea: 'repository',
            },
            {
              title: 'Advance branch pointer',
              detail: `Moved '${curBranch}' from ${headHash.slice(0, 7)} to ${targetHash.slice(0, 7)}`,
              highlightArea: 'head',
            },
          ],
        },
      }
    );
  }

  if (options.ffOnly) {
    return errResult(universe, ['fatal: Not possible to fast-forward, aborting.'], 128);
  }

  const baseHash = findMergeBase(nextRepo, headHash, targetHash);
  const { conflicts, changedFiles } = performThreeWayMergeIntoRepo(
    nextRepo,
    baseHash,
    headHash,
    targetHash,
    'HEAD',
    targetExpr
  );

  const mergeMessage =
    options.message || `Merge branch '${targetExpr}' into ${curBranch}`;

  if (conflicts.length > 0) {
    nextRepo.mergeState = {
      targetBranch: targetExpr,
      targetHash,
      message: mergeMessage,
      conflicts,
      squash: options.squash,
    };
    return {
      exitCode: 1,
      stdout: [
        ...conflicts.map((c) => `CONFLICT (content): Merge conflict in ${c}`),
        'Automatic merge failed; fix conflicts and then commit the result.',
      ],
      stderr: [],
      universe: next,
      educational: mergeConflictExplanation(conflicts),
      visualEvent: {
        operation: 'merge',
        summary: `Merge conflict in ${conflicts.join(', ')}`,
        affectedFiles: conflicts,
        steps: [
          {
            title: 'Find merge base',
            detail: baseHash ? `Common ancestor is ${baseHash.slice(0, 7)}` : 'No common ancestor',
            highlightArea: 'repository',
          },
          {
            title: '3-way merge conflict',
            detail: `Both '${curBranch}' and '${targetExpr}' edited ${conflicts.join(', ')}`,
            highlightArea: 'working',
          },
        ],
      },
    };
  }

  if (options.squash) {
    return okResult(
      next,
      [
        `Squash commit -- not updating HEAD`,
        'Automatic merge went well; stopped before committing as requested',
      ],
      {
        visualEvent: {
          operation: 'merge',
          summary: `Squash-merged '${targetExpr}' into staging area`,
          affectedFiles: changedFiles,
          steps: [
            {
              title: 'Stage squashed diff',
              detail: `Staged combined changes from '${targetExpr}' without recording a second parent`,
              highlightArea: 'staging',
            },
          ],
        },
      }
    );
  }

  const res = createCommitFromIndex(nextRepo, mergeMessage, next.clock, [targetHash]);
  if (!res.commit) return errResult(universe, [res.error || 'Merge commit failed']);

  return okResult(
    next,
    [
      `Merge made by the 'ort' strategy.`,
      ...changedFiles.map((f) => ` ${f} | merged`),
    ],
    {
      visualEvent: {
        operation: 'merge',
        summary: `Created merge commit ${res.commit.hash.slice(0, 7)} combining '${targetExpr}' into '${curBranch}'`,
        createdCommits: [res.commit.hash],
        affectedFiles: changedFiles,
        steps: [
          {
            title: 'Find common ancestor',
            detail: baseHash ? `Located merge base ${baseHash.slice(0, 7)}` : 'Combined unrelated histories',
            highlightArea: 'repository',
          },
          {
            title: 'Create 2-parent merge commit',
            detail: `Created ${res.commit.hash.slice(0, 7)} with parents ${headHash.slice(0, 7)} and ${targetHash.slice(0, 7)}`,
            highlightArea: 'repository',
          },
        ],
      },
    }
  );
}

export function registerMergingCommands(): void {
  commandRegistry.register({
    name: 'merge',
    category: 'merging',
    support: 'full',
    summary: 'Join two or more development histories together',
    syntax: 'git merge [--no-ff|--ff-only|--squash|--abort] [-m <msg>] <branch>',
    docsUrl: 'https://git-scm.com/docs/git-merge',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }

      if (cmd.flags.abort) {
        if (!repo.mergeState) {
          return errResult(universe, ['fatal: There is no merge to abort (MERGE_HEAD missing).'], 128);
        }
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        const headHash = resolveHeadCommitHash(nextRepo);
        nextRepo.mergeState = null;
        if (headHash) {
          nextRepo.index = treeToIndexMap(nextRepo, headHash);
          nextRepo.workingTree = treeToWorkingTree(nextRepo, headHash);
        }
        return okResult(next, ['Merge aborted; working tree restored to HEAD.']);
      }

      if (cmd.flags.continue) {
        if (!repo.mergeState) {
          return errResult(universe, ['fatal: There is no merge in progress.'], 128);
        }
        if (repo.mergeState.conflicts.length > 0) {
          return errResult(universe, ['error: Committing is not possible because you have unmerged files.'], 128);
        }
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        next.clock += 1;
        const msg = nextRepo.mergeState!.message;
        const targetHash = nextRepo.mergeState!.targetHash;
        const res = createCommitFromIndex(
          nextRepo,
          msg,
          next.clock,
          nextRepo.mergeState!.squash ? [] : [targetHash]
        );
        nextRepo.mergeState = null;
        return okResult(next, [`Merge completed: ${res.commit?.hash.slice(0, 7)}`]);
      }

      const target = cmd.args[0];
      if (!target) {
        return errResult(universe, ['fatal: specify a branch or commit to merge']);
      }
      return executeMerge(universe, target, {
        noFf: Boolean(cmd.flags['no-ff']),
        ffOnly: Boolean(cmd.flags['ff-only']),
        squash: Boolean(cmd.flags.squash),
        message: typeof cmd.flags.m === 'string' ? cmd.flags.m : undefined,
      });
    },
  });
}
