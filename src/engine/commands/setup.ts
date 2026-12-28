import { commandRegistry } from '../registry';
import {
  cloneRepoState,
  cloneUniverse,
  createEmptyRepo,
  getActiveRepo,
  resolveHeadCommitHash,
} from '../repo';
import { treeToIndexMap, treeToWorkingTree } from '../objects';
import type { CommandResult, SimulationUniverse } from '../types';
import type { ParsedCommand } from '../parser';

export function okResult(
  universe: SimulationUniverse,
  stdout: string[] = [],
  extra: Partial<CommandResult> = {}
): CommandResult {
  return { exitCode: 0, stdout, stderr: [], universe, ...extra };
}

export function errResult(
  universe: SimulationUniverse,
  stderr: string[],
  exitCode = 1,
  extra: Partial<CommandResult> = {}
): CommandResult {
  return { exitCode, stdout: [], stderr, universe, ...extra };
}

export function registerSetupCommands(): void {
  commandRegistry.register({
    name: 'init',
    category: 'setup',
    support: 'full',
    summary: 'Create an empty Git repository or reinitialize an existing one',
    syntax: 'git init [-b <branch>]',
    docsUrl: 'https://git-scm.com/docs/git-init',
    handler: (universe, cmd: ParsedCommand) => {
      const next = cloneUniverse(universe);
      const repo = getActiveRepo(next);
      const defaultBranch =
        (typeof cmd.flags.b === 'string' && cmd.flags.b) ||
        (typeof cmd.flags['initial-branch'] === 'string' && cmd.flags['initial-branch']) ||
        repo.config['init.defaultBranch'] ||
        'main';

      if (repo.initialized) {
        return okResult(next, [
          `Reinitialized existing Git repository in /${repo.name}/.git/`,
        ]);
      }

      repo.initialized = true;
      repo.HEAD = { type: 'symbolic', ref: `refs/heads/${defaultBranch}` };
      repo.config['init.defaultBranch'] = defaultBranch;

      return okResult(next, [
        `Initialized empty Git repository in /${repo.name}/.git/`,
      ], {
        visualEvent: {
          operation: 'init',
          summary: `Initialized repository on branch '${defaultBranch}'`,
          steps: [
            {
              title: 'Create .git database',
              detail: `Created object store, refs/heads, and HEAD -> refs/heads/${defaultBranch}`,
              highlightArea: 'repository',
            },
          ],
          movedRefs: [{ ref: 'HEAD', to: `refs/heads/${defaultBranch}` }],
        },
      });
    },
  });

  commandRegistry.register({
    name: 'clone',
    category: 'setup',
    support: 'full',
    summary: 'Clone a simulated remote repository into a new local workspace',
    syntax: 'git clone <remote-url-or-name> [<directory>]',
    docsUrl: 'https://git-scm.com/docs/git-clone',
    handler: (universe, cmd) => {
      const target = cmd.args[0];
      if (!target) {
        return errResult(universe, ['fatal: You must specify a repository to clone.'], 128);
      }

      // Look up a matching simulated remote repository in universe.repos
      const remoteCandidate = Object.values(universe.repos).find(
        (r) =>
          r.id === target ||
          r.name === target ||
          `https://github.com/playground/${r.name}.git` === target ||
          target.endsWith(`/${r.name}.git`) ||
          target.endsWith(`/${r.id}`)
      );

      if (!remoteCandidate) {
        return errResult(
          universe,
          [
            `fatal: repository '${target}' does not exist in this simulation.`,
            `Available simulated remotes: ${Object.keys(universe.repos)
              .filter((k) => k !== universe.activeRepoId)
              .join(', ') || 'origin (none created yet)'}`,
          ],
          128
        );
      }

      const next = cloneUniverse(universe);
      next.clock += 1;
      const clonedName = cmd.args[1] || remoteCandidate.name;
      const newRepo = createEmptyRepo(clonedName, clonedName, true);
      newRepo.objects = JSON.parse(JSON.stringify(remoteCandidate.objects));
      newRepo.remotes = {
        origin: { name: 'origin', url: target, repoId: remoteCandidate.id },
      };

      for (const [br, hash] of Object.entries(remoteCandidate.refs.heads)) {
        newRepo.refs.remotes.origin = newRepo.refs.remotes.origin ?? {};
        newRepo.refs.remotes.origin[br] = hash;
      }
      newRepo.refs.tags = { ...remoteCandidate.refs.tags };

      const defaultBranch =
        remoteCandidate.HEAD.type === 'symbolic'
          ? remoteCandidate.HEAD.ref.replace('refs/heads/', '')
          : Object.keys(remoteCandidate.refs.heads)[0] || 'main';

      if (remoteCandidate.refs.heads[defaultBranch]) {
        const hash = remoteCandidate.refs.heads[defaultBranch];
        newRepo.refs.heads[defaultBranch] = hash;
        newRepo.HEAD = { type: 'symbolic', ref: `refs/heads/${defaultBranch}` };
        newRepo.upstreams[defaultBranch] = { remote: 'origin', branch: defaultBranch };
        newRepo.index = treeToIndexMap(newRepo, hash);
        newRepo.workingTree = treeToWorkingTree(newRepo, hash);
      }

      next.repos[newRepo.id] = newRepo;
      next.activeRepoId = newRepo.id;
      next.cwd = '/';

      const headHash = resolveHeadCommitHash(newRepo);
      return okResult(
        next,
        [
          `Cloning into '${clonedName}'...`,
          `remote: Enumerating objects: ${Object.keys(newRepo.objects).length}, done.`,
          `remote: Total ${Object.keys(newRepo.objects).length}, done.`,
          headHash ? `Checked out '${defaultBranch}' at ${headHash.slice(0, 7)}.` : 'warning: You appear to have cloned an empty repository.',
        ],
        {
          visualEvent: {
            operation: 'fetch',
            summary: `Cloned '${target}' into '${clonedName}'`,
            steps: [
              {
                title: 'Download objects & refs',
                detail: `Copied ${Object.keys(newRepo.objects).length} objects from ${target}`,
                highlightArea: 'remote',
              },
              {
                title: 'Checkout default branch',
                detail: `Set HEAD -> ${defaultBranch} and populated working directory`,
                highlightArea: 'working',
              },
            ],
          },
        }
      );
    },
  });

  commandRegistry.register({
    name: 'config',
    category: 'setup',
    support: 'full',
    summary: 'Get and set repository or user options',
    syntax: 'git config [--list] [<key> [<value>]]',
    docsUrl: 'https://git-scm.com/docs/git-config',
    handler: (universe, cmd) => {
      const next = cloneUniverse(universe);
      const repo = cloneRepoState(getActiveRepo(next));
      next.repos[repo.id] = repo;

      if (cmd.flags.list || cmd.flags.l) {
        const lines = Object.entries(repo.config).map(([k, v]) => `${k}=${v}`);
        return okResult(next, lines);
      }
      const key = cmd.args[0];
      const val = cmd.args[1];
      if (!key) {
        return errResult(universe, ['usage: git config [--list] <name> [<value>]']);
      }
      if (val === undefined) {
        const existing = repo.config[key];
        return existing !== undefined
          ? okResult(next, [existing])
          : errResult(universe, [], 1);
      }
      repo.config[key] = val;
      return okResult(next, []);
    },
  });

  commandRegistry.register({
    name: 'help',
    category: 'setup',
    support: 'full',
    summary: 'Display help information about Git commands',
    syntax: 'git help [<command>]',
    docsUrl: 'https://git-scm.com/docs/git-help',
    handler: (universe, cmd) => {
      const target = cmd.args[0];
      if (target) {
        const def = commandRegistry.get(target);
        if (!def) {
          return errResult(universe, [`git: '${target}' is not a git command. See 'git help'.`]);
        }
        return okResult(universe, [
          `Command: git ${def.name} [${def.support.toUpperCase()} SUPPORT]`,
          `Syntax:  ${def.syntax}`,
          `Summary: ${def.summary}`,
          `Docs:    ${def.docsUrl}`,
        ]);
      }

      const cmds = commandRegistry.listAll();
      const lines = [
        'usage: git <command> [<args>]',
        '',
        'Supported Git commands in Git Playground:',
        ...cmds
          .filter((c) => c.support !== 'unsupported')
          .map((c) => `  ${c.name.padEnd(16)} ${c.summary}`),
        '',
        "Run 'git help <command>' for syntax or open the Reference tab for full documentation.",
      ];
      return okResult(universe, lines);
    },
  });

  commandRegistry.register({
    name: '--version',
    category: 'setup',
    support: 'full',
    summary: 'Print Git simulator version',
    syntax: 'git --version',
    docsUrl: 'https://git-scm.com/',
    handler: (universe) => okResult(universe, ['git version 2.45.0 (Git Playground Simulator)']),
  });
}
