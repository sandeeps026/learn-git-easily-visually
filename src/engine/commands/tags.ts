import { notAGitRepoError } from '../errors';
import { createTagObject } from '../objects';
import { commandRegistry } from '../registry';
import {
  cloneUniverse,
  getActiveRepo,
  makeSignature,
  resolveHeadCommitHash,
  resolveRevision,
} from '../repo';
import { errResult, okResult } from './setup';

export function registerTagCommands(): void {
  commandRegistry.register({
    name: 'tag',
    category: 'tags',
    support: 'full',
    summary: 'Create, list, or delete lightweight and annotated tags',
    syntax: 'git tag [-a <tag> -m <msg>] [-d <tag>] [<tagname> [<commit>]]',
    docsUrl: 'https://git-scm.com/docs/git-tag',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);

      if (cmd.flags.d) {
        const tagName = typeof cmd.flags.d === 'string' ? cmd.flags.d : cmd.args[0];
        if (!tagName || !repo.refs.tags[tagName]) {
          return errResult(universe, [`error: tag '${tagName}' not found.`]);
        }
        const next = cloneUniverse(universe);
        const nextRepo = getActiveRepo(next);
        const old = nextRepo.refs.tags[tagName];
        delete nextRepo.refs.tags[tagName];
        return okResult(next, [`Deleted tag '${tagName}' (was ${old.slice(0, 7)})`]);
      }

      const tagName =
        typeof cmd.flags.a === 'string'
          ? cmd.flags.a
          : cmd.args[0];

      if (!tagName) {
        return okResult(universe, Object.keys(repo.refs.tags).sort());
      }

      if (repo.refs.tags[tagName] && !cmd.flags.f) {
        return errResult(universe, [`fatal: tag '${tagName}' already exists`], 128);
      }

      const targetArg = typeof cmd.flags.a === 'string' ? cmd.args[0] : cmd.args[1];
      const targetHash = targetArg
        ? resolveRevision(repo, targetArg)
        : resolveHeadCommitHash(repo);

      if (!targetHash) {
        return errResult(universe, [`fatal: Failed to resolve '${targetArg || 'HEAD'}' as a valid ref.`], 128);
      }

      const next = cloneUniverse(universe);
      const nextRepo = getActiveRepo(next);
      next.clock += 1;

      if (cmd.flags.a || cmd.flags.m) {
        const msg = typeof cmd.flags.m === 'string' ? cmd.flags.m : `Tag ${tagName}`;
        const tagObj = createTagObject({
          object: targetHash,
          objectType: 'commit',
          tag: tagName,
          tagger: makeSignature(nextRepo, next.clock),
          message: msg,
        });
        nextRepo.objects[tagObj.hash] = tagObj;
        nextRepo.refs.tags[tagName] = tagObj.hash;
      } else {
        nextRepo.refs.tags[tagName] = targetHash;
      }

      return okResult(next, [], {
        visualEvent: {
          operation: 'tag',
          summary: `Created tag '${tagName}' at ${targetHash.slice(0, 7)}`,
          movedRefs: [{ ref: `tag:${tagName}`, to: targetHash }],
          steps: [
            {
              title: 'Attach tag reference',
              detail: `Created refs/tags/${tagName} pointing to ${targetHash.slice(0, 7)}`,
              highlightArea: 'repository',
            },
          ],
        },
      });
    },
  });
}
