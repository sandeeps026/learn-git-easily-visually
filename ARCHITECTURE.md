# Git Playground — Technical Architecture Plan

**Tagline:** Learn Git by doing, not memorizing.

## 1. Architectural Principles

Git Playground is a 100% client-side, deterministic educational IDE and Git simulator. Its architecture strictly separates four core layers:

1. **Git Simulation Engine (`src/engine/`)** — Framework-independent pure TypeScript. Models Git's content-addressable object database (blobs, trees, commits), index/staging area, working directory, symbolic/detached `HEAD`, branch/tag/remote references, stashes, reflog, ignore rules, merge/rebase/cherry-pick/bisect state machines, and simulated remote repositories.
2. **Command Parser & Registry (`src/engine/parser.ts`, `src/engine/commands/`)** — Tokenizes shell-like input (handling quotes, flags, options, paths), dispatches to either the simulated POSIX shell subset (`pwd`, `ls`, `cd`, `mkdir`, `touch`, `echo`, `cat`, `rm`, `clear`) or the Git command registry, tracks command coverage (`full` | `partial` | `unsupported`), and generates structured educational error metadata plus visual animation events.
3. **Educational & Scenario Layer (`src/data/`)** — Declarative definitions for lessons, real-world challenges, sandbox templates, team collaboration scenarios, the Git command encyclopedia, and task-based cheat sheets. Lesson/challenge completion is validated against the resulting repository state (supporting multiple valid solutions).
4. **IDE Presentation & State Layer (`src/store/`, `src/components/`, `src/pages/`)** — Zustand stores bind the simulation engine, undo/redo history (sandbox-only educational snapshots), progress/XP persistence (`localStorage`), and UI panels: React Flow commit graph, Framer Motion visual operation explainers, virtual file explorer & conflict editor, repository inspector, and `xterm.js` interactive terminal.

## 2. Directory Structure

```text
├── docs/
│   ├── DATA_MODEL.md
│   ├── COMMAND_INTERFACE.md
│   ├── COMMAND_COVERAGE.md
│   └── LIMITATIONS.md
├── src/
│   ├── engine/
│   │   ├── types.ts              # Core immutable Git & VFS data structures
│   │   ├── hash.ts               # Deterministic SHA-1 object hashing
│   │   ├── objects.ts            # Blob, Tree, Commit creation & lookup
│   │   ├── diff.ts               # LCS line diff & 3-way merge with conflict markers
│   │   ├── vfs.ts                # Virtual file system, .gitignore matching, path helpers
│   │   ├── repo.ts               # Pure repository state transitions & helpers
│   │   ├── parser.ts             # Shell/Git command tokenizer & flag parser
│   │   ├── executor.ts           # Main command execution pipeline + shell commands
│   │   ├── registry.ts           # Command registry & coverage matrix
│   │   ├── errors.ts             # Realistic Git errors + beginner explanations
│   │   └── commands/             # Modular Git command implementations
│   │       ├── setup.ts          # init, clone, config, help
│   │       ├── workflow.ts       # status, add, commit, diff, rm, mv, restore
│   │       ├── history.ts        # log, show, blame, shortlog, reflog, describe
│   │       ├── branching.ts      # branch, checkout, switch
│   │       ├── merging.ts        # merge (ff, 3-way, --no-ff, --ff-only, --squash, --abort)
│   │       ├── remotes.ts        # remote, fetch, pull, push
│   │       ├── undo.ts           # reset (--soft/--mixed/--hard), revert, clean
│   │       ├── rebase.ts         # rebase, rebase -i, cherry-pick
│   │       ├── stash.ts          # stash push/list/show/apply/pop/drop/clear/branch
│   │       ├── tags.ts           # tag, tag -a, tag -d
│   │       ├── advanced.ts       # bisect, grep, worktree, submodule, notes, etc.
│   │       └── plumbing.ts       # cat-file, hash-object, ls-files, ls-tree, rev-parse, etc.
│   ├── data/
│   │   ├── lessons.ts            # 10-module structured curriculum (declarative)
│   │   ├── challenges.ts         # Real-world Git challenges with state validators
│   │   ├── templates.ts          # Starter repos (Web, Python, Java, conflicts, etc.)
│   │   ├── encyclopedia.ts       # Searchable command docs & command comparisons
│   │   └── cheatsheet.ts         # Task-oriented searchable cheat sheet
│   ├── store/
│   │   ├── useRepoStore.ts       # Active simulation, undo/redo, collaboration devs
│   │   ├── useProgressStore.ts   # XP, completed items, achievements, persistence
│   │   └── useUIStore.ts         # Theme, active view, panel sizes, learning mode
│   ├── components/
│   │   ├── layout/               # TopNav, Workspace, LeftSidebar, RightInspector
│   │   ├── graph/                # React Flow commit graph, custom nodes/edges, inspector
│   │   ├── terminal/             # xterm.js terminal + autocomplete + educational hints
│   │   ├── files/                # Virtual file explorer, code editor, diff & conflict UI
│   │   ├── visualizer/           # Animated visual explanations (add/commit/merge/reset...)
│   │   ├── collaboration/        # Alice/Bob/You multi-developer simulator
│   │   └── modals/               # Interactive rebase editor, export/import, settings
│   ├── pages/
│   │   ├── LandingPage.tsx       # Public landing page with live mini graph + terminal
│   │   ├── PlaygroundPage.tsx    # IDE workspace (Learn / Sandbox / Challenges / Team)
│   │   ├── EncyclopediaPage.tsx  # Reference library & comparisons & cheat sheet
│   │   └── ProgressPage.tsx      # Mastery stats, badges, export/import progress
│   └── utils/
│       ├── persistence.ts        # Safe localStorage + JSON import/export validation
│       └── graphLayout.ts        # Deterministic DAG lane & topological layout
└── tests/
    ├── engine/                   # Comprehensive Vitest unit & real-git comparison tests
    └── e2e/                      # Playwright user journey tests
```

## 3. Data Flow

1. User enters a command in the `xterm.js` terminal (or edits a file in the virtual editor / clicks a conflict resolution action).
2. `useRepoStore` passes the command string and current `SimulationUniverse` (local repo + simulated remote repos + cwd) to `executeCommand()`.
3. `executeCommand()` returns a pure `ExecutionResult`:
   - `nextState`: updated immutable `SimulationUniverse`
   - `stdout` / `stderr` / `exitCode`
   - `visualEvent`: structured description of what moved (staged files, new commit, moved HEAD, merged branch, reset areas, etc.)
   - `educationalNote`: optional explanation of errors or destructive operations
4. `useRepoStore` commits `nextState` (pushing onto the sandbox undo stack when in sandbox mode), triggers `VisualExplainer` if enabled, and runs lesson/challenge validators automatically.
5. React Flow graph (`graphLayout.ts`), Repository Inspector, Virtual File Explorer, and `xterm.js` output all update reactively from the single source of truth.
