import { parseCommand, splitCommandChain, type ParsedCommand } from './parser';
import { commandRegistry } from './registry';
import { cloneUniverse, getActiveRepo } from './repo';
import { listDirectoryEntries, normalizePath, resolveCwdPath } from './vfs';
import { registerSetupCommands, okResult, errResult } from './commands/setup';
import { registerWorkflowCommands } from './commands/workflow';
import { registerHistoryCommands } from './commands/history';
import { registerBranchingCommands } from './commands/branching';
import { registerMergingCommands } from './commands/merging';
import { registerRemoteCommands } from './commands/remotes';
import { registerUndoCommands } from './commands/undo';
import { registerRebaseCommands } from './commands/rebase';
import { registerStashCommands } from './commands/stash';
import { registerTagCommands } from './commands/tags';
import { registerAdvancedCommands } from './commands/advanced';
import { registerPlumbingCommands } from './commands/plumbing';
import type { CommandResult, SimulationUniverse } from './types';

let initialized = false;
export function ensureCommandsRegistered(): void {
  if (initialized) return;
  initialized = true;
  registerSetupCommands();
  registerWorkflowCommands();
  registerHistoryCommands();
  registerBranchingCommands();
  registerMergingCommands();
  registerRemoteCommands();
  registerUndoCommands();
  registerRebaseCommands();
  registerStashCommands();
  registerTagCommands();
  registerAdvancedCommands();
  registerPlumbingCommands();
}

const SHELL_COMMANDS = ['pwd', 'ls', 'cd', 'mkdir', 'touch', 'echo', 'cat', 'rm', 'clear', 'help'];

function executeShellCommand(universe: SimulationUniverse, cmd: ParsedCommand): CommandResult {
  const next = cloneUniverse(universe);
  const repo = getActiveRepo(next);

  switch (cmd.program) {
    case 'clear':
      return okResult(next, [], { clearTerminal: true });

    case 'pwd':
      return okResult(next, [`/${repo.name}${next.cwd === '/' ? '' : next.cwd}`]);

    case 'ls': {
      const targetDir = cmd.args[0] ? resolveCwdPath(cmd.args[0], next.cwd) : next.cwd;
      const entries = listDirectoryEntries(repo, targetDir);
      const showHidden = Boolean(cmd.flags.a || cmd.flags.la || cmd.flags.al);
      const filtered = showHidden ? entries : entries.filter((e) => !e.name.startsWith('.'));
      if (showHidden) {
        filtered.unshift({ name: '.git', type: 'dir', fullPath: '.git' });
      }
      if (cmd.flags.l || cmd.flags.la || cmd.flags.al) {
        return okResult(
          next,
          filtered.map((e) =>
            e.type === 'dir'
              ? `drwxr-xr-x  ${e.name}/`
              : `-rw-r--r--  ${String(repo.workingTree[e.fullPath]?.length ?? 0).padStart(5)}  ${e.name}`
          )
        );
      }
      return okResult(next, [filtered.map((e) => (e.type === 'dir' ? `${e.name}/` : e.name)).join('  ')].filter(Boolean));
    }

    case 'cd': {
      const dest = cmd.args[0];
      if (!dest || dest === '~' || dest === '/') {
        next.cwd = '/';
        return okResult(next, []);
      }
      const resolved = resolveCwdPath(dest, next.cwd);
      const norm = resolved.replace(/^\/+/, '');
      const existsAsDir =
        resolved === '/' ||
        repo.emptyDirs.some((d) => d === norm || d.startsWith(`${norm}/`)) ||
        Object.keys(repo.workingTree).some((f) => f.startsWith(`${norm}/`));
      if (!existsAsDir) {
        return errResult(universe, [`cd: ${dest}: No such directory`]);
      }
      next.cwd = resolved;
      return okResult(next, []);
    }

    case 'mkdir': {
      if (cmd.args.length === 0) return errResult(universe, ['mkdir: missing operand']);
      for (const arg of cmd.args) {
        const norm = normalizePath(arg, next.cwd);
        if (norm && !repo.emptyDirs.includes(norm)) {
          repo.emptyDirs.push(norm);
        }
      }
      return okResult(next, []);
    }

    case 'touch': {
      if (cmd.args.length === 0) return errResult(universe, ['touch: missing file operand']);
      const created: string[] = [];
      for (const arg of cmd.args) {
        const norm = normalizePath(arg, next.cwd);
        if (!norm) return errResult(universe, [`touch: cannot touch '${arg}': Invalid path`]);
        const isDir =
          repo.emptyDirs.includes(norm) ||
          Object.keys(repo.workingTree).some((k) => k.startsWith(`${norm}/`));
        if (isDir) return errResult(universe, [`touch: cannot touch '${arg}': Is a directory`]);
        if (repo.workingTree[norm] === undefined) {
          repo.workingTree[norm] = '';
          created.push(norm);
        }
      }
      return okResult(
        next,
        created.length > 0 ? [`Created file(s): ${created.join(', ')}`] : []
      );
    }

    case 'echo': {
      let text = cmd.args.join(' ');
      if (cmd.flags.e) {
        text = text.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
      }
      const noNewline = Boolean(cmd.flags.n);
      if (cmd.redirect) {
        const target = normalizePath(cmd.redirect.target, next.cwd);
        if (!target) {
          return errResult(universe, [`bash: ${cmd.redirect.target}: Invalid file path`]);
        }
        const isDir =
          repo.emptyDirs.includes(target) ||
          Object.keys(repo.workingTree).some((k) => k.startsWith(`${target}/`));
        if (isDir) {
          return errResult(universe, [`bash: ${cmd.redirect.target}: Is a directory`]);
        }
        const payload = noNewline ? text : `${text}\n`;
        if (cmd.redirect.mode === '>>' && repo.workingTree[target] !== undefined) {
          repo.workingTree[target] = repo.workingTree[target] + payload;
        } else {
          repo.workingTree[target] = payload;
        }
        return okResult(next, []);
      }
      return okResult(next, text.split('\n'));
    }

    case 'cat': {
      if (cmd.args.length === 0) return errResult(universe, ['cat: missing file operand']);
      const lines: string[] = [];
      for (const arg of cmd.args) {
        const norm = normalizePath(arg, next.cwd);
        if (repo.workingTree[norm] === undefined) {
          return errResult(universe, [`cat: ${arg}: No such file or directory`]);
        }
        const fileLines = repo.workingTree[norm].split('\n');
        if (fileLines.length > 0 && fileLines[fileLines.length - 1] === '') fileLines.pop();
        lines.push(...fileLines);
      }
      return okResult(next, lines);
    }

    case 'rm': {
      const targets = cmd.args;
      if (targets.length === 0) return errResult(universe, ['rm: missing operand']);
      for (const arg of targets) {
        const norm = normalizePath(arg, next.cwd);
        if (repo.workingTree[norm] !== undefined) {
          delete repo.workingTree[norm];
        } else if (cmd.flags.r || cmd.flags.rf || cmd.flags.R) {
          const prefix = `${norm}/`;
          for (const k of Object.keys(repo.workingTree)) {
            if (k.startsWith(prefix)) delete repo.workingTree[k];
          }
          repo.emptyDirs = repo.emptyDirs.filter((d) => d !== norm && !d.startsWith(prefix));
        } else {
          return errResult(universe, [`rm: cannot remove '${arg}': No such file or directory`]);
        }
      }
      return okResult(next, []);
    }

    case 'help':
      return okResult(next, [
        'Simulated Shell Commands: ' + SHELL_COMMANDS.join(', '),
        'Git Commands: type `git help` to list all supported Git commands.',
      ]);

    default:
      return errResult(universe, [`${cmd.program}: command not found`], 127);
  }
}

export function executeSingleCommand(universe: SimulationUniverse, raw: string): CommandResult {
  ensureCommandsRegistered();
  const parsed = parseCommand(raw);
  if (!parsed) {
    return okResult(universe, []);
  }
  if (parsed.parseError) {
    return errResult(universe, [parsed.parseError], 2);
  }

  if (SHELL_COMMANDS.includes(parsed.program)) {
    return executeShellCommand(universe, parsed);
  }

  if (parsed.program !== 'git') {
    return errResult(
      universe,
      [
        `bash: ${parsed.program}: command not found in virtual sandbox.`,
        `Available simulated shell commands: ${SHELL_COMMANDS.join(', ')}`,
        `For version control, start commands with 'git' (e.g., git status).`,
      ],
      127
    );
  }

  if (!parsed.subcommand) {
    return commandRegistry.get('help')!.handler!(universe, parsed);
  }

  const def = commandRegistry.get(parsed.subcommand);
  if (!def || !def.handler) {
    return errResult(
      universe,
      [
        `git: '${parsed.subcommand}' is not a git command. See 'git help'.`,
      ],
      1,
      {
        educational: {
          title: `Unknown Git Subcommand: '${parsed.subcommand}'`,
          whatHappened: `Git does not recognize '${parsed.subcommand}'.`,
          whyItHappened: 'Check for typos or run `git help` to inspect supported commands.',
          suggestedCommand: 'git help',
        },
      }
    );
  }

  return def.handler(universe, parsed);
}

export function executeCommand(universe: SimulationUniverse, input: string): CommandResult {
  const chain = splitCommandChain(input);
  if (chain.length === 0) {
    return okResult(universe, []);
  }

  let curUniverse = universe;
  const allStdout: string[] = [];
  const allStderr: string[] = [];
  let lastResult: CommandResult = okResult(universe, []);

  for (const item of chain) {
    const res = executeSingleCommand(curUniverse, item.segment);
    curUniverse = res.universe;
    allStdout.push(...res.stdout);
    allStderr.push(...res.stderr);
    lastResult = res;

    if (item.op === '&&' && res.exitCode !== 0) {
      break;
    }
  }

  return {
    ...lastResult,
    universe: curUniverse,
    stdout: allStdout,
    stderr: allStderr,
  };
}

export function getAutocompleteSuggestions(universe: SimulationUniverse, partial: string): string[] {
  ensureCommandsRegistered();
  const trimmed = partial.trimStart();
  if (!trimmed) return ['git status', 'git log --oneline', 'git branch', 'ls'];

  const parts = trimmed.split(/\s+/);
  const repo = getActiveRepo(universe);

  if (parts.length === 1 && !partial.endsWith(' ')) {
    const candidates = [...SHELL_COMMANDS, 'git'];
    return candidates.filter((c) => c.startsWith(parts[0]));
  }

  if (parts[0] === 'git') {
    if (parts.length === 1 || (parts.length === 2 && !partial.endsWith(' '))) {
      const prefix = parts[1] ?? '';
      return commandRegistry
        .listAll()
        .map((c) => c.name)
        .filter((n) => n.startsWith(prefix))
        .map((n) => `git ${n}`);
    }

    const last = partial.endsWith(' ') ? '' : parts[parts.length - 1];
    const basePrefix = partial.endsWith(' ') ? partial : parts.slice(0, -1).join(' ') + ' ';
    const refs = [
      ...Object.keys(repo.refs.heads),
      ...Object.keys(repo.refs.tags),
      ...Object.entries(repo.refs.remotes).flatMap(([r, bs]) => Object.keys(bs).map((b) => `${r}/${b}`)),
      ...Object.keys(repo.workingTree),
    ];
    return Array.from(new Set(refs))
      .filter((r) => r.startsWith(last))
      .slice(0, 12)
      .map((r) => `${basePrefix}${r}`);
  }

  const last = partial.endsWith(' ') ? '' : parts[parts.length - 1];
  const basePrefix = partial.endsWith(' ') ? partial : parts.slice(0, -1).join(' ') + ' ';
  return Object.keys(repo.workingTree)
    .filter((f) => f.startsWith(last))
    .slice(0, 12)
    .map((f) => `${basePrefix}${f}`);
}
