import { computeFileDiff, formatUnifiedDiff } from '../diff';
import {
  mergeConflictExplanation,
  notAGitRepoError,
  nothingToCommitError,
} from '../errors';
import { createBlob, createCommitObject, readTreeFlat, writeTreeFromFiles } from '../objects';
import { commandRegistry } from '../registry';
import {
  appendReflog,
  cloneUniverse,
  computeStatus,
  createCommitFromIndex,
  getActiveRepo,
  getBranchAheadBehind,
  getHeadBranchName,
  makeSignature,
  resolveHeadCommitHash,
  resolveRevision,
  stageFilesToIndex,
} from '../repo';
import { isIgnoredPath, normalizePath, parseGitignore } from '../vfs';
import { errResult, okResult } from './setup';
import type { RepositoryState } from '../types';

function requireRepo(repo: RepositoryState): boolean {
  return repo.initialized;
}

export function registerWorkflowCommands(): void {
  commandRegistry.register({
    name: 'status',
    category: 'workflow',
    support: 'full',
    summary: 'Show the working tree, staging area, and branch status',
    syntax: 'git status [-s|--short]',
    docsUrl: 'https://git-scm.com/docs/git-status',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!requireRepo(repo)) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }

      const status = computeStatus(repo);
      const shortMode = Boolean(cmd.flags.s || cmd.flags.short);

      if (shortMode) {
        const lines = status
          .filter((s) => !s.ignored)
          .map((s) => `${s.staged ?? (s.unstaged === '?' ? '?' : ' ')}${s.unstaged ?? ' '} ${s.path}`);
        return okResult(universe, lines);
      }

      const lines: string[] = [];
      const branch = getHeadBranchName(repo);
      if (branch) {
        lines.push(`On branch ${branch}`);
        const tracking = getBranchAheadBehind(repo, branch);
        if (tracking) {
          if (tracking.ahead === 0 && tracking.behind === 0) {
            lines.push(`Your branch is up to date with '${tracking.upstream}'.`);
          } else if (tracking.ahead > 0 && tracking.behind === 0) {
            lines.push(
              `Your branch is ahead of '${tracking.upstream}' by ${tracking.ahead} commit(s).`
            );
          } else if (tracking.behind > 0 && tracking.ahead === 0) {
            lines.push(
              `Your branch is behind '${tracking.upstream}' by ${tracking.behind} commit(s), and can be fast-forwarded.`
            );
          } else {
            lines.push(
              `Your branch and '${tracking.upstream}' have diverged (${tracking.ahead} ahead, ${tracking.behind} behind).`
            );
          }
        }
      } else if (repo.HEAD.type === 'detached') {
        lines.push(`HEAD detached at ${repo.HEAD.hash.slice(0, 7)}`);
      }

      if (!resolveHeadCommitHash(repo)) {
        lines.push('', 'No commits yet');
      }

      if (repo.mergeState) {
        if (repo.mergeState.conflicts.length > 0) {
          lines.push('You have unmerged paths.', '  (fix conflicts and run "git commit")');
        } else {
          lines.push('All conflicts fixed but you are still merging.', '  (use "git commit" to conclude merge)');
        }
      }
      if (repo.rebaseState) {
        lines.push(`interactive rebase in progress; onto ${repo.rebaseState.ontoHash.slice(0, 7)}`);
      }

      const unmerged = status.filter((s) => s.staged === 'U' || s.unstaged === 'U');
      const staged = status.filter((s) => s.staged && s.staged !== 'U');
      const unstaged = status.filter((s) => s.unstaged && s.unstaged !== '?' && s.unstaged !== 'U');
      const untracked = status.filter((s) => s.unstaged === '?' && !s.ignored);

      if (unmerged.length > 0) {
        lines.push('', 'Unmerged paths:', '  (use "git add <file>..." to mark resolution)');
        for (const s of unmerged) lines.push(`\tboth modified:   ${s.path}`);
      }

      if (staged.length > 0) {
        lines.push('', 'Changes to be committed:', '  (use "git restore --staged <file>..." to unstage)');
        const labels = { A: 'new file', M: 'modified', D: 'deleted', R: 'renamed', U: 'unmerged' };
        for (const s of staged) {
          lines.push(`\t${(labels[s.staged!] + ':').padEnd(12)} ${s.path}`);
        }
      }

      if (unstaged.length > 0) {
        lines.push('', 'Changes not staged for commit:', '  (use "git add <file>..." to update what will be committed)');
        for (const s of unstaged) {
          lines.push(`\t${(s.unstaged === 'D' ? 'deleted:' : 'modified:').padEnd(12)} ${s.path}`);
        }
      }

      if (untracked.length > 0) {
        lines.push('', 'Untracked files:', '  (use "git add <file>..." to include in what will be committed)');
        for (const s of untracked) lines.push(`\t${s.path}`);
      }

      if (unmerged.length === 0 && staged.length === 0 && unstaged.length === 0 && untracked.length === 0) {
        lines.push('', 'nothing to commit, working tree clean');
      }

      return okResult(universe, lines);
    },
  });

  commandRegistry.register({
    name: 'add',
    category: 'workflow',
    support: 'full',
    summary: 'Add file contents to the staging area (index)',
    syntax: 'git add <pathspec>... | . | -A | -p',
    docsUrl: 'https://git-scm.com/docs/git-add',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!requireRepo(repo)) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }

      if (cmd.flags.p || cmd.flags.patch) {
        const status = computeStatus(repo).filter((s) => s.unstaged && s.unstaged !== '?');
        if (status.length === 0) {
          return okResult(universe, ['No changes.']);
        }
        return okResult(universe, ['Opening interactive patch staging...'], {
          interactivePrompt: {
            type: 'add-patch',
            payload: { files: status.map((s) => s.path) },
          },
        });
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      const ignorePatterns = parseGitignore(nextRepo.workingTree);
      const force = Boolean(cmd.flags.f || cmd.flags.force);

      let targets: string[] = [];
      if (cmd.flags.A || cmd.flags.all) {
        const allPaths = new Set([
          ...Object.keys(nextRepo.workingTree),
          ...Object.keys(nextRepo.index),
        ]);
        targets = Array.from(allPaths).filter(
          (p) => force || nextRepo.index[p] || !isIgnoredPath(p, ignorePatterns)
        );
      } else if (cmd.args.includes('.')) {
        const cwdNorm = normalizePath('.', universe.cwd);
        const prefix = cwdNorm ? `${cwdNorm}/` : '';
        const allPaths = new Set([
          ...Object.keys(nextRepo.workingTree),
          ...Object.keys(nextRepo.index),
        ]);
        targets = Array.from(allPaths).filter(
          (p) =>
            (!prefix || p.startsWith(prefix)) &&
            (force || nextRepo.index[p] || !isIgnoredPath(p, ignorePatterns))
        );
      } else if (cmd.flags.u || cmd.flags.update) {
        targets = Object.keys(nextRepo.index);
      } else {
        if (cmd.args.length === 0) {
          return errResult(universe, ['Nothing specified, nothing added.', 'hint: Maybe you wanted to say \'git add .\'?']);
        }
        for (const arg of cmd.args) {
          const norm = normalizePath(arg, universe.cwd);
          const prefix = norm ? `${norm}/` : '';
          const matched = Array.from(
            new Set([...Object.keys(nextRepo.workingTree), ...Object.keys(nextRepo.index)])
          ).filter((p) => p === norm || (prefix && p.startsWith(prefix)));

          if (matched.length === 0) {
            return errResult(
              universe,
              [`fatal: pathspec '${arg}' did not match any files`]
            );
          }
          for (const m of matched) {
            if (!force && !nextRepo.index[m] && isIgnoredPath(m, ignorePatterns)) {
              return errResult(universe, [
                `The following paths are ignored by one of your .gitignore files:`,
                m,
                'hint: Use -f if you really want to add them.',
              ]);
            }
            targets.push(m);
          }
        }
      }

      const staged = stageFilesToIndex(nextRepo, targets);
      if (nextRepo.mergeState) {
        nextRepo.mergeState.conflicts = nextRepo.mergeState.conflicts.filter(
          (c) => !staged.includes(c)
        );
      }
      if (nextRepo.rebaseState) {
        nextRepo.rebaseState.conflicts = nextRepo.rebaseState.conflicts.filter(
          (c) => !staged.includes(c)
        );
      }
      if (nextRepo.cherryPickState) {
        nextRepo.cherryPickState.conflicts = nextRepo.cherryPickState.conflicts.filter(
          (c) => !staged.includes(c)
        );
      }
      if (nextRepo.revertState) {
        nextRepo.revertState.conflicts = nextRepo.revertState.conflicts.filter(
          (c) => !staged.includes(c)
        );
      }

      return okResult(next, [], {
        visualEvent: {
          operation: 'add',
          summary: `Staged ${staged.length} file(s) into the index`,
          affectedFiles: staged,
          steps: [
            {
              title: 'Hash file contents',
              detail: `Created blob object(s) for ${staged.join(', ') || 'changes'}`,
              highlightArea: 'working',
            },
            {
              title: 'Update staging index',
              detail: 'Updated .git/index entries ready for the next commit',
              highlightArea: 'staging',
            },
          ],
        },
      });
    },
  });

  commandRegistry.register({
    name: 'commit',
    category: 'workflow',
    support: 'full',
    summary: 'Record changes to the repository as a new commit',
    syntax: 'git commit [-m <msg>] [-a] [--amend] [--no-edit]',
    docsUrl: 'https://git-scm.com/docs/git-commit',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!requireRepo(repo)) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      next.clock += 1;

      if (cmd.flags.a || cmd.flags.all) {
        const tracked = Object.keys(nextRepo.index);
        stageFilesToIndex(nextRepo, tracked);
      }

      if (nextRepo.mergeState && nextRepo.mergeState.conflicts.length > 0) {
        return errResult(
          universe,
          [
            'error: Committing is not possible because you have unmerged files.',
            'hint: Fix them up in the work tree, and then use \'git add <file>\'',
          ],
          128,
          { educational: mergeConflictExplanation(nextRepo.mergeState.conflicts) }
        );
      }

      const amend = Boolean(cmd.flags.amend);
      const headHash = resolveHeadCommitHash(nextRepo);

      let message =
        typeof cmd.flags.m === 'string'
          ? cmd.flags.m
          : nextRepo.mergeState?.message ?? nextRepo.revertState?.message ?? '';

      if (amend && !message) {
        if (!headHash) {
          return errResult(universe, ['fatal: You have nothing to amend.'], 128);
        }
        const prev = nextRepo.objects[headHash];
        if (prev && prev.type === 'commit') {
          message = prev.message;
        }
      }

      if (!message) {
        return errResult(
          universe,
          ['error: Please supply a commit message with -m "<message>".'],
          1,
          {
            educational: {
              title: 'Commit Message Required',
              whatHappened: 'git commit needs a message describing the snapshot.',
              whyItHappened: 'In an interactive browser terminal without a full external text editor, pass -m "your message".',
              suggestedCommand: 'git commit -m "Describe your change"',
            },
          }
        );
      }

      if (amend) {
        if (!headHash) {
          return errResult(universe, ['fatal: Cannot amend when there are no commits yet.'], 128);
        }
        const oldCommit = nextRepo.objects[headHash];
        if (!oldCommit || oldCommit.type !== 'commit') {
          return errResult(universe, ['fatal: HEAD does not point to a commit.'], 128);
        }
        const files: Record<string, { hash: string; mode: '100644' | '100755' }> = {};
        for (const [path, entries] of Object.entries(nextRepo.index)) {
          if (entries.some((e) => e.stage !== 0)) {
            return errResult(universe, ['Cannot amend while unresolved conflicts exist in index.']);
          }
          if (entries[0]) files[path] = { hash: entries[0].hash, mode: entries[0].mode };
        }
        const treeHash = writeTreeFromFiles(nextRepo.objects, files);
        const sig = makeSignature(nextRepo, next.clock);
        const amended = createCommitObject({
          tree: treeHash,
          parents: [...oldCommit.parents],
          author: oldCommit.author,
          committer: sig,
          message,
        });
        nextRepo.objects[amended.hash] = amended;

        const branch = getHeadBranchName(nextRepo);
        if (branch) {
          nextRepo.refs.heads[branch] = amended.hash;
          appendReflog(nextRepo, {
            ref: `refs/heads/${branch}`,
            oldHash: headHash,
            newHash: amended.hash,
            action: 'commit (amend)',
            message: amended.message.split('\n')[0],
            timestamp: next.clock,
          });
        } else {
          nextRepo.HEAD = { type: 'detached', hash: amended.hash };
        }
        appendReflog(nextRepo, {
          ref: 'HEAD',
          oldHash: headHash,
          newHash: amended.hash,
          action: 'commit (amend)',
          message: amended.message.split('\n')[0],
          timestamp: next.clock,
        });

        return okResult(
          next,
          [`[${branch || 'detached HEAD'} ${amended.hash.slice(0, 7)}] ${message}`],
          {
            visualEvent: {
              operation: 'commit',
              summary: `Amended commit ${amended.hash.slice(0, 7)}`,
              createdCommits: [amended.hash],
              movedRefs: [{ ref: branch || 'HEAD', from: headHash, to: amended.hash }],
              steps: [
                {
                  title: 'Build new tree & commit',
                  detail: `Replaced ${headHash.slice(0, 7)} with new commit ${amended.hash.slice(0, 7)}`,
                  highlightArea: 'repository',
                },
              ],
            },
          }
        );
      }

      // Verify there is something to commit unless completing a merge or revert
      const status = computeStatus(nextRepo);
      const hasStaged = status.some((s) => s.staged && s.staged !== 'U');
      const allowEmpty = Boolean(cmd.flags['allow-empty']);
      if (!hasStaged && !nextRepo.mergeState && !nextRepo.revertState && !allowEmpty) {
        const hasUntracked = status.some((s) => s.unstaged === '?');
        const hasUnstaged = status.some((s) => s.unstaged && s.unstaged !== '?');
        const info = nothingToCommitError(hasUntracked, hasUnstaged);
        return {
          exitCode: 1,
          stdout: info.stdout,
          stderr: [],
          universe,
          educational: info.educational,
        };
      }

      const extraParents = nextRepo.mergeState && !nextRepo.mergeState.squash
        ? [nextRepo.mergeState.targetHash]
        : [];
      const res = createCommitFromIndex(nextRepo, message, next.clock, extraParents);
      if (!res.commit) {
        return errResult(universe, [res.error || 'Commit failed']);
      }
      nextRepo.mergeState = null;
      nextRepo.revertState = null;

      const branch = getHeadBranchName(nextRepo);
      const label = branch ? `${branch}` : 'detached HEAD';
      const rootNote = res.commit.parents.length === 0 ? ' (root-commit)' : '';
      return okResult(
        next,
        [`[${label}${rootNote} ${res.commit.hash.slice(0, 7)}] ${message}`],
        {
          visualEvent: {
            operation: 'commit',
            summary: `Created commit ${res.commit.hash.slice(0, 7)}: "${message}"`,
            createdCommits: [res.commit.hash],
            movedRefs: [{ ref: branch || 'HEAD', from: headHash ?? undefined, to: res.commit.hash }],
            steps: [
              {
                title: 'Snapshot staging index',
                detail: 'Converted staged blobs into an immutable Git tree object',
                highlightArea: 'staging',
              },
              {
                title: 'Create commit & advance branch',
                detail: `Created ${res.commit.hash.slice(0, 7)} and moved ${branch || 'HEAD'}`,
                highlightArea: 'repository',
              },
            ],
          },
        }
      );
    },
  });

  commandRegistry.register({
    name: 'diff',
    category: 'workflow',
    support: 'full',
    summary: 'Show changes between commits, staging area, and working tree',
    syntax: 'git diff [--staged|--cached] [<commit> [<commit>]]',
    docsUrl: 'https://git-scm.com/docs/git-diff',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!requireRepo(repo)) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }

      const staged = Boolean(cmd.flags.staged || cmd.flags.cached);
      const output: string[] = [];

      if (cmd.args.length >= 2) {
        const aHash = resolveRevision(repo, cmd.args[0]);
        const bHash = resolveRevision(repo, cmd.args[1]);
        if (!aHash || !bHash) {
          return errResult(universe, ['fatal: bad revision']);
        }
        const aFiles = readTreeFlat(repo, aHash);
        const bFiles = readTreeFlat(repo, bHash);
        const paths = new Set([...Object.keys(aFiles), ...Object.keys(bFiles)]);
        for (const p of Array.from(paths).sort()) {
          const d = computeFileDiff(p, aFiles[p]?.content, bFiles[p]?.content);
          if (d) output.push(...formatUnifiedDiff(d));
        }
        return okResult(universe, output);
      }

      if (cmd.args.length === 1 && !staged) {
        const targetHash = resolveRevision(repo, cmd.args[0]);
        if (!targetHash) return errResult(universe, [`fatal: bad revision '${cmd.args[0]}'`]);
        const tFiles = readTreeFlat(repo, targetHash);
        const paths = new Set([...Object.keys(tFiles), ...Object.keys(repo.workingTree)]);
        for (const p of Array.from(paths).sort()) {
          const d = computeFileDiff(p, tFiles[p]?.content, repo.workingTree[p]);
          if (d) output.push(...formatUnifiedDiff(d));
        }
        return okResult(universe, output);
      }

      if (staged) {
        const headHash = resolveHeadCommitHash(repo);
        const headFiles = headHash ? readTreeFlat(repo, headHash) : {};
        const paths = new Set([...Object.keys(headFiles), ...Object.keys(repo.index)]);
        for (const p of Array.from(paths).sort()) {
          const idxEntry = repo.index[p]?.[0];
          const idxObj = idxEntry ? repo.objects[idxEntry.hash] : undefined;
          const idxContent = idxObj && idxObj.type === 'blob' ? idxObj.content : undefined;
          const d = computeFileDiff(p, headFiles[p]?.content, idxContent);
          if (d) output.push(...formatUnifiedDiff(d));
        }
      } else {
        const paths = new Set([...Object.keys(repo.index)]);
        for (const p of Array.from(paths).sort()) {
          const idxEntry = repo.index[p]?.[0];
          if (!idxEntry) continue;
          const idxObj = repo.objects[idxEntry.hash];
          const idxContent = idxObj && idxObj.type === 'blob' ? idxObj.content : '';
          const d = computeFileDiff(p, idxContent, repo.workingTree[p]);
          if (d) output.push(...formatUnifiedDiff(d));
        }
      }

      return okResult(universe, output);
    },
  });

  commandRegistry.register({
    name: 'rm',
    category: 'workflow',
    support: 'full',
    summary: 'Remove files from the working tree and from the index',
    syntax: 'git rm [--cached] <file>...',
    docsUrl: 'https://git-scm.com/docs/git-rm',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!requireRepo(repo)) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }
      if (cmd.args.length === 0) return errResult(universe, ['fatal: No pathspec given.']);

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      const cachedOnly = Boolean(cmd.flags.cached);
      const recursive = Boolean(cmd.flags.r);
      const removed: string[] = [];

      for (const arg of cmd.args) {
        const norm = normalizePath(arg, universe.cwd);
        if (nextRepo.index[norm]) {
          delete nextRepo.index[norm];
          if (!cachedOnly) delete nextRepo.workingTree[norm];
          removed.push(norm);
        } else if (recursive) {
          const prefix = norm ? `${norm}/` : '';
          const matched = Object.keys(nextRepo.index).filter((p) => p.startsWith(prefix));
          if (matched.length === 0) {
            return errResult(universe, [`fatal: pathspec '${arg}' did not match any files`], 128);
          }
          for (const m of matched) {
            delete nextRepo.index[m];
            if (!cachedOnly) delete nextRepo.workingTree[m];
            removed.push(m);
          }
        } else {
          return errResult(universe, [`fatal: pathspec '${arg}' did not match any files`], 128);
        }
      }

      return okResult(
        next,
        removed.map((r) => `rm '${r}'`)
      );
    },
  });

  commandRegistry.register({
    name: 'mv',
    category: 'workflow',
    support: 'full',
    summary: 'Move or rename a file in the working tree and staging area',
    syntax: 'git mv <source> <destination>',
    docsUrl: 'https://git-scm.com/docs/git-mv',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!requireRepo(repo)) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }
      if (cmd.args.length < 2) {
        return errResult(universe, ['usage: git mv <source> <destination>']);
      }
      const src = normalizePath(cmd.args[0], universe.cwd);
      let dst = normalizePath(cmd.args[1], universe.cwd);

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      if (nextRepo.workingTree[src] === undefined) {
        return errResult(universe, [`fatal: bad source, source=${src}, destination=${dst}`]);
      }

      const dstIsDir =
        cmd.args[1].endsWith('/') ||
        nextRepo.emptyDirs.includes(dst) ||
        Object.keys(nextRepo.workingTree).some((k) => k.startsWith(`${dst}/`));
      if (dstIsDir) {
        const baseName = src.split('/').pop()!;
        dst = dst ? `${dst}/${baseName}` : baseName;
      }

      const content = nextRepo.workingTree[src];
      delete nextRepo.workingTree[src];
      nextRepo.workingTree[dst] = content;

      if (nextRepo.index[src]) {
        delete nextRepo.index[src];
        const blob = createBlob(content);
        nextRepo.objects[blob.hash] = blob;
        nextRepo.index[dst] = [{ path: dst, hash: blob.hash, mode: '100644', stage: 0 }];
      }

      return okResult(next, []);
    },
  });

  commandRegistry.register({
    name: 'restore',
    category: 'workflow',
    support: 'full',
    summary: 'Restore working tree files or unstage changes',
    syntax: 'git restore [--staged] [--source=<tree>] <path>...',
    docsUrl: 'https://git-scm.com/docs/git-restore',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!requireRepo(repo)) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }
      if (cmd.args.length === 0) {
        return errResult(universe, ['fatal: you must specify path(s) to restore']);
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      const staged = Boolean(cmd.flags.staged || cmd.flags.S);
      const sourceExpr = typeof cmd.flags.source === 'string' ? cmd.flags.source : 'HEAD';
      const sourceHash = resolveRevision(nextRepo, sourceExpr);
      const sourceFiles = sourceHash ? readTreeFlat(nextRepo, sourceHash) : {};
      const restored: string[] = [];

      for (const arg of cmd.args) {
        const targets =
          arg === '.'
            ? Array.from(new Set([...Object.keys(sourceFiles), ...Object.keys(nextRepo.index)]))
            : [normalizePath(arg, universe.cwd)];

        for (const p of targets) {
          if (staged) {
            if (sourceFiles[p]) {
              nextRepo.index[p] = [
                { path: p, hash: sourceFiles[p].hash, mode: sourceFiles[p].mode, stage: 0 },
              ];
            } else {
              delete nextRepo.index[p];
            }
            restored.push(p);
          } else {
            const idx = nextRepo.index[p]?.[0];
            if (typeof cmd.flags.source === 'string') {
              if (sourceFiles[p]) nextRepo.workingTree[p] = sourceFiles[p].content;
              else delete nextRepo.workingTree[p];
            } else if (idx) {
              const obj = nextRepo.objects[idx.hash];
              if (obj && obj.type === 'blob') {
                nextRepo.workingTree[p] = obj.content;
              }
            } else {
              return errResult(universe, [`error: pathspec '${arg}' did not match any file(s) known to git`]);
            }
            restored.push(p);
          }
        }
      }

      // Note: keep reflog consistent; restore doesn't move HEAD
      void appendReflog;
      void makeSignature;
      return okResult(next, [], {
        visualEvent: {
          operation: 'restore',
          summary: staged
            ? `Unstaged ${restored.join(', ')} back to match ${sourceExpr}`
            : `Restored working file(s) ${restored.join(', ')}`,
          affectedFiles: restored,
          steps: [
            {
              title: staged ? 'Reset staging entry' : 'Overwrite working copy',
              detail: staged
                ? `Updated index for ${restored.join(', ')} from ${sourceExpr}`
                : `Restored ${restored.join(', ')} from staging area`,
              highlightArea: staged ? 'staging' : 'working',
            },
          ],
        },
      });
    },
  });
}
