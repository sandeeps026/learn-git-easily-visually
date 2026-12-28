import type { CommandResult, SimulationUniverse, SupportLevel } from './types';
import type { ParsedCommand } from './parser';

export type GitCommandHandler = (
  universe: SimulationUniverse,
  cmd: ParsedCommand
) => CommandResult;

export interface RegisteredGitCommand {
  name: string;
  category:
    | 'setup'
    | 'workflow'
    | 'history'
    | 'branching'
    | 'merging'
    | 'remotes'
    | 'undo'
    | 'rewriting'
    | 'stash'
    | 'tags'
    | 'advanced'
    | 'plumbing';
  support: SupportLevel;
  summary: string;
  syntax: string;
  handler?: GitCommandHandler;
  unsupportedReason?: string;
  docsUrl: string;
}

class GitCommandRegistry {
  private commands = new Map<string, RegisteredGitCommand>();

  register(def: RegisteredGitCommand): void {
    this.commands.set(def.name, def);
  }

  get(name: string): RegisteredGitCommand | undefined {
    return this.commands.get(name);
  }

  listAll(): RegisteredGitCommand[] {
    return Array.from(this.commands.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  getCoverageMatrix(): Record<SupportLevel, RegisteredGitCommand[]> {
    const all = this.listAll();
    return {
      full: all.filter((c) => c.support === 'full'),
      partial: all.filter((c) => c.support === 'partial'),
      unsupported: all.filter((c) => c.support === 'unsupported'),
    };
  }
}

export const commandRegistry = new GitCommandRegistry();
