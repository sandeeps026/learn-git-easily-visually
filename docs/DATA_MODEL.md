# Git Playground — Repository Data Model

All simulation state is represented as serializable, JSON-safe, immutable TypeScript structures so repositories can be snapshotted, undone/redone, exported, shared in URLs, and persisted in `localStorage`.

## 1. Core Identifiers & Objects

- `Hash`: 40-character lowercase hex SHA-1 digest (`computeGitHash(type, payload)`).
- `GitBlob`: `{ type: 'blob', hash: string, content: string }`
- `GitTreeEntry`: `{ mode: '100644' | '100755' | '040000', type: 'blob' | 'tree', name: string, hash: string }`
- `GitTree`: `{ type: 'tree', hash: string, entries: Record<string, GitTreeEntry> }`
- `GitCommit`:
  ```ts
  interface GitCommit {
    type: 'commit';
    hash: string;
    tree: string; // root tree hash
    parents: string[]; // [] for root, [p] for normal, [p1, p2] for merge
    author: GitSignature;
    committer: GitSignature;
    message: string;
    timestamp: number; // deterministic or virtual clock for reproducible lessons/tests
  }
  ```

## 2. Working Directory & Staging Area (Index)

- `WorkingTree`: `Record<string, string>` mapping POSIX relative paths (`src/app.ts`) to file contents. Directories are implicit or tracked via `.gitkeep` / empty-dir markers in VFS.
- `IndexEntry`:
  ```ts
  interface IndexEntry {
    path: string;
    hash: string;
    mode: '100644' | '100755';
    stage: 0 | 1 | 2 | 3; // 0 = normal; 1 = base, 2 = ours, 3 = theirs during conflicts
  }
  ```
- `IndexMap`: `Record<string, IndexEntry[]>` (usually 1 entry at stage 0; up to 3 entries during an unresolved merge/rebase/cherry-pick conflict).

## 3. References, HEAD & Reflog

- `HeadState`:
  - Symbolic: `{ type: 'symbolic', ref: 'refs/heads/main' }`
  - Detached: `{ type: 'detached', hash: string }`
- `RefsState`:
  - `heads: Record<string, string>` (branch name -> commit hash)
  - `remotes: Record<string, Record<string, string>>` (remote name -> branch name -> commit hash)
  - `tags: Record<string, TagObject | string>` (lightweight commit hash or annotated tag object)
- `ReflogEntry`:
  ```ts
  interface ReflogEntry {
    id: string;
    ref: string; // 'HEAD' or 'refs/heads/main'
    oldHash: string;
    newHash: string;
    action: string; // e.g., 'commit', 'checkout', 'reset: moving to HEAD~1'
    message: string;
    timestamp: number;
  }
  ```

## 4. In-Progress Operation States

- `mergeState`: `{ targetBranch: string; targetHash: string; message: string; conflicts: string[]; squash?: boolean } | null`
- `rebaseState`: `{ ontoHash: string; originalBranch: string; originalHash: string; todo: RebaseTodoItem[]; currentIndex: number; conflicts: string[]; pausedForEdit?: boolean } | null`
- `cherryPickState`: `{ sourceHashes: string[]; currentIndex: number; conflicts: string[] } | null`
- `bisectState`: `{ bad: string | null; good: string[]; skipped: string[]; current: string | null; originalHead: HeadState; candidates: string[] } | null`

## 5. Remotes & Simulation Universe

To support realistic `clone`, `fetch`, `pull`, `push`, and multi-developer collaboration without a backend, a `SimulationUniverse` contains:
- `activeRepoId: string`
- `repos: Record<string, RepositoryState>` (includes local repos such as `'local'`, `'alice'`, `'bob'`, and bare/remote repos such as `'origin'`)
- `cwd: string` (virtual current working directory within the active repo, e.g. `'/'` or `'/src'`)
- `clock: number` (monotonically increasing virtual timestamp for deterministic commit hashes in tests & lessons)
