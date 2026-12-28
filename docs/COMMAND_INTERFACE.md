# Git Playground — Command Interface Specification

## 1. Command Handler Contract

Every Git command (and subcommand) implements the `GitCommandDefinition` interface:

```ts
export type SupportLevel = 'full' | 'partial' | 'unsupported';

export interface CommandContext {
  universe: SimulationUniverse;
  args: string[];
  flags: Record<string, string | boolean | string[]>;
  rawInput: string;
}

export interface VisualOperationEvent {
  operation:
    | 'init'
    | 'add'
    | 'commit'
    | 'switch'
    | 'branch'
    | 'merge'
    | 'rebase'
    | 'cherry-pick'
    | 'reset'
    | 'revert'
    | 'stash'
    | 'fetch'
    | 'pull'
    | 'push'
    | 'tag'
    | 'restore'
    | 'clean';
  summary: string;
  steps: VisualStep[];
  affectedFiles?: string[];
  createdCommits?: string[];
  movedRefs?: Array<{ ref: string; from?: string; to?: string }>;
}

export interface EducationalExplanation {
  title: string;
  whatHappened: string;
  whyItHappened: string;
  suggestedCommand?: string;
  suggestedEffect?: string;
  isDestructiveWarning?: boolean;
}

export interface CommandResult {
  exitCode: number;
  stdout: string[];
  stderr: string[];
  universe: SimulationUniverse;
  visualEvent?: VisualOperationEvent;
  educational?: EducationalExplanation;
  clearTerminal?: boolean;
  interactivePrompt?: {
    type: 'rebase-todo' | 'add-patch' | 'commit-message';
    payload: unknown;
  };
}
```

## 2. Parser Rules

- Supports single quotes `'...'`, double quotes `"..."`, and backslash escapes.
- Supports short combined flags where unambiguous (e.g. `-am "msg"` -> `-a`, `-m "msg"`).
- Distinguishes shell commands (`pwd`, `ls`, `cd`, `mkdir`, `touch`, `echo`, `cat`, `rm`, `clear`) including output redirection `>` and `>>` for `echo "text" > file` so users can create/modify files directly from the terminal as in real workflows!
- Supports `&&` and `;` command chaining so multi-command tutorials like `git add . && git commit -m "init"` work naturally.

## 3. Unsupported Command Policy

Unsupported commands or unimplemented sub-modes never fabricate fake success. They return `exitCode: 1` (or `128`), clearly state what is not supported in the browser simulator, and offer educational guidance plus a link/reference to official Git documentation.
