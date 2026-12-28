# Git Playground

> **Learn Git by doing, not memorizing.**

An interactive, 100% client-side visual Git learning platform with a realistic TypeScript Git simulation engine, live commit DAG visualization, virtual file system & code editor, three-way merge conflict resolver, real-world debugging challenges, and a multi-developer collaboration simulator.

## Key Features

- **Realistic Git Simulation Engine**: Models blobs, trees, commits, deterministic SHA-1 hashes, staging index stages (0/1/2/3), HEAD, branches, tags, reflog, stashes, `.gitignore`, and simulated remotes.
- **Interactive Commit Graph**: Powered by React Flow with color-coded branches, `HEAD` badges, ancestor highlighting, commit inspection, and commit-to-commit diff comparison.
- **Functional Terminal (`xterm.js`)**: Command history, Tab autocomplete, syntax-colored prompts, simulated shell commands (`ls`, `pwd`, `cd`, `cat`, `echo`, `touch`, `mkdir`, `rm`), and educational error explanations.
- **10-Module Curriculum & Real-World Challenges**: Declarative lessons and practical scenarios validated against final repository state (accepting multiple valid solutions).
- **Merge Conflict Editor & Team Simulator**: Resolve real three-way conflicts visually and simulate Alice, Bob, and your own workspace pushing/pulling against a shared `origin`.
- **Zero Backend Required**: Deploy statically to GitHub Pages, Vercel, or Cloudflare Pages.

## Getting Started

```bash
npm install
npm run dev
```

### Using the playground

- Try the live demo on Home. Its repository is separate from lessons and does not earn XP.
- Select **Hide commands** to practice from memory. Reveal one step at a time, or select **Show commands** to bring back all the examples. Clearing terminal output keeps your step checks.
- In **Repository → Staging**, expand files to compare staged and unstaged edits. Use **+** and **−** to stage and unstage files. Enter a message and select **Insert commit command** to review the command before running it.
- Switch between Learn, Sandbox, Challenges and Team Sim without losing work during the current browser session. Save a Sandbox snapshot or export JSON before reloading.
- Choose Guide for step-by-step instructions. Select a highlighted command to insert it into the terminal, then press Enter or select Run. Open How it works for more detail. Reference examples also fill the input so you can edit them before pressing Enter.
- On smaller screens, the toolbar opens the lesson list and repository inspector. Press Escape or tap outside a panel to close it.
- Share links contain the simulated repository, including file contents and history. Share only practice data you intend others to see.

### Verification & Testing

```bash
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

To use a locally installed Chromium executable, set `PLAYWRIGHT_EXECUTABLE_PATH` before running the browser tests.

## Documentation

- [Architecture Plan](./ARCHITECTURE.md)
- [Data Model](./docs/DATA_MODEL.md)
- [Command Interface](./docs/COMMAND_INTERFACE.md)
- [Command Coverage Matrix](./docs/COMMAND_COVERAGE.md)
- [Technical Limitations](./docs/LIMITATIONS.md)
- [Implementation Roadmap](./ROADMAP.md)

## License

[MIT](./LICENSE)
