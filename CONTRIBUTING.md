# Contributing to Git Playground

Thank you for contributing to **Git Playground**! This project is designed so educators and developers can easily add new lessons, challenges, commands, and starter templates.

## Project Setup

```bash
npm install
npm run dev
```

Before opening a pull request, run:

```bash
npm run typecheck
npm run lint
npm test
```

## How to Add Content

- **New Lessons**: Add a declarative `LessonDefinition` entry in `src/data/lessons.ts` with `setup()` and `validate(universe)` functions. Always validate resulting repository state rather than enforcing a single command string.
- **New Challenges**: Add a `ChallengeDefinition` in `src/data/challenges.ts`.
- **New Git Commands**: Register a handler in `src/engine/commands/` and document its support level (`full` | `partial` | `unsupported`) in `docs/COMMAND_COVERAGE.md`.
- **New Sandbox Templates**: Add a `SandboxTemplate` in `src/data/templates.ts`.

## Code Style

- Keep `src/engine/` completely framework-independent (no React/DOM imports).
- Never mutate `SimulationUniverse` in place inside command handlers; always clone via `cloneUniverse()`.
- Add Vitest unit tests in `tests/engine/` for every new command or bug fix.
