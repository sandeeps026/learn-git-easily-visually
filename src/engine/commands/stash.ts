import { computeFileDiff, formatUnifiedDiff, threeWayMergeText } from '../diff';
import { notAGitRepoError } from '../errors';
import { createBlob, readTreeFlat, treeToIndexMap, treeToWorkingTree } from '../objects';
import { commandRegistry } from '../registry';
import {
  cloneUniverse,
  computeStatus,
  getActiveRepo,
  getHeadBranchName,
  resolveHeadCommitHash,
} from '../repo';
import { normalizePath } from '../vfs';
import { errResult, okResult } from './setup';
import type { StashEntry } from '../types';

function parseStashIndex(arg?: string): number {
  if (!arg) return 0;
  const m = arg.match(/^stash@\{(\d+)\}$/);
  if (m) return parseInt(m[1], 10);
  const n = parseInt(arg, 10);
  return Number.isNaN(n) ? 0 : n;
}

export function registerStashCommands(): void {
  commandRegistry.register({
    name: 'stash',
    category: 'stash',
    support: 'full',
    summary: 'Stash the changes in a dirty working directory away',
    syntax: 'git stash [push [-m <msg>] [-u] [-- <file>...]|list|show|apply|pop|drop|clear|branch <name>]',
    docsUrl: 'https://git-scm.com/docs/git-stash',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);

      const sub = cmd.args[0] && !cmd.args[0].startsWith('stash@') && !repo.workingTree[normalizePath(cmd.args[0], universe.cwd)]
        ? cmd.args[0]
        : 'push';

      if (sub === 'list') {
        const lines = repo.stashes.map(
          (s, i) => `stash@{${i}}: WIP on ${s.branch}: ${s.baseCommit.slice(0, 7)} ${s.message}`
        );
        return okResult(universe, lines);
      }

      if (sub === 'show') {
        const idx = parseStashIndex(cmd.args[1]);
        const s = repo.stashes[idx];
        if (!s) return errResult(universe, [`error: stash@{${idx}} is not a valid reference`]);
        const baseWT = treeToWorkingTree(repo, s.baseCommit);
        const lines: string[] = [];
        const paths = new Set([...Object.keys(baseWT), ...Object.keys(s.workingTreeSnapshot)]);
        for (const p of Array.from(paths).sort()) {
          const d = computeFileDiff(p, baseWT[p], s.workingTreeSnapshot[p]);
          if (d) {
            if (cmd.flags.p || cmd.flags.patch) {
              lines.push(...formatUnifiedDiff(d));
            } else {
              lines.push(` ${p} | +${d.additions} -${d.deletions}`);
            }
          }
        }
        return okResult(universe, lines);
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      next.clock += 1;

      if (sub === 'clear') {
        nextRepo.stashes = [];
        return okResult(next, []);
      }

      if (sub === 'drop') {
        const idx = parseStashIndex(cmd.args[1]);
        if (!nextRepo.stashes[idx]) {
          return errResult(universe, [`error: stash@{${idx}} is not a valid reference`]);
        }
        const dropped = nextRepo.stashes.splice(idx, 1)[0];
        nextRepo.stashes.forEach((s, i) => (s.index = i));
        return okResult(next, [`Dropped stash@{${idx}} (${dropped.id.slice(0, 7)})`]);
      }

      if (sub === 'apply' || sub === 'pop') {
        const idx = parseStashIndex(cmd.args[1]);
        const s = nextRepo.stashes[idx];
        if (!s) return errResult(universe, [`error: No stash entries found.`]);

        const baseFiles = treeToWorkingTree(nextRepo, s.baseCommit);
        const headHash = resolveHeadCommitHash(nextRepo);
        const headFiles = headHash ? readTreeFlat(nextRepo, headHash) : {};
        const conflicts: string[] = [];

        const allStashPaths = new Set([
          ...Object.keys(s.workingTreeSnapshot),
          ...Object.keys(baseFiles),
        ]);

        for (const p of allStashPaths) {
          const baseText = baseFiles[p];
          const stashText = s.workingTreeSnapshot[p];
          if (baseText === stashText) continue; // Stash didn't modify this file

          const curText = nextRepo.workingTree[p];
          if (curText === undefined && stashText !== undefined && baseText === undefined) {
            nextRepo.workingTree[p] = stashText;
            continue;
          }
          if (curText === baseText) {
            if (stashText !== undefined) nextRepo.workingTree[p] = stashText;
            else delete nextRepo.workingTree[p];
            continue;
          }

          // Three-way merge between stash base, current working tree, and stashed text
          const merged = threeWayMergeText(
            baseText ?? '',
            curText ?? '',
            stashText ?? '',
            'Updated upstream',
            'Stashed changes'
          );
          nextRepo.workingTree[p] = merged.merged;
          if (merged.hasConflict) {
            conflicts.push(p);
            const curBlob = createBlob(curText ?? '');
            const stashBlob = createBlob(stashText ?? '');
            nextRepo.objects[curBlob.hash] = curBlob;
            nextRepo.objects[stashBlob.hash] = stashBlob;
            nextRepo.index[p] = [
              ...(headFiles[p] ? [{ path: p, hash: headFiles[p].hash, mode: headFiles[p].mode, stage: 1 as const }] : []),
              { path: p, hash: curBlob.hash, mode: '100644', stage: 2 },
              { path: p, hash: stashBlob.hash, mode: '100644', stage: 3 },
            ];
          }
        }

        if (conflicts.length > 0) {
          return {
            exitCode: 1,
            stdout: [
              ...conflicts.map((c) => `CONFLICT (content): Merge conflict in ${c}`),
              `The stash entry is kept in case you need it again.`,
            ],
            stderr: [],
            universe: next,
          };
        }

        if (cmd.flags.index) {
          nextRepo.index = JSON.parse(JSON.stringify(s.indexSnapshot));
        }

        if (sub === 'pop') {
          nextRepo.stashes.splice(idx, 1);
          nextRepo.stashes.forEach((st, i) => (st.index = i));
        }

        return okResult(
          next,
          [
            `Applied stash@{${idx}} onto working tree.${sub === 'pop' ? ` Dropped stash@{${idx}}.` : ''}`,
          ],
          {
            visualEvent: {
              operation: 'stash',
              summary: `${sub === 'pop' ? 'Popped' : 'Applied'} stash@{${idx}}`,
              steps: [
                {
                  title: 'Restore stashed edits',
                  detail: 'Merged saved working directory changes cleanly',
                  highlightArea: 'working',
                },
              ],
            },
          }
        );
      }

      if (sub === 'branch') {
        const branchName = cmd.args[1];
        if (!branchName) return errResult(universe, ['fatal: branch name required'], 128);
        const idx = parseStashIndex(cmd.args[2]);
        const s = nextRepo.stashes[idx];
        if (!s) return errResult(universe, [`error: stash@{${idx}} not found`]);
        nextRepo.refs.heads[branchName] = s.baseCommit;
        nextRepo.HEAD = { type: 'symbolic', ref: `refs/heads/${branchName}` };
        nextRepo.index = treeToIndexMap(nextRepo, s.baseCommit);
        nextRepo.workingTree = JSON.parse(JSON.stringify(s.workingTreeSnapshot));
        nextRepo.stashes.splice(idx, 1);
        return okResult(next, [`Switched to a new branch '${branchName}' and applied stash@{${idx}}.`]);
      }

      // Default: stash push / save (optionally scoped to pathspecs after `--` or args)
      const pathArgs = sub === 'push' ? cmd.args.slice(cmd.args[0] === 'push' ? 1 : 0) : [];
      const scopedPaths = new Set(pathArgs.map((a) => normalizePath(a, universe.cwd)));

      const status = computeStatus(nextRepo).filter(
        (s) =>
          !s.ignored &&
          (scopedPaths.size === 0 || scopedPaths.has(s.path)) &&
          (s.staged || (s.unstaged && s.unstaged !== '?') || cmd.flags.u || cmd.flags['include-untracked'])
      );
      if (status.length === 0) {
        return okResult(universe, ['No local changes to save']);
      }

      const headHash = resolveHeadCommitHash(nextRepo);
      if (!headHash) return errResult(universe, ['fatal: You do not have the initial commit yet'], 128);

      const branch = getHeadBranchName(nextRepo) || 'detached';
      const customMsg =
        typeof cmd.flags.m === 'string'
          ? cmd.flags.m
          : sub === 'save' && cmd.args[1]
            ? cmd.args.slice(1).join(' ')
            : 'work in progress';

      const baseWT = treeToWorkingTree(nextRepo, headHash);
      const snapshotWT =
        scopedPaths.size > 0
          ? {
              ...baseWT,
              ...Object.fromEntries(
                Array.from(scopedPaths)
                  .filter((p) => nextRepo.workingTree[p] !== undefined)
                  .map((p) => [p, nextRepo.workingTree[p]])
              ),
            }
          : JSON.parse(JSON.stringify(nextRepo.workingTree));

      const entry: StashEntry = {
        id: `stash-${next.clock}-${nextRepo.stashes.length}`,
        index: 0,
        branch,
        baseCommit: headHash,
        message: customMsg,
        indexSnapshot: JSON.parse(JSON.stringify(nextRepo.index)),
        workingTreeSnapshot: snapshotWT,
        timestamp: next.clock,
      };

      nextRepo.stashes.unshift(entry);
      nextRepo.stashes.forEach((s, i) => (s.index = i));

      // Reset index and tracked (or scoped) working tree files to HEAD
      if (scopedPaths.size > 0) {
        const headIdx = treeToIndexMap(nextRepo, headHash);
        for (const p of scopedPaths) {
          if (headIdx[p]) nextRepo.index[p] = headIdx[p];
          else delete nextRepo.index[p];
          if (baseWT[p] !== undefined) nextRepo.workingTree[p] = baseWT[p];
          else delete nextRepo.workingTree[p];
        }
      } else {
        nextRepo.index = treeToIndexMap(nextRepo, headHash);
        const cleanWT = treeToWorkingTree(nextRepo, headHash);
        if (!cmd.flags.u && !cmd.flags['include-untracked']) {
          for (const [p, content] of Object.entries(nextRepo.workingTree)) {
            if (!cleanWT[p] && !entry.indexSnapshot[p]) {
              cleanWT[p] = content;
            }
          }
        }
        nextRepo.workingTree = cleanWT;
      }

      return okResult(next, [`Saved working directory and index state On ${branch}: ${customMsg}`], {
        visualEvent: {
          operation: 'stash',
          summary: `Stashed local changes (${customMsg})`,
          steps: [
            {
              title: 'Save dirty state to stash stack',
              detail: `Created stash@{0} on ${branch}`,
              highlightArea: 'staging',
            },
            {
              title: 'Clean working tree',
              detail: `Restored working directory & index to ${headHash.slice(0, 7)}`,
              highlightArea: 'working',
            },
          ],
        },
      });
    },
  });
}
