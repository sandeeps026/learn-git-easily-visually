import { notAGitRepoError, noUpstreamError } from '../errors';
import { commandRegistry } from '../registry';
import {
  appendReflog,
  cloneUniverse,
  createEmptyRepo,
  getActiveRepo,
  getCommitAncestors,
  getHeadBranchName,
  isAncestor,
  resolveHeadCommitHash,
} from '../repo';
import { executeMerge } from './merging';
import { errResult, okResult } from './setup';
import type { RepositoryState } from '../types';

function copyReachableObjects(src: RepositoryState, dst: RepositoryState, startHashes: string[]): number {
  const queue = [...startHashes];
  const seen = new Set<string>();
  let copied = 0;

  while (queue.length > 0) {
    const h = queue.shift()!;
    if (seen.has(h)) continue;
    seen.add(h);
    const obj = src.objects[h];
    if (!obj) continue;
    if (!dst.objects[h]) {
      dst.objects[h] = JSON.parse(JSON.stringify(obj));
      copied++;
    }
    if (obj.type === 'commit') {
      queue.push(obj.tree, ...obj.parents);
    } else if (obj.type === 'tree') {
      for (const entry of Object.values(obj.entries)) {
        queue.push(entry.hash);
      }
    } else if (obj.type === 'tag') {
      queue.push(obj.object);
    }
  }
  return copied;
}

export function registerRemoteCommands(): void {
  commandRegistry.register({
    name: 'remote',
    category: 'remotes',
    support: 'full',
    summary: 'Manage set of tracked remote repositories',
    syntax: 'git remote [-v] | add <name> <url> | remove <name> | rename <old> <new>',
    docsUrl: 'https://git-scm.com/docs/git-remote',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }

      const sub = cmd.args[0];
      if (!sub) {
        const lines: string[] = [];
        for (const r of Object.values(repo.remotes)) {
          if (cmd.flags.v) {
            lines.push(`${r.name}\t${r.url} (fetch)`);
            lines.push(`${r.name}\t${r.url} (push)`);
          } else {
            lines.push(r.name);
          }
        }
        return okResult(universe, lines);
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);

      if (sub === 'add') {
        const name = cmd.args[1];
        const url = cmd.args[2];
        if (!name || !url) return errResult(universe, ['usage: git remote add <name> <url>']);
        if (nextRepo.remotes[name]) {
          return errResult(universe, [`error: remote ${name} already exists.`], 3);
        }
        // Match existing repo in universe or create a bare simulated remote
        let targetRepo = Object.values(next.repos).find(
          (r) => r.id === name || r.name === name || r.id === url || url.includes(r.name)
        );
        if (!targetRepo) {
          targetRepo = createEmptyRepo(`remote-${name}`, name, true);
          targetRepo.bare = true;
          next.repos[targetRepo.id] = targetRepo;
        }
        nextRepo.remotes[name] = { name, url, repoId: targetRepo.id };
        return okResult(next, []);
      }

      if (sub === 'remove' || sub === 'rm') {
        const name = cmd.args[1];
        if (!name || !nextRepo.remotes[name]) {
          return errResult(universe, [`error: No such remote: '${name}'`]);
        }
        delete nextRepo.remotes[name];
        delete nextRepo.refs.remotes[name];
        return okResult(next, []);
      }

      if (sub === 'rename') {
        const oldName = cmd.args[1];
        const newName = cmd.args[2];
        if (!oldName || !newName || !nextRepo.remotes[oldName]) {
          return errResult(universe, [`error: No such remote: '${oldName}'`]);
        }
        const rem = nextRepo.remotes[oldName];
        delete nextRepo.remotes[oldName];
        nextRepo.remotes[newName] = { ...rem, name: newName };
        if (nextRepo.refs.remotes[oldName]) {
          nextRepo.refs.remotes[newName] = nextRepo.refs.remotes[oldName];
          delete nextRepo.refs.remotes[oldName];
        }
        return okResult(next, []);
      }

      return errResult(universe, [`error: Unknown subcommand: ${sub}`]);
    },
  });

  commandRegistry.register({
    name: 'fetch',
    category: 'remotes',
    support: 'full',
    summary: 'Download objects and refs from a remote repository',
    syntax: 'git fetch [<remote>] [--prune]',
    docsUrl: 'https://git-scm.com/docs/git-fetch',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);

      const remoteName = cmd.args[0] || 'origin';
      const remoteCfg = repo.remotes[remoteName];
      if (!remoteCfg) {
        return errResult(universe, [`fatal: '${remoteName}' does not appear to be a git repository`], 128);
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      const remoteRepo = next.repos[remoteCfg.repoId];
      if (!remoteRepo) {
        return errResult(universe, [`fatal: remote repository '${remoteCfg.repoId}' not found`], 128);
      }

      const hashes = Object.values(remoteRepo.refs.heads);
      const copied = copyReachableObjects(remoteRepo, nextRepo, hashes);

      nextRepo.refs.remotes[remoteName] = nextRepo.refs.remotes[remoteName] ?? {};
      const lines: string[] = [];
      for (const [br, hash] of Object.entries(remoteRepo.refs.heads)) {
        const old = nextRepo.refs.remotes[remoteName][br];
        if (old !== hash) {
          lines.push(`   ${old ? old.slice(0, 7) + '..' : '[new branch] '}${hash.slice(0, 7)}  ${br} -> ${remoteName}/${br}`);
        }
        nextRepo.refs.remotes[remoteName][br] = hash;
      }

      if (cmd.flags.prune || cmd.flags.p) {
        for (const br of Object.keys(nextRepo.refs.remotes[remoteName])) {
          if (!remoteRepo.refs.heads[br]) {
            delete nextRepo.refs.remotes[remoteName][br];
            lines.push(` - [deleted]         (none) -> ${remoteName}/${br}`);
          }
        }
      }

      for (const [tag, tTarget] of Object.entries(remoteRepo.refs.tags)) {
        copyReachableObjects(remoteRepo, nextRepo, [tTarget]);
        nextRepo.refs.tags[tag] = tTarget;
      }

      return okResult(
        next,
        lines.length > 0 ? [`From ${remoteCfg.url}`, ...lines] : [`Fetched ${copied} object(s); remote tracking branches up to date.`],
        {
          visualEvent: {
            operation: 'fetch',
            summary: `Fetched updates from '${remoteName}' into remote-tracking refs`,
            steps: [
              {
                title: 'Download missing commits',
                detail: `Transferred ${copied} object(s) from ${remoteName}`,
                highlightArea: 'remote',
              },
              {
                title: `Update ${remoteName}/* pointers`,
                detail: 'Updated remote-tracking branches without touching your local branches or working tree',
                highlightArea: 'repository',
              },
            ],
          },
        }
      );
    },
  });

  commandRegistry.register({
    name: 'pull',
    category: 'remotes',
    support: 'full',
    summary: 'Fetch from and integrate with another repository or a local branch',
    syntax: 'git pull [--rebase] [<remote> [<branch>]]',
    docsUrl: 'https://git-scm.com/docs/git-pull',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const curBranch = getHeadBranchName(repo);
      if (!curBranch) return errResult(universe, ['You are not currently on a branch.']);

      const upstream = repo.upstreams[curBranch];
      const remoteName = cmd.args[0] || upstream?.remote || 'origin';
      const remoteBranch = cmd.args[1] || upstream?.branch || curBranch;

      const fetchCmd = commandRegistry.get('fetch')!;
      const fetched = fetchCmd.handler!(universe, { ...cmd, args: [remoteName], flags: {} });
      if (fetched.exitCode !== 0) return fetched;

      const trackingRef = `${remoteName}/${remoteBranch}`;
      if (cmd.flags.rebase || cmd.flags.r) {
        const rebaseCmd = commandRegistry.get('rebase')!;
        return rebaseCmd.handler!(fetched.universe, { ...cmd, args: [trackingRef], flags: {} });
      }

      const merged = executeMerge(fetched.universe, trackingRef, {});
      if (merged.visualEvent) {
        merged.visualEvent.operation = 'pull';
        merged.visualEvent.summary = `Pulled (fetch + merge) '${trackingRef}' into '${curBranch}'`;
      }
      return {
        ...merged,
        stdout: [...fetched.stdout, ...merged.stdout],
      };
    },
  });

  commandRegistry.register({
    name: 'push',
    category: 'remotes',
    support: 'full',
    summary: 'Update remote refs along with associated objects',
    syntax: 'git push [-u] [--force|--force-with-lease] [--tags] [<remote> [<branch>]]',
    docsUrl: 'https://git-scm.com/docs/git-push',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);

      const curBranch = getHeadBranchName(repo);
      if (!curBranch && !cmd.args[1] && !cmd.flags.tags) {
        return errResult(universe, ['fatal: You are not currently on a branch.'], 128);
      }

      const upstream = curBranch ? repo.upstreams[curBranch] : undefined;
      const remoteName = cmd.args[0] || upstream?.remote || (repo.remotes.origin ? 'origin' : '');
      const branchName = cmd.args[1] || curBranch || '';

      if (!cmd.args[0] && !upstream && !cmd.flags.tags) {
        const err = noUpstreamError(curBranch || 'HEAD', Boolean(repo.remotes.origin));
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }

      const remoteCfg = repo.remotes[remoteName];
      if (!remoteCfg) {
        return errResult(universe, [`fatal: '${remoteName}' does not appear to be a git repository`], 128);
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      const remoteRepo = next.repos[remoteCfg.repoId];
      if (!remoteRepo) {
        return errResult(universe, [`fatal: remote '${remoteCfg.repoId}' does not exist`], 128);
      }

      if (cmd.flags.tags) {
        const tagHashes = Object.values(nextRepo.refs.tags);
        copyReachableObjects(nextRepo, remoteRepo, tagHashes);
        remoteRepo.refs.tags = { ...remoteRepo.refs.tags, ...nextRepo.refs.tags };
        if (!cmd.args[0] && !cmd.args[1]) {
          return okResult(next, [`To ${remoteCfg.url}`, ' * [new tags] pushed']);
        }
      }

      // Handle `git push <remote> --delete <branch>` or `git push <remote> :<branch>`
      const deleteTarget = cmd.flags.delete || cmd.flags.d
        ? cmd.args[1]
        : cmd.args[1]?.startsWith(':')
          ? cmd.args[1].slice(1)
          : undefined;
      if (deleteTarget) {
        if (!remoteRepo.refs.heads[deleteTarget]) {
          return errResult(universe, [`error: unable to delete '${deleteTarget}': remote ref does not exist`]);
        }
        delete remoteRepo.refs.heads[deleteTarget];
        if (nextRepo.refs.remotes[remoteName]) {
          delete nextRepo.refs.remotes[remoteName][deleteTarget];
        }
        return okResult(next, [`To ${remoteCfg.url}`, ` - [deleted]         ${deleteTarget}`], {
          visualEvent: {
            operation: 'push',
            summary: `Deleted remote branch '${remoteName}/${deleteTarget}'`,
            movedRefs: [{ ref: `${remoteName}/${deleteTarget}` }],
            steps: [
              {
                title: 'Delete remote branch',
                detail: `Removed '${deleteTarget}' from '${remoteName}'`,
                highlightArea: 'remote',
              },
            ],
          },
        });
      }

      const localHash = nextRepo.refs.heads[branchName] || resolveHeadCommitHash(nextRepo);
      if (!localHash) {
        return errResult(universe, [`error: src refspec ${branchName} does not match any`]);
      }

      const remoteOldHash = remoteRepo.refs.heads[branchName];
      const force = Boolean(cmd.flags.force || cmd.flags.f);
      const forceWithLease = Boolean(cmd.flags['force-with-lease']);

      if (remoteOldHash && remoteOldHash !== localHash) {
        const isFastForward = isAncestor(nextRepo, remoteOldHash, localHash);
        if (!isFastForward) {
          if (forceWithLease) {
            const expectedRemote = nextRepo.refs.remotes[remoteName]?.[branchName];
            if (expectedRemote !== remoteOldHash) {
              return errResult(
                universe,
                [
                  `! [rejected]        ${branchName} -> ${branchName} (stale info)`,
                  'error: failed to push some refs — remote changed since your last fetch!',
                ],
                1,
                {
                  educational: {
                    title: '--force-with-lease Prevented Overwriting Teammate Work',
                    whatHappened: 'The remote branch moved since you last fetched, so --force-with-lease aborted.',
                    whyItHappened: 'Unlike blind --force, --force-with-lease checks your remote-tracking pointer first.',
                    suggestedCommand: 'git fetch origin',
                    suggestedEffect: 'Inspect the new remote commits before deciding how to integrate.',
                  },
                }
              );
            }
          } else if (!force) {
            return errResult(
              universe,
              [
                `To ${remoteCfg.url}`,
                ` ! [rejected]        ${branchName} -> ${branchName} (non-fast-forward)`,
                'error: failed to push some refs',
                'hint: Updates were rejected because the tip of your current branch is behind',
                'hint: its remote counterpart. Integrate the remote changes (e.g. git pull) before pushing.',
              ],
              1,
              {
                educational: {
                  title: 'Push Rejected (Non-Fast-Forward)',
                  whatHappened: `Remote '${remoteName}/${branchName}' has commits your local branch doesn't have.`,
                  whyItHappened: 'Git rejects pushes that would erase commits on the remote.',
                  suggestedCommand: `git pull --rebase ${remoteName} ${branchName}`,
                  suggestedEffect: 'Fetches remote commits and replays your local commits on top so you can push cleanly.',
                },
              }
            );
          }
        }
      }

      const copied = copyReachableObjects(nextRepo, remoteRepo, [localHash]);
      remoteRepo.refs.heads[branchName] = localHash;
      if (remoteRepo.HEAD.type === 'symbolic' && !remoteRepo.refs.heads[remoteRepo.HEAD.ref.replace('refs/heads/', '')]) {
        remoteRepo.HEAD = { type: 'symbolic', ref: `refs/heads/${branchName}` };
      }

      nextRepo.refs.remotes[remoteName] = nextRepo.refs.remotes[remoteName] ?? {};
      nextRepo.refs.remotes[remoteName][branchName] = localHash;
      if (cmd.flags.u || cmd.flags['set-upstream']) {
        nextRepo.upstreams[branchName] = { remote: remoteName, branch: branchName };
      }
      appendReflog(remoteRepo, {
        ref: `refs/heads/${branchName}`,
        oldHash: remoteOldHash ?? '0000000000000000000000000000000000000000',
        newHash: localHash,
        action: 'push',
        message: `pushed by ${nextRepo.config['user.name']}`,
        timestamp: next.clock + 1,
      });

      void getCommitAncestors;
      return okResult(
        next,
        [
          `Enumerating objects: ${copied}, done.`,
          `To ${remoteCfg.url}`,
          `   ${remoteOldHash ? remoteOldHash.slice(0, 7) + '..' : '[new branch] '}${localHash.slice(0, 7)}  ${branchName} -> ${branchName}`,
          ...(cmd.flags.u || cmd.flags['set-upstream']
            ? [`branch '${branchName}' set up to track '${remoteName}/${branchName}'.`]
            : []),
        ],
        {
          visualEvent: {
            operation: 'push',
            summary: `Pushed '${branchName}' to '${remoteName}/${branchName}'`,
            movedRefs: [{ ref: `${remoteName}/${branchName}`, from: remoteOldHash, to: localHash }],
            steps: [
              {
                title: 'Upload objects',
                detail: `Sent ${copied} new object(s) to ${remoteName}`,
                highlightArea: 'remote',
              },
              {
                title: 'Update remote branch',
                detail: `Advanced ${remoteName}/${branchName} to ${localHash.slice(0, 7)}`,
                highlightArea: 'remote',
              },
            ],
          },
        }
      );
    },
  });
}
