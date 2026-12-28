# Git Command Coverage Matrix

This matrix documents every Git command tracked by Git Playground's registry (`src/engine/registry.ts`).

| Category | Command | Status | Notes |
| --- | --- | --- | --- |
| Setup | `git init` | Full | Initializes repo, default `main` branch, HEAD, config |
| Setup | `git clone` | Full | Clones simulated remote repo & sets up `origin` tracking |
| Setup | `git config` | Full | Reads/writes `user.name`, `user.email`, `init.defaultBranch`, etc. |
| Setup | `git help` | Full | Displays command help & opens encyclopedia reference |
| Workflow | `git status` | Full | Branch, tracking ahead/behind, staged/unstaged/untracked/conflicts |
| Workflow | `git add` | Full | Specific files, `.`, `-A`, `-u`, interactive `-p` modal |
| Workflow | `git commit` | Full | `-m`, `-am`, `--amend`, `--no-edit`, conflict merge finish |
| Workflow | `git diff` | Full | Working vs index, `--staged`/`--cached`, commit ranges |
| Workflow | `git rm` | Full | Removes from working tree and index (`--cached` supported) |
| Workflow | `git mv` | Full | Renames/moves tracked file in VFS and index |
| Workflow | `git restore` | Full | Restores working tree or `--staged` from HEAD/index |
| History | `git log` | Full | `--oneline`, `--graph`, `--all`, `-n`, branch/ref targets |
| History | `git show` | Full | Shows commit metadata & diff or blob/tag object |
| History | `git blame` | Full | Line-by-line commit attribution across file history |
| History | `git shortlog` | Full | Summarizes commits grouped by author (`-s`, `-n`) |
| History | `git reflog` | Full | Shows HEAD & branch movement history with `HEAD@{n}` |
| History | `git describe` | Full | Finds closest reachable tag (`--tags`, `--abbrev`) |
| Branching | `git branch` | Full | List, `-a`, `-r`, create, `-d`, `-D`, `-m` |
| Branching | `git checkout` | Full | Switch branches, `-b`, commit hashes (detached HEAD), `-- <file>` |
| Branching | `git switch` | Full | Switch branches, `-c`, `-`, `--detach` |
| Merging | `git merge` | Full | Fast-forward, 3-way merge, `--no-ff`, `--ff-only`, `--squash`, `--abort` |
| Remotes | `git remote` | Full | List, `-v`, `add`, `remove`, `rename` |
| Remotes | `git fetch` | Full | Fetches objects & updates `refs/remotes/<remote>/*` |
| Remotes | `git pull` | Full | Fetch + merge or `--rebase` |
| Remotes | `git push` | Full | Fast-forward check, `-u`, `--force`, `--force-with-lease`, `--tags` |
| Undoing | `git reset` | Full | `--soft`, `--mixed`, `--hard` with `HEAD~N`, `HEAD^`, `HEAD@{n}`, hashes |
| Undoing | `git revert` | Full | Creates inverse commit without rewriting history |
| Undoing | `git clean` | Full | `-n` dry-run, `-f`, `-d` untracked cleanup |
| Rewriting | `git rebase` | Full | Linear rebase, `-i` interactive editor, `--continue`, `--abort`, `--skip` |
| Rewriting | `git cherry-pick` | Full | Applies commit diff onto HEAD, `--continue`, `--abort` |
| Stashing | `git stash` | Full | `push`, `list`, `show`, `apply`, `pop`, `drop`, `clear`, `branch` |
| Tags | `git tag` | Full | Lightweight, `-a -m` annotated, `-d`, list |
| Advanced | `git bisect` | Full | `start`, `bad`, `good`, `reset`, `log`, `skip` |
| Advanced | `git grep` | Full | Searches tracked files / commits |
| Advanced | `git worktree` | Partial | `list`, `add`, `remove` simulated virtual worktrees |
| Advanced | `git submodule` | Partial | `add`, `status`, `update` simulated submodule pointers |
| Advanced | `git notes` | Full | `add`, `show`, `list`, `remove` |
| Advanced | `git archive` | Partial | Produces virtual archive manifest listing |
| Advanced | `git format-patch` | Partial | Generates patch text output for commit ranges |
| Advanced | `git apply` | Partial | Applies unified diff patches generated in simulation |
| Advanced | `git am` | Partial | Applies mailbox patches into commits |
| Advanced | `git rerere` | Partial | Tracks recorded conflict resolutions in repo state |
| Advanced | `git range-diff` | Partial | Compares two commit ranges' patch summaries |
| Advanced | `git sparse-checkout` | Partial | `init`, `set`, `list`, `disable` path filtering metadata |
| Advanced | `git bundle` | Unsupported | Binary packfile bundling not applicable in browser VFS |
| Plumbing | `git cat-file` | Full | `-t`, `-p`, `-s` for blobs, trees, commits, tags |
| Plumbing | `git hash-object` | Full | Computes SHA-1 blob hash (`-w` writes to object DB) |
| Plumbing | `git ls-files` | Full | Lists staged index entries (`-s`, `-u`) |
| Plumbing | `git ls-tree` | Full | Lists tree entries (`-r`) |
| Plumbing | `git rev-parse` | Full | Resolves `HEAD`, branches, `~`, `^`, `HEAD@{n}`, `--abbrev-ref` |
| Plumbing | `git rev-list` | Full | Walks reachable commits (`--count`, `A..B`) |
| Plumbing | `git symbolic-ref` | Full | Reads/updates `HEAD` symbolic ref |
| Plumbing | `git update-ref` | Full | Safely updates ref pointers |
| Plumbing | `git write-tree` | Full | Writes current index as tree object |
| Plumbing | `git read-tree` | Full | Reads tree object into index |
| Plumbing | `git commit-tree` | Full | Creates commit object from tree + parents |
| Plumbing | `git merge-base` | Full | Computes lowest common ancestor commit |
| Plumbing | `git fsck` | Full | Verifies object connectivity & dangling commits |
