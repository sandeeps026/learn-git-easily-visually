import { notAGitRepoError } from '../errors';
import { readTreeFlat, treeToIndexMap, treeToWorkingTree, writeTreeFromFiles } from '../objects';
import { commandRegistry } from '../registry';
import {
  appendReflog,
  cloneUniverse,
  createCommitFromIndex,
  findMergeBase,
  getActiveRepo,
  getHeadBranchName,
  isAncestor,
  listCommitsReachable,
  makeSignature,
  resolveHeadCommitHash,
  resolveRevision,
} from '../repo';
import { createCommitObject } from '../objects';
import { performThreeWayMergeIntoRepo } from './merging';
import { errResult, okResult } from './setup';
import type { RebaseTodoItem, SimulationUniverse } from '../types';

function stepRebase(universe: SimulationUniverse): ReturnType<typeof okResult> {
  const next = cloneUniverse(universe);
  const repo = getActiveRepo(next);
  const state = repo.rebaseState;
  if (!state) return okResult(next, ['Nothing to rebase.']);

  const replayedHashes: string[] = [];

  while (state.currentIndex < state.todo.length) {
    const item = state.todo[state.currentIndex];
    if (item.action === 'drop') {
      state.currentIndex++;
      continue;
    }

    const srcCommit = repo.objects[item.hash];
    if (!srcCommit || srcCommit.type !== 'commit') {
      state.currentIndex++;
      continue;
    }

    next.clock += 1;
    const curHead = resolveHeadCommitHash(repo)!;
    const baseHash = srcCommit.parents[0] ?? null;

    const { conflicts } = performThreeWayMergeIntoRepo(
      repo,
      baseHash,
      curHead,
      srcCommit.hash,
      'HEAD',
      `${srcCommit.hash.slice(0, 7)} (${srcCommit.message.split('\n')[0]})`
    );

    if (conflicts.length > 0) {
      state.conflicts = conflicts;
      state.currentCommitHash = srcCommit.hash;
      return {
        exitCode: 1,
        stdout: [
          ...conflicts.map((c) => `CONFLICT (content): Merge conflict in ${c}`),
          `error: could not apply ${srcCommit.hash.slice(0, 7)}... ${srcCommit.message}`,
          'hint: Resolve all conflicts manually, mark them as resolved with',
          'hint: "git add <path>", then run "git rebase --continue".',
        ],
        stderr: [],
        universe: next,
      };
    }

    if ((item.action === 'squash' || item.action === 'fixup') && (state.currentIndex === 0 || curHead === state.ontoHash)) {
      return errResult(universe, [`fatal: cannot '${item.action}' without a previous commit`], 128);
    }

    if ((item.action === 'squash' || item.action === 'fixup') && curHead !== state.ontoHash) {
      // Combine with previous commit
      const prevCommit = repo.objects[curHead];
      if (prevCommit && prevCommit.type === 'commit') {
        const combinedMsg =
          item.action === 'fixup'
            ? prevCommit.message
            : `${prevCommit.message}\n\n${item.message || srcCommit.message}`;
        const files: Record<string, { hash: string; mode: '100644' | '100755' }> = {};
        for (const [p, entries] of Object.entries(repo.index)) {
          if (entries[0]) files[p] = { hash: entries[0].hash, mode: entries[0].mode };
        }
        const treeHash = writeTreeFromFiles(repo.objects, files);
        const sig = makeSignature(repo, next.clock);
        const squashed = createCommitObject({
          tree: treeHash,
          parents: prevCommit.parents,
          author: prevCommit.author,
          committer: sig,
          message: combinedMsg,
        });
        repo.objects[squashed.hash] = squashed;
        repo.HEAD = { type: 'detached', hash: squashed.hash };
        replayedHashes.push(squashed.hash);
        state.currentIndex++;
        continue;
      }
    }

    const message = item.action === 'reword' ? item.message : srcCommit.message;
    const res = createCommitFromIndex(repo, message, next.clock);
    if (res.commit) replayedHashes.push(res.commit.hash);

    state.currentIndex++;
    if (item.action === 'edit') {
      state.pausedForEdit = true;
      return okResult(
        next,
        [
          `Stopped at ${srcCommit.hash.slice(0, 7)}... ${srcCommit.message}`,
          'You can amend the commit now, with `git commit --amend`.',
          'Once you are satisfied with your changes, run `git rebase --continue`.',
        ]
      );
    }
  }

  // Finish rebase: point original branch to detached HEAD
  const finalHash = resolveHeadCommitHash(repo)!;
  if (state.originalBranch) {
    repo.refs.heads[state.originalBranch] = finalHash;
    repo.HEAD = { type: 'symbolic', ref: `refs/heads/${state.originalBranch}` };
    appendReflog(repo, {
      ref: `refs/heads/${state.originalBranch}`,
      oldHash: state.originalHash,
      newHash: finalHash,
      action: 'rebase (finish)',
      message: `returning to refs/heads/${state.originalBranch}`,
      timestamp: next.clock,
    });
  }
  appendReflog(repo, {
    ref: 'HEAD',
    oldHash: state.originalHash,
    newHash: finalHash,
    action: 'rebase (finish)',
    message: `onto ${state.ontoHash.slice(0, 7)}`,
    timestamp: next.clock,
  });

  const ontoLabel = state.ontoLabel;
  const origBranch = state.originalBranch || 'HEAD';
  repo.rebaseState = null;

  return okResult(next, [`Successfully rebased and updated refs/heads/${origBranch}.`], {
    visualEvent: {
      operation: 'rebase',
      summary: `Rebased '${origBranch}' onto '${ontoLabel}' (${replayedHashes.length} commit(s) replayed)`,
      createdCommits: replayedHashes,
      movedRefs: [{ ref: origBranch, from: state.originalHash, to: finalHash }],
      steps: [
        {
          title: `Move base to ${ontoLabel}`,
          detail: `Started replaying commits on top of ${state.ontoHash.slice(0, 7)}`,
          highlightArea: 'repository',
        },
        {
          title: 'Recreate commits with new hashes',
          detail: `Replayed ${replayedHashes.length} commit(s) onto the new base`,
          highlightArea: 'repository',
        },
      ],
    },
  });
}

export function applyInteractiveRebaseTodo(
  universe: SimulationUniverse,
  todo: RebaseTodoItem[]
): ReturnType<typeof okResult> {
  const first = todo[0];
  if (first && (first.action === 'squash' || first.action === 'fixup')) {
    return errResult(universe, [`fatal: cannot '${first.action}' the very first commit in rebase todo`], 128);
  }
  const next = cloneUniverse(universe);
  const repo = getActiveRepo(next);
  if (!repo.rebaseState) return errResult(universe, ['No rebase in progress.']);
  repo.rebaseState.todo = todo;
  return stepRebase(next);
}

export function registerRebaseCommands(): void {
  commandRegistry.register({
    name: 'rebase',
    category: 'rewriting',
    support: 'full',
    summary: 'Reapply commits on top of another base tip (supports -i interactive)',
    syntax: 'git rebase [-i] [--onto <newbase>] <upstream> | --continue | --abort | --skip',
    docsUrl: 'https://git-scm.com/docs/git-rebase',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);

      if (cmd.flags.abort) {
        if (!repo.rebaseState) return errResult(universe, ['fatal: No rebase in progress?'], 128);
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        const origBranch = nextRepo.rebaseState!.originalBranch;
        const origHash = nextRepo.rebaseState!.originalHash;
        if (origBranch) {
          nextRepo.refs.heads[origBranch] = origHash;
          nextRepo.HEAD = { type: 'symbolic', ref: `refs/heads/${origBranch}` };
        } else {
          nextRepo.HEAD = { type: 'detached', hash: origHash };
        }
        nextRepo.index = treeToIndexMap(nextRepo, origHash);
        nextRepo.workingTree = treeToWorkingTree(nextRepo, origHash);
        nextRepo.rebaseState = null;
        return okResult(next, ['Rebase aborted.']);
      }

      if (cmd.flags.continue) {
        if (!repo.rebaseState) return errResult(universe, ['fatal: No rebase in progress?'], 128);
        if (repo.rebaseState.conflicts.length > 0) {
          return errResult(universe, ['error: Resolve all conflicts and stage with git add before continuing.'], 128);
        }
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        next.clock += 1;
        if (nextRepo.rebaseState!.pausedForEdit) {
          nextRepo.rebaseState!.pausedForEdit = false;
        } else if (nextRepo.rebaseState!.currentCommitHash) {
          const st = nextRepo.rebaseState!;
          const commitHash = st.currentCommitHash!;
          const item = st.todo[st.currentIndex];
          const orig = nextRepo.objects[commitHash];
          const origMsg = orig && orig.type === 'commit' ? orig.message : 'Rebased commit';
          const curHead = resolveHeadCommitHash(nextRepo)!;

          if (item && (item.action === 'squash' || item.action === 'fixup') && curHead !== st.ontoHash) {
            const prevCommit = nextRepo.objects[curHead];
            if (prevCommit && prevCommit.type === 'commit') {
              const combinedMsg =
                item.action === 'fixup'
                  ? prevCommit.message
                  : `${prevCommit.message}\n\n${item.message || origMsg}`;
              const files: Record<string, { hash: string; mode: '100644' | '100755' }> = {};
              for (const [p, entries] of Object.entries(nextRepo.index)) {
                if (entries[0]) files[p] = { hash: entries[0].hash, mode: entries[0].mode };
              }
              const treeHash = writeTreeFromFiles(nextRepo.objects, files);
              const sig = makeSignature(nextRepo, next.clock);
              const squashed = createCommitObject({
                tree: treeHash,
                parents: prevCommit.parents,
                author: prevCommit.author,
                committer: sig,
                message: combinedMsg,
              });
              nextRepo.objects[squashed.hash] = squashed;
              nextRepo.HEAD = { type: 'detached', hash: squashed.hash };
            }
          } else {
            const msg = item?.action === 'reword' ? item.message : origMsg;
            createCommitFromIndex(nextRepo, msg, next.clock);
          }
          st.currentIndex++;
          st.currentCommitHash = null;
        }
        return stepRebase(next);
      }

      if (cmd.flags.skip) {
        if (!repo.rebaseState) return errResult(universe, ['fatal: No rebase in progress?'], 128);
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        const headHash = resolveHeadCommitHash(nextRepo)!;
        nextRepo.index = treeToIndexMap(nextRepo, headHash);
        nextRepo.workingTree = treeToWorkingTree(nextRepo, headHash);
        nextRepo.rebaseState!.conflicts = [];
        nextRepo.rebaseState!.currentIndex++;
        return stepRebase(next);
      }

      const upstreamExpr = cmd.args[0];
      if (!upstreamExpr) return errResult(universe, ['fatal: specify upstream branch or commit'], 128);

      const upstreamHash = resolveRevision(repo, upstreamExpr);
      const ontoExpr = typeof cmd.flags.onto === 'string' ? cmd.flags.onto : upstreamExpr;
      const ontoHash = resolveRevision(repo, ontoExpr);
      const headHash = resolveHeadCommitHash(repo);
      if (!upstreamHash || !ontoHash || !headHash) {
        return errResult(universe, [`fatal: invalid upstream '${upstreamExpr}'`], 128);
      }

      if (!cmd.flags.i && !cmd.flags.interactive && isAncestor(repo, upstreamHash, headHash)) {
        return okResult(universe, [`Current branch ${getHeadBranchName(repo) || 'HEAD'} is up to date.`]);
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      next.clock += 1;
      const origBranch = getHeadBranchName(nextRepo);

      // Collect non-merge commits reachable from HEAD but not from upstreamHash
      const mergeBase = findMergeBase(nextRepo, headHash, upstreamHash);
      const upstreamCommits = new Set(listCommitsReachable(nextRepo, [upstreamHash]).map((c) => c.hash));
      const headChain = listCommitsReachable(nextRepo, [headHash])
        .filter((c) => c.parents.length <= 1 && !upstreamCommits.has(c.hash) && c.hash !== mergeBase)
        .reverse();

      const todo: RebaseTodoItem[] = headChain.map((c) => ({
        action: 'pick',
        hash: c.hash,
        message: c.message.split('\n')[0],
      }));

      // Detach HEAD onto ontoHash
      nextRepo.HEAD = { type: 'detached', hash: ontoHash };
      nextRepo.index = treeToIndexMap(nextRepo, ontoHash);
      nextRepo.workingTree = treeToWorkingTree(nextRepo, ontoHash);

      nextRepo.rebaseState = {
        ontoHash,
        ontoLabel: ontoExpr,
        originalBranch: origBranch,
        originalHash: headHash,
        todo,
        currentIndex: 0,
        currentCommitHash: null,
        conflicts: [],
        interactive: Boolean(cmd.flags.i || cmd.flags.interactive),
      };

      if (cmd.flags.i || cmd.flags.interactive) {
        return okResult(next, ['Opening interactive rebase todo editor...'], {
          interactivePrompt: {
            type: 'rebase-todo',
            payload: { todo, onto: ontoExpr, branch: origBranch },
          },
        });
      }

      return stepRebase(next);
    },
  });

  commandRegistry.register({
    name: 'cherry-pick',
    category: 'rewriting',
    support: 'full',
    summary: 'Apply the changes introduced by some existing commits',
    syntax: 'git cherry-pick <commit>... | --continue | --abort',
    docsUrl: 'https://git-scm.com/docs/git-cherry-pick',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);

      if (cmd.flags.abort) {
        if (!repo.cherryPickState) return errResult(universe, ['error: no cherry-pick in progress']);
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        const headHash = resolveHeadCommitHash(nextRepo)!;
        nextRepo.index = treeToIndexMap(nextRepo, headHash);
        nextRepo.workingTree = treeToWorkingTree(nextRepo, headHash);
        nextRepo.cherryPickState = null;
        return okResult(next, ['Cherry-pick aborted.']);
      }

      if (cmd.flags.continue) {
        if (!repo.cherryPickState) return errResult(universe, ['error: no cherry-pick in progress']);
        if (repo.cherryPickState.conflicts.length > 0) {
          return errResult(universe, ['error: resolve conflicts and git add before --continue']);
        }
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        next.clock += 1;
        const cp = nextRepo.cherryPickState!;
        const srcHash = cp.sourceHashes[cp.currentIndex];
        const src = nextRepo.objects[srcHash];
        const msg = src && src.type === 'commit' ? src.message : 'Cherry-pick commit';
        const res = createCommitFromIndex(nextRepo, msg, next.clock);
        const output = [
          `[${getHeadBranchName(nextRepo) || 'HEAD'} ${res.commit?.hash.slice(0, 7)}] ${msg.split('\n')[0]}`,
        ];

        // Continue remaining queued cherry-pick commits if any
        for (let idx = cp.currentIndex + 1; idx < cp.sourceHashes.length; idx++) {
          const remHash = cp.sourceHashes[idx];
          const remCommit = nextRepo.objects[remHash];
          if (!remCommit || remCommit.type !== 'commit') continue;
          next.clock += 1;
          const headH = resolveHeadCommitHash(nextRepo)!;
          const { conflicts } = performThreeWayMergeIntoRepo(
            nextRepo,
            remCommit.parents[0] ?? null,
            headH,
            remHash,
            'HEAD',
            remHash.slice(0, 7)
          );
          if (conflicts.length > 0) {
            cp.currentIndex = idx;
            cp.conflicts = conflicts;
            return {
              exitCode: 1,
              stdout: [
                ...output,
                ...conflicts.map((c) => `CONFLICT (content): Merge conflict in ${c}`),
                'Resolve conflicts, run `git add`, then `git cherry-pick --continue`.',
              ],
              stderr: [],
              universe: next,
            };
          }
          const r2 = createCommitFromIndex(nextRepo, remCommit.message, next.clock);
          if (r2.commit) {
            output.push(
              `[${getHeadBranchName(nextRepo) || 'HEAD'} ${r2.commit.hash.slice(0, 7)}] ${remCommit.message.split('\n')[0]}`
            );
          }
        }

        nextRepo.cherryPickState = null;
        return okResult(next, output);
      }

      if (cmd.args.length === 0) return errResult(universe, ['usage: git cherry-pick <commit>...']);

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      const resolvedHashes: string[] = [];
      for (const expr of cmd.args) {
        const h = resolveRevision(nextRepo, expr);
        if (!h) return errResult(universe, [`fatal: bad revision '${expr}'`], 128);
        const obj = nextRepo.objects[h];
        if (!obj || obj.type !== 'commit') {
          return errResult(universe, [`fatal: ${expr} is not a commit`], 128);
        }
        resolvedHashes.push(h);
      }

      const created: string[] = [];
      const output: string[] = [];

      for (let i = 0; i < resolvedHashes.length; i++) {
        const srcHash = resolvedHashes[i];
        const srcCommit = nextRepo.objects[srcHash];
        if (!srcCommit || srcCommit.type !== 'commit') continue;

        next.clock += 1;
        const headHash = resolveHeadCommitHash(nextRepo)!;
        const { conflicts } = performThreeWayMergeIntoRepo(
          nextRepo,
          srcCommit.parents[0] ?? null,
          headHash,
          srcHash,
          'HEAD',
          srcHash.slice(0, 7)
        );

        if (conflicts.length > 0) {
          nextRepo.cherryPickState = {
            sourceHashes: resolvedHashes,
            currentIndex: i,
            conflicts,
          };
          return {
            exitCode: 1,
            stdout: [
              ...output,
              ...conflicts.map((c) => `CONFLICT (content): Merge conflict in ${c}`),
              'Resolve conflicts, run `git add`, then `git cherry-pick --continue`.',
            ],
            stderr: [],
            universe: next,
          };
        }

        const res = createCommitFromIndex(nextRepo, srcCommit.message, next.clock);
        if (res.commit) {
          created.push(res.commit.hash);
          output.push(
            `[${getHeadBranchName(nextRepo) || 'HEAD'} ${res.commit.hash.slice(0, 7)}] ${srcCommit.message.split('\n')[0]}`
          );
        }
      }

      void readTreeFlat;
      return okResult(next, output, {
        visualEvent: {
          operation: 'cherry-pick',
          summary: `Cherry-picked ${created.length} commit(s) onto ${getHeadBranchName(nextRepo) || 'HEAD'}`,
          createdCommits: created,
          steps: [
            {
              title: 'Extract commit patch',
              detail: `Copied changes introduced by ${cmd.args.join(', ')}`,
              highlightArea: 'working',
            },
            {
              title: 'Create new commit on HEAD',
              detail: `Applied patch as new commit ${created.map((h) => h.slice(0, 7)).join(', ')}`,
              highlightArea: 'repository',
            },
          ],
        },
      });
    },
  });
}
