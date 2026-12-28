import { notAGitRepoError, resetHardWarning } from '../errors';
import { readTreeFlat, treeToIndexMap, treeToWorkingTree } from '../objects';
import { commandRegistry } from '../registry';
import {
  appendReflog,
  cloneUniverse,
  createCommitFromIndex,
  getActiveRepo,
  getHeadBranchName,
  resolveHeadCommitHash,
  resolveRevision,
} from '../repo';
import { normalizePath } from '../vfs';
import { performThreeWayMergeIntoRepo } from './merging';
import { errResult, okResult } from './setup';

export function registerUndoCommands(): void {
  commandRegistry.register({
    name: 'reset',
    category: 'undo',
    support: 'full',
    summary: 'Reset current HEAD to the specified state (--soft, --mixed, --hard) or unstage files',
    syntax: 'git reset [--soft|--mixed|--hard] [<commit>] | git reset [<commit>] [--] <file>...',
    docsUrl: 'https://git-scm.com/docs/git-reset',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      next.clock += 1;

      const hasModeFlag = Boolean(cmd.flags.soft || cmd.flags.mixed || cmd.flags.hard);
      const hasDoubleDash = cmd.raw.includes(' -- ');

      // Detect file-path unstaging: `git reset <file>...` or `git reset HEAD <file>...` or `git reset -- <file>...`
      if (!hasModeFlag && cmd.args.length > 0) {
        let revExpr = 'HEAD';
        let fileArgs: string[] = [];

        if (hasDoubleDash) {
          const firstRev = resolveRevision(nextRepo, cmd.args[0]);
          if (firstRev && !nextRepo.index[normalizePath(cmd.args[0], universe.cwd)]) {
            revExpr = cmd.args[0];
            fileArgs = cmd.args.slice(1);
          } else {
            fileArgs = cmd.args;
          }
        } else {
          const firstAsRev = resolveRevision(nextRepo, cmd.args[0]);
          if (firstAsRev && cmd.args.length > 1) {
            revExpr = cmd.args[0];
            fileArgs = cmd.args.slice(1);
          } else if (!firstAsRev) {
            fileArgs = cmd.args;
          }
        }

        if (fileArgs.length > 0) {
          const revHash = resolveRevision(nextRepo, revExpr);
          const revFiles = revHash ? readTreeFlat(nextRepo, revHash) : {};
          const unstaged: string[] = [];
          for (const arg of fileArgs) {
            const p = normalizePath(arg, universe.cwd);
            if (!nextRepo.index[p] && !revFiles[p]) {
              return errResult(universe, [`fatal: pathspec '${arg}' did not match any files`], 128);
            }
            if (revFiles[p]) {
              nextRepo.index[p] = [
                { path: p, hash: revFiles[p].hash, mode: revFiles[p].mode, stage: 0 },
              ];
            } else {
              delete nextRepo.index[p];
            }
            unstaged.push(p);
          }
          return okResult(
            next,
            unstaged.map((p) => `Unstaged changes after reset:\nM\t${p}`),
            {
              visualEvent: {
                operation: 'restore',
                summary: `Unstaged ${unstaged.join(', ')} via git reset`,
                affectedFiles: unstaged,
                steps: [
                  {
                    title: 'Reset staging entry',
                    detail: `Restored index for ${unstaged.join(', ')} to match ${revExpr}`,
                    highlightArea: 'staging',
                  },
                ],
              },
            }
          );
        }
      }

      const mode: 'soft' | 'mixed' | 'hard' = cmd.flags.hard
        ? 'hard'
        : cmd.flags.soft
          ? 'soft'
          : 'mixed';

      const targetExpr = cmd.args[0] || 'HEAD';
      const targetHash = resolveRevision(nextRepo, targetExpr);
      if (!targetHash) {
        return errResult(universe, [`fatal: ambiguous argument '${targetExpr}': unknown revision`], 128);
      }

      const oldHash = resolveHeadCommitHash(nextRepo) ?? '0000000000000000000000000000000000000000';
      const branch = getHeadBranchName(nextRepo);

      if (branch) {
        nextRepo.refs.heads[branch] = targetHash;
        appendReflog(nextRepo, {
          ref: `refs/heads/${branch}`,
          oldHash,
          newHash: targetHash,
          action: 'reset',
          message: `moving to ${targetExpr}`,
          timestamp: next.clock,
        });
      } else {
        nextRepo.HEAD = { type: 'detached', hash: targetHash };
      }

      appendReflog(nextRepo, {
        ref: 'HEAD',
        oldHash,
        newHash: targetHash,
        action: 'reset',
        message: `moving to ${targetExpr}`,
        timestamp: next.clock,
      });

      const oldTrackedPaths = new Set([
        ...Object.keys(nextRepo.index),
        ...(oldHash !== '0000000000000000000000000000000000000000'
          ? Object.keys(readTreeFlat(nextRepo, oldHash))
          : []),
      ]);

      if (mode === 'mixed' || mode === 'hard') {
        nextRepo.index = treeToIndexMap(nextRepo, targetHash);
      }
      if (mode === 'hard') {
        const targetWT = treeToWorkingTree(nextRepo, targetHash);
        const preservedUntracked: Record<string, string> = {};
        for (const [p, content] of Object.entries(nextRepo.workingTree)) {
          if (!oldTrackedPaths.has(p) && targetWT[p] === undefined) {
            preservedUntracked[p] = content;
          }
        }
        nextRepo.workingTree = { ...preservedUntracked, ...targetWT };
        nextRepo.mergeState = null;
        nextRepo.rebaseState = null;
        nextRepo.cherryPickState = null;
        nextRepo.revertState = null;
      }

      const targetObj = nextRepo.objects[targetHash];
      const msg = targetObj && targetObj.type === 'commit' ? targetObj.message.split('\n')[0] : '';

      return okResult(
        next,
        mode === 'hard' ? [`HEAD is now at ${targetHash.slice(0, 7)} ${msg}`] : [],
        {
          educational: mode === 'hard' ? resetHardWarning() : undefined,
          visualEvent: {
            operation: 'reset',
            summary: `Reset (--${mode}) ${branch || 'HEAD'} to ${targetHash.slice(0, 7)}`,
            movedRefs: [{ ref: branch || 'HEAD', from: oldHash, to: targetHash }],
            steps: [
              {
                title: '1. Move HEAD / branch pointer',
                detail: `${branch || 'HEAD'} moved from ${oldHash.slice(0, 7)} to ${targetHash.slice(0, 7)}`,
                highlightArea: 'head',
              },
              {
                title: '2. Staging Area (Index)',
                detail:
                  mode === 'soft'
                    ? 'Kept unchanged (previous commit changes remain staged)'
                    : `Reset staging area to match ${targetHash.slice(0, 7)}`,
                highlightArea: 'staging',
              },
              {
                title: '3. Working Directory',
                detail:
                  mode === 'hard'
                    ? `Overwrote tracked working files to match ${targetHash.slice(0, 7)} (untracked files preserved)`
                    : 'Kept working directory files untouched',
                highlightArea: 'working',
              },
            ],
          },
        }
      );
    },
  });

  commandRegistry.register({
    name: 'revert',
    category: 'undo',
    support: 'full',
    summary: 'Create a new commit that reverses the changes of an existing commit',
    syntax: 'git revert <commit> | --continue | --abort',
    docsUrl: 'https://git-scm.com/docs/git-revert',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);

      if (cmd.flags.abort) {
        if (!repo.revertState) return errResult(universe, ['error: no revert in progress']);
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        const headHash = resolveHeadCommitHash(nextRepo)!;
        nextRepo.index = treeToIndexMap(nextRepo, headHash);
        nextRepo.workingTree = treeToWorkingTree(nextRepo, headHash);
        nextRepo.revertState = null;
        return okResult(next, ['Revert aborted.']);
      }

      if (cmd.flags.continue) {
        if (!repo.revertState) return errResult(universe, ['error: no revert in progress']);
        if (repo.revertState.conflicts.length > 0) {
          return errResult(universe, ['error: Resolve conflicts and run `git add` before `git revert --continue`.']);
        }
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        next.clock += 1;
        const msg = nextRepo.revertState!.message;
        const res = createCommitFromIndex(nextRepo, msg, next.clock);
        nextRepo.revertState = null;
        return okResult(next, [`[${getHeadBranchName(nextRepo) || 'HEAD'} ${res.commit?.hash.slice(0, 7)}] ${msg}`]);
      }

      const targetExpr = cmd.args[0];
      if (!targetExpr) return errResult(universe, ['usage: git revert <commit>']);

      const targetHash = resolveRevision(repo, targetExpr);
      if (!targetHash) return errResult(universe, [`fatal: bad revision '${targetExpr}'`], 128);

      const targetCommit = repo.objects[targetHash];
      if (!targetCommit || targetCommit.type !== 'commit') {
        return errResult(universe, [`fatal: ${targetExpr} is not a commit`], 128);
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      next.clock += 1;

      const headHash = resolveHeadCommitHash(nextRepo);
      if (!headHash) return errResult(universe, ['fatal: no HEAD commit']);

      const parentHash = targetCommit.parents[0] ?? null;
      const msg = `Revert "${targetCommit.message.split('\n')[0]}"`;

      // Reverse-apply: base = targetCommit, ours = HEAD, theirs = parentHash (or empty tree for root commit)
      const { conflicts } = performThreeWayMergeIntoRepo(
        nextRepo,
        targetHash,
        headHash,
        parentHash,
        'HEAD',
        parentHash ? `parent of ${targetHash.slice(0, 7)}` : 'empty tree'
      );

      if (conflicts.length > 0) {
        nextRepo.revertState = {
          targetHash,
          message: msg,
          conflicts,
        };
        return {
          exitCode: 1,
          stdout: [
            ...conflicts.map((c) => `CONFLICT (content): could not revert cleanly in ${c}`),
            'Resolve conflicts, stage with `git add`, then run `git revert --continue` (or `git commit`).',
          ],
          stderr: [],
          universe: next,
        };
      }

      const res = createCommitFromIndex(nextRepo, msg, next.clock);
      if (!res.commit) return errResult(universe, [res.error || 'Revert failed']);

      const branch = getHeadBranchName(nextRepo) || 'HEAD';
      return okResult(next, [`[${branch} ${res.commit.hash.slice(0, 7)}] ${msg}`], {
        visualEvent: {
          operation: 'revert',
          summary: `Created revert commit ${res.commit.hash.slice(0, 7)} reversing ${targetHash.slice(0, 7)}`,
          createdCommits: [res.commit.hash],
          steps: [
            {
              title: 'Compute inverse diff',
              detail: `Calculated opposite patch of commit ${targetHash.slice(0, 7)}`,
              highlightArea: 'working',
            },
            {
              title: 'Record safe new commit',
              detail: `Created ${res.commit.hash.slice(0, 7)} without rewriting shared history`,
              highlightArea: 'repository',
            },
          ],
        },
      });
    },
  });

  commandRegistry.register({
    name: 'clean',
    category: 'undo',
    support: 'full',
    summary: 'Remove untracked files from the working tree',
    syntax: 'git clean [-n|-f] [-d]',
    docsUrl: 'https://git-scm.com/docs/git-clean',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const dryRun = Boolean(cmd.flags.n || cmd.flags['dry-run']);
      const force = Boolean(cmd.flags.f || cmd.flags.force);

      if (!dryRun && !force) {
        return errResult(universe, ['fatal: clean.requireForce defaults to true and neither -i, -n, nor -f given; refusing to clean'], 128);
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      const untracked = Object.keys(nextRepo.workingTree).filter((p) => !nextRepo.index[p]);

      if (dryRun) {
        return okResult(next, untracked.map((p) => `Would remove ${p}`));
      }

      for (const p of untracked) {
        delete nextRepo.workingTree[p];
      }
      if (cmd.flags.d) {
        nextRepo.emptyDirs = [];
      }

      return okResult(next, untracked.map((p) => `Removing ${p}`), {
        visualEvent: {
          operation: 'clean',
          summary: `Removed ${untracked.length} untracked file(s)`,
          affectedFiles: untracked,
          steps: [
            {
              title: 'Delete untracked files',
              detail: untracked.length ? untracked.join(', ') : 'Nothing to clean',
              highlightArea: 'working',
            },
          ],
        },
      });
    },
  });
}
