# Technical Limitations & Design Tradeoffs

Git Playground runs 100% client-side in the browser without native OS access or a real Git binary in production. We document the intentional boundaries clearly:

1. **No Arbitrary OS Execution**: Shell commands (`ls`, `cd`, `cat`, `echo`, `touch`, `mkdir`, `rm`, `pwd`, `clear`) operate strictly on the in-memory virtual file system (`VFS`). Native tools (`vim`, `nano`, `node`, `python`, `ssh`) are not executed; file editing uses `echo >` or the built-in IDE Code Editor.
2. **Text-Only Files**: Simulated blobs store UTF-8 text. Binary files, file permissions beyond `100644`/`100755`, and symlinks (`120000`) are not executed at the OS level.
3. **Simulated Network Remotes**: `git clone`, `git fetch`, `git pull`, and `git push` communicate with virtual remote repositories inside `SimulationUniverse` (e.g., `origin`) rather than making live SSH/HTTPS requests to GitHub.com.
4. **Object Storage**: Git objects are stored as structured JSON rather than zlib-compressed binary packfiles. However, SHA-1 hashing (`blob <bytes>\0<content>`, etc.) and content-addressing semantics match Git's data model.
5. **Interactive Modes**: `git rebase -i` and `git add -p` open dedicated interactive UI modals/prompts in the terminal/workspace instead of spawning an external `$EDITOR` process.
6. **Submodules & Worktrees**: Simulated as lightweight repository-level pointers/metadata inside `SimulationUniverse` rather than real nested OS directories.
7. **Browser Storage Limits**: `localStorage` typically caps around 5–10 MB per origin. The sandbox warns users when repository snapshots grow large and offers JSON export.
