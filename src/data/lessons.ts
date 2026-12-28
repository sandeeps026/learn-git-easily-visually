import {
  createBlob,
  createCommitObject,
  createEmptyRepo,
  createUniverse,
  getActiveRepo,
  getHeadBranchName,
  listCommitsReachable,
  makeSignature,
  resolveHeadCommitHash,
  seedInitialCommit,
  treeToIndexMap,
  treeToWorkingTree,
  writeTreeFromFiles,
} from '../engine';
import type { SimulationUniverse } from '../engine';

export type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced';

export interface LessonDefinition {
  id: string;
  moduleId: string;
  moduleTitle: string;
  moduleOrder: number;
  order: number;
  title: string;
  difficulty: Difficulty;
  xp: number;
  summary: string;
  explanation: string[];
  task: string;
  hints: string[];
  commonMistakes: string[];
  takeaway: string;
  suggestedCommands: string[];
  setup: () => SimulationUniverse;
  validate: (u: SimulationUniverse) => { passed: boolean; feedback: string };
}

export interface ModuleInfo {
  id: string;
  order: number;
  title: string;
  description: string;
}

export const MODULES: ModuleInfo[] = [
  { id: 'm1', order: 1, title: 'Git Fundamentals', description: 'Repositories, snapshots, and Git’s three working areas.' },
  { id: 'm2', order: 2, title: 'Everyday Git Workflow', description: 'Staging, committing, diffs, restoring, and ignoring files.' },
  { id: 'm3', order: 3, title: 'Branching', description: 'Creating, switching, renaming, deleting branches, and detached HEAD.' },
  { id: 'm4', order: 4, title: 'Merging & Conflicts', description: 'Fast-forward merges, three-way merges, and resolving conflicts.' },
  { id: 'm5', order: 5, title: 'Remote Repositories', description: 'Remotes, fetching, pulling, pushing, and upstream tracking.' },
  { id: 'm6', order: 6, title: 'Undoing Mistakes', description: 'Restore, soft/mixed/hard reset, revert, and reflog recovery.' },
  { id: 'm7', order: 7, title: 'Advanced History Management', description: 'Rebasing, interactive rebase, squashing, and cherry-picking.' },
  { id: 'm8', order: 8, title: 'Professional Collaboration', description: 'Feature branch workflows, clean history, and release tagging.' },
  { id: 'm9', order: 9, title: 'Advanced Git Tools', description: 'Stashing, git bisect bug hunting, and worktrees.' },
  { id: 'm10', order: 10, title: 'Git Internals', description: 'Objects, blobs, trees, commits, SHA-1 hashes, and plumbing.' },
];

export const LESSONS: LessonDefinition[] = [
  // Module 1
  {
    id: 'm1-init',
    moduleId: 'm1',
    moduleTitle: 'Git Fundamentals',
    moduleOrder: 1,
    order: 1,
    title: 'Initialize a Repository',
    difficulty: 'Beginner',
    xp: 50,
    summary: 'Turn an ordinary folder into a tracked Git repository.',
    explanation: [
      'A Git repository is a folder with a hidden .git database that stores snapshots of your project over time.',
      'Before Git can track files or create commits, you must initialize the repository with `git init`.',
    ],
    task: 'Create a repository so Git can save this project’s history.',
    hints: ['The terminal is the box below the guide. Select Insert to put the command there.', 'Press Enter or select Run. Git will create a hidden folder called `.git`.'],
    commonMistakes: ['Running `git commit` before `git init` fails because no `.git` metadata exists yet.'],
    takeaway: 'Your folder now has a place to store snapshots. Git will save the first one when you make a commit.',
    suggestedCommands: ['git init'],
    setup: () => {
      const repo = createEmptyRepo('local', 'starter-project', false);
      repo.workingTree = { 'README.md': '# Hello Git\n', 'index.html': '<h1>Welcome</h1>\n' };
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      return r.initialized
        ? { passed: true, feedback: 'Repository initialized! Git created a hidden `.git` folder for your history. You can now choose files to save.' }
        : { passed: false, feedback: 'The directory is not a Git repository yet. Try running `git init`.' };
    },
  },
  {
    id: 'm1-status',
    moduleId: 'm1',
    moduleTitle: 'Git Fundamentals',
    moduleOrder: 1,
    order: 2,
    title: 'Inspect the Three Areas',
    difficulty: 'Beginner',
    xp: 60,
    summary: 'Understand Working Directory, Staging Area, and Repository.',
    explanation: [
      'Git splits your work into three areas: Working Directory (files you edit), Staging Area (changes queued for the next snapshot), and Repository (committed history).',
      'Use `git status` to inspect which files are untracked, modified, or staged, and `git add <file>` to move a file into the staging area.',
    ],
    task: 'Choose `app.js` for the next snapshot without saving a commit yet.',
    hints: ['Run `git status` to see untracked files.', 'Run `git add app.js` (or `git add .`).'],
    commonMistakes: ['Forgetting to stage files before committing leaves them out of the snapshot.'],
    takeaway: 'Staging selects the current version of a file. If you edit it again, run `git add` again to include those edits.',
    suggestedCommands: ['git status', 'git add app.js'],
    setup: () => {
      const repo = createEmptyRepo('local', 'web-app', true);
      seedInitialCommit(repo, { 'README.md': '# Web App\n' }, 'Initial commit', 1700000100);
      repo.workingTree['app.js'] = 'console.log("hello");\n';
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r);
      if (head && treeToWorkingTree(r, head)['app.js'] !== undefined) {
        return { passed: false, feedback: 'You already committed app.js. Reset the lesson and stop after staging the file.' };
      }
      return r.index['app.js']?.[0]?.stage === 0
        ? { passed: true, feedback: 'Nice! app.js is now staged in the index and ready to commit.' }
        : { passed: false, feedback: '`app.js` is not in the staging area yet. Use `git add app.js`.' };
    },
  },
  {
    id: 'm1-first-commit',
    moduleId: 'm1',
    moduleTitle: 'Git Fundamentals',
    moduleOrder: 1,
    order: 3,
    title: 'Your First Commit',
    difficulty: 'Beginner',
    xp: 75,
    summary: 'Record a permanent snapshot in Git history.',
    explanation: [
      'A commit is an immutable snapshot of your staged files, linked to its parent commit and identified by a SHA-1 hash.',
      'Always write a clear, concise message explaining what the snapshot represents.',
    ],
    task: 'Save a snapshot of `index.html`. Git calls a saved snapshot a commit.',
    hints: ['First run `git add index.html` (or `git add .`).', 'Then run `git commit -m "Add homepage"`.'],
    commonMistakes: ['Running `git commit` without `-m` or without staging any changes first.'],
    takeaway: 'Every commit creates a new node in the commit graph and advances the current branch pointer.',
    suggestedCommands: ['git add index.html', 'git commit -m "Add homepage"'],
    setup: () => {
      const repo = createEmptyRepo('local', 'site', true);
      repo.workingTree['index.html'] = '<h1>My Site</h1>\n';
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r);
      if (!head) return { passed: false, feedback: 'No commits yet. Stage index.html and run `git commit -m "..."`.' };
      const tree = treeToWorkingTree(r, head);
      return tree['index.html'] !== undefined
        ? { passed: true, feedback: 'First commit recorded! Check the Commit Graph to see your root commit.' }
        : { passed: false, feedback: 'Your commit did not include `index.html`. Stage it with `git add index.html` and commit.' };
    },
  },

  // Module 2
  {
    id: 'm2-modify-diff',
    moduleId: 'm2',
    moduleTitle: 'Everyday Git Workflow',
    moduleOrder: 2,
    order: 4,
    title: 'Edit, Diff, and Commit',
    difficulty: 'Beginner',
    xp: 75,
    summary: 'Review changes with git diff before committing updates.',
    explanation: [
      '`git diff` compares your Working Directory against the Staging Area so you can verify edits line by line.',
      '`git diff --staged` compares the Staging Area against your last commit (`HEAD`).',
    ],
    task: 'Review the unstaged change to `config.json`, then stage and commit it.',
    hints: ['Run `git diff` to see the change.', 'Run `git add config.json` and `git commit -m "Enable dark mode"`.'],
    commonMistakes: ['Running `git diff` after `git add` shows nothing — use `git diff --staged` once staged!'],
    takeaway: 'Reviewing diffs prevents accidental debug code or typos from entering commit history.',
    suggestedCommands: ['git diff', 'git add config.json', 'git commit -m "Update config"'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      seedInitialCommit(repo, { 'config.json': '{\n  "theme": "light"\n}\n' }, 'Initial config', 1700000100);
      repo.workingTree['config.json'] = '{\n  "theme": "dark"\n}\n';
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r)!;
      const commits = listCommitsReachable(r, [head]);
      const files = treeToWorkingTree(r, head);
      return commits.length >= 2 && files['config.json']?.includes('"dark"')
        ? { passed: true, feedback: 'Great! The updated config.json is cleanly committed.' }
        : { passed: false, feedback: 'Stage and commit the modified `config.json`.' };
    },
  },
  {
    id: 'm2-gitignore',
    moduleId: 'm2',
    moduleTitle: 'Everyday Git Workflow',
    moduleOrder: 2,
    order: 5,
    title: 'Ignore Unwanted Files (.gitignore)',
    difficulty: 'Beginner',
    xp: 80,
    summary: 'Keep secrets, logs, and build artifacts out of version control.',
    explanation: [
      'Files like `.env`, `debug.log`, or `node_modules/` should not be committed.',
      'Listing patterns in `.gitignore` tells Git to ignore matching untracked files.',
    ],
    task: 'Keep log files out of Git by saving an ignore rule in `.gitignore`.',
    hints: ['Run `echo "*.log" > .gitignore`.', 'Run `git status` to verify `debug.log` disappears from untracked files.', 'Run `git add .gitignore && git commit -m "Ignore log files"`.'],
    commonMistakes: ['Running `git add .` before updating `.gitignore` will accidentally stage `debug.log`.'],
    takeaway: '`.gitignore` prevents untracked noise from cluttering `git status` or leaking secrets.',
    suggestedCommands: ['echo "*.log" > .gitignore', 'git status', 'git add .gitignore', 'git commit -m "Ignore logs"'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      seedInitialCommit(repo, { 'README.md': '# App\n' }, 'Initial commit', 1700000100);
      repo.workingTree['debug.log'] = 'TRACE: boot\n';
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r)!;
      const files = treeToWorkingTree(r, head);
      if (files['debug.log'] !== undefined) {
        return { passed: false, feedback: 'Oops! `debug.log` was committed. Keep it ignored instead.' };
      }
      if (!files['.gitignore']?.includes('*.log') && !files['.gitignore']?.includes('debug.log')) {
        return { passed: false, feedback: 'Commit a `.gitignore` file containing `*.log` or `debug.log`.' };
      }
      return { passed: true, feedback: 'Awesome! `debug.log` is ignored and `.gitignore` is committed.' };
    },
  },
  {
    id: 'm2-restore-staged',
    moduleId: 'm2',
    moduleTitle: 'Everyday Git Workflow',
    moduleOrder: 2,
    order: 6,
    title: 'Unstage a File',
    difficulty: 'Beginner',
    xp: 80,
    summary: 'Remove an accidentally staged file from the staging area without losing edits.',
    explanation: [
      '`notes.txt` was accidentally staged, even though you only wanted to commit `feature.js`.',
      '`git restore --staged <file>` removes a file from the staging index while keeping your edits safe in the working directory.',
    ],
    task: 'Unstage `notes.txt` and commit only `feature.js`.',
    hints: ['Run `git restore --staged notes.txt`.', 'Then run `git commit -m "Add feature"`.'],
    commonMistakes: ['Running `git restore notes.txt` without `--staged` would discard your working directory changes!'],
    takeaway: '`git restore --staged` modifies only the Staging Area; `git restore` without flags modifies the Working Directory.',
    suggestedCommands: ['git restore --staged notes.txt', 'git commit -m "Add feature"'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      seedInitialCommit(repo, { 'README.md': '# App\n' }, 'Initial commit', 1700000100);
      const f = 'export const feature = true;\n';
      const n = 'personal scratchpad\n';
      repo.workingTree['feature.js'] = f;
      repo.workingTree['notes.txt'] = n;
      const b1 = createBlob(f);
      const b2 = createBlob(n);
      repo.objects[b1.hash] = b1;
      repo.objects[b2.hash] = b2;
      repo.index['feature.js'] = [{ path: 'feature.js', hash: b1.hash, mode: '100644', stage: 0 }];
      repo.index['notes.txt'] = [{ path: 'notes.txt', hash: b2.hash, mode: '100644', stage: 0 }];
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r)!;
      const files = treeToWorkingTree(r, head);
      return files['feature.js'] !== undefined && files['notes.txt'] === undefined
        ? { passed: true, feedback: 'Clean commit! `feature.js` is committed while `notes.txt` stayed unstaged.' }
        : { passed: false, feedback: 'Ensure `feature.js` is committed and `notes.txt` is NOT in the commit.' };
    },
  },

  // Module 3
  {
    id: 'm3-branch-switch',
    moduleId: 'm3',
    moduleTitle: 'Branching',
    moduleOrder: 3,
    order: 7,
    title: 'Create and Switch Branches',
    difficulty: 'Beginner',
    xp: 90,
    summary: 'Isolate new work on a feature branch.',
    explanation: [
      'Branches in Git are lightweight movable pointers to commits — creating one is instant.',
      'Use `git switch -c <branch>` (or `git checkout -b <branch>`) to create a branch and point HEAD to it.',
    ],
    task: 'Create a branch named `feature/auth`, switch to it, and make 1 new commit on it.',
    hints: ['Run `git switch -c feature/auth`.', 'Create or edit a file (`touch auth.js`), then `git add . && git commit -m "Add auth"`.'],
    commonMistakes: ['Running `git branch feature/auth` creates the branch, but leaves HEAD on `main`.'],
    takeaway: 'Branch pointers move forward automatically with each new commit when HEAD is attached to that branch.',
    suggestedCommands: ['git switch -c feature/auth', 'touch auth.js', 'git add .', 'git commit -m "Add auth"'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      seedInitialCommit(repo, { 'index.js': 'console.log("v1");\n' }, 'Initial commit', 1700000100);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const cur = getHeadBranchName(r);
      const mainH = r.refs.heads.main;
      const featH = r.refs.heads['feature/auth'];
      return cur === 'feature/auth' && featH && featH !== mainH
        ? { passed: true, feedback: 'Awesome! `feature/auth` is ahead of `main` with a new commit.' }
        : { passed: false, feedback: 'Switch to `feature/auth` and create at least one new commit there.' };
    },
  },
  {
    id: 'm3-detached-head',
    moduleId: 'm3',
    moduleTitle: 'Branching',
    moduleOrder: 3,
    order: 8,
    title: 'Understand Detached HEAD',
    difficulty: 'Intermediate',
    xp: 100,
    summary: 'Rescue commits made while HEAD is detached.',
    explanation: [
      'When you check out a commit hash directly, HEAD is "detached" — it points to a commit instead of a branch name.',
      'You currently made an experimental commit while in Detached HEAD state! If you switch back to `main` right now, that commit would be orphaned.',
    ],
    task: 'Save your current detached commit by creating a branch named `experiment` at HEAD.',
    hints: ['Run `git switch -c experiment` (or `git branch experiment` then switch).'],
    commonMistakes: ['Switching straight back to `main` leaves detached commits unreferenced (though still in `git reflog`).'],
    takeaway: 'Creating a branch (`git switch -c <name>`) attaches HEAD and preserves detached commits.',
    suggestedCommands: ['git switch -c experiment'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      const c1 = seedInitialCommit(repo, { 'app.js': 'const v = 1;\n' }, 'Base commit', 1700000100);
      const b = createBlob('const v = 2;\n');
      repo.objects[b.hash] = b;
      const tree = writeTreeFromFiles(repo.objects, { 'app.js': { hash: b.hash, mode: '100644' } });
      const sig = makeSignature(repo, 1700000200);
      const c2 = createCommitObject({ tree, parents: [c1.hash], author: sig, committer: sig, message: 'Detached experiment' });
      repo.objects[c2.hash] = c2;
      repo.HEAD = { type: 'detached', hash: c2.hash };
      repo.index = treeToIndexMap(repo, c2.hash);
      repo.workingTree = treeToWorkingTree(repo, c2.hash);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      return getHeadBranchName(r) === 'experiment' && r.refs.heads.experiment
        ? { passed: true, feedback: 'Saved! HEAD is now attached to `experiment`.' }
        : { passed: false, feedback: 'Create and switch to a branch named `experiment` at the current commit.' };
    },
  },

  // Module 4
  {
    id: 'm4-fast-forward',
    moduleId: 'm4',
    moduleTitle: 'Merging & Conflicts',
    moduleOrder: 4,
    order: 9,
    title: 'Fast-Forward Merge',
    difficulty: 'Beginner',
    xp: 90,
    summary: 'Combine linear branch history cleanly without a merge commit.',
    explanation: [
      'When `main` has no new commits since `feature/navbar` branched off, Git can simply slide the `main` pointer forward.',
      'This is called a fast-forward merge.',
    ],
    task: 'Switch to `main` and merge `feature/navbar` into `main`.',
    hints: ['Run `git switch main`.', 'Run `git merge feature/navbar`.'],
    commonMistakes: ['Merging while still on `feature/navbar` merges `main` into `feature/navbar` instead!'],
    takeaway: 'Always check which branch you are currently on (`git status`) before running `git merge`.',
    suggestedCommands: ['git switch main', 'git merge feature/navbar'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      const c1 = seedInitialCommit(repo, { 'index.html': '<h1>Site</h1>\n' }, 'Initial commit', 1700000100);
      const b = createBlob('<h1>Site</h1>\n<nav>Menu</nav>\n');
      repo.objects[b.hash] = b;
      const tree = writeTreeFromFiles(repo.objects, { 'index.html': { hash: b.hash, mode: '100644' } });
      const sig = makeSignature(repo, 1700000200);
      const c2 = createCommitObject({ tree, parents: [c1.hash], author: sig, committer: sig, message: 'Add navbar' });
      repo.objects[c2.hash] = c2;
      repo.refs.heads['feature/navbar'] = c2.hash;
      repo.HEAD = { type: 'symbolic', ref: 'refs/heads/feature/navbar' };
      repo.index = treeToIndexMap(repo, c2.hash);
      repo.workingTree = treeToWorkingTree(repo, c2.hash);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      return getHeadBranchName(r) === 'main' && r.refs.heads.main === r.refs.heads['feature/navbar']
        ? { passed: true, feedback: 'Fast-forward complete! `main` now points to the navbar commit.' }
        : { passed: false, feedback: 'Switch to `main` and run `git merge feature/navbar`.' };
    },
  },
  {
    id: 'm4-three-way-conflict',
    moduleId: 'm4',
    moduleTitle: 'Merging & Conflicts',
    moduleOrder: 4,
    order: 10,
    title: 'Resolve a Merge Conflict',
    difficulty: 'Intermediate',
    xp: 120,
    summary: 'Handle overlapping edits between two branches like a pro.',
    explanation: [
      'Both `main` and `feature/pricing` modified line 1 of `pricing.txt`.',
      'When you run `git merge feature/pricing`, Git pauses and marks the conflict in `pricing.txt`.',
      'Open `pricing.txt` in the Files tab (Conflict Editor), resolve the conflict, stage it with `git add pricing.txt`, and run `git commit`!',
    ],
    task: 'Merge `feature/pricing` into `main`, resolve the conflict in `pricing.txt`, and complete the merge commit.',
    hints: [
      'Run `git merge feature/pricing`.',
      'Switch to the Files tab above the workspace to resolve conflict markers with one click (or edit manually).',
      'Run `git add pricing.txt` then `git commit -m "Resolve pricing conflict"`.',
    ],
    commonMistakes: ['Forgetting to remove `<<<<<<<`, `=======`, `>>>>>>>` markers or forgetting `git add` before `git commit`.'],
    takeaway: 'Merge conflicts are normal: resolve the file, `git add` to mark resolved, and `git commit` to finish.',
    suggestedCommands: ['git merge feature/pricing', 'git add pricing.txt', 'git commit -m "Merge pricing"'],
    setup: () => {
      const repo = createEmptyRepo('local', 'shop', true);
      const base = seedInitialCommit(repo, { 'pricing.txt': 'Pro Plan: $10/month\n' }, 'Initial pricing', 1700000100);
      seedInitialCommit(repo, { 'pricing.txt': 'Pro Plan: $15/month\n' }, 'Raise price on main', 1700000200);

      const b = createBlob('Pro Plan: $12/month (annual discount)\n');
      repo.objects[b.hash] = b;
      const tree = writeTreeFromFiles(repo.objects, { 'pricing.txt': { hash: b.hash, mode: '100644' } });
      const sig = makeSignature(repo, 1700000250);
      const cFeat = createCommitObject({ tree, parents: [base.hash], author: sig, committer: sig, message: 'Annual pricing' });
      repo.objects[cFeat.hash] = cFeat;
      repo.refs.heads['feature/pricing'] = cFeat.hash;
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      if (r.mergeState) return { passed: false, feedback: 'Merge is still in progress. Resolve the conflict, `git add pricing.txt`, and commit.' };
      const head = resolveHeadCommitHash(r)!;
      const headObj = r.objects[head];
      const files = treeToWorkingTree(r, head);
      if (headObj?.type === 'commit' && headObj.parents.length === 2 && !files['pricing.txt']?.includes('<<<<<<<')) {
        return { passed: true, feedback: 'Conflict resolved cleanly and 2-parent merge commit recorded!' };
      }
      return { passed: false, feedback: 'Merge `feature/pricing` into `main`, resolve `pricing.txt`, and commit.' };
    },
  },

  // Module 5
  {
    id: 'm5-remote-push',
    moduleId: 'm5',
    moduleTitle: 'Remote Repositories',
    moduleOrder: 5,
    order: 11,
    title: 'Push and Set Upstream',
    difficulty: 'Beginner',
    xp: 95,
    summary: 'Publish local commits to a remote repository and configure tracking.',
    explanation: [
      'Your local repository is connected to a simulated remote named `origin`.',
      'You created a new branch `feature/api`, but `origin` doesn’t have it yet. Use `git push -u origin feature/api` to publish it and link upstream tracking.',
    ],
    task: 'Push `feature/api` to `origin` and set upstream tracking.',
    hints: ['Try `git push` first to see Git’s helpful upstream error.', 'Run `git push -u origin feature/api`.'],
    commonMistakes: ['Running `git push` on a brand-new branch without `-u origin <branch>` fails until upstream is set.'],
    takeaway: '`-u` (`--set-upstream`) links your local branch to `origin/<branch>` so future `git push` / `git pull` need no arguments.',
    suggestedCommands: ['git push -u origin feature/api'],
    setup: () => {
      const origin = createEmptyRepo('origin', 'project', true);
      origin.bare = true;
      const c1 = seedInitialCommit(origin, { 'README.md': '# API\n' }, 'Initial commit', 1700000100);
      const local = createEmptyRepo('local', 'project', true);
      local.objects = JSON.parse(JSON.stringify(origin.objects));
      local.refs.heads.main = c1.hash;
      local.refs.remotes.origin = { main: c1.hash };
      local.remotes.origin = { name: 'origin', url: 'https://github.com/playground/api.git', repoId: 'origin' };
      local.upstreams.main = { remote: 'origin', branch: 'main' };
      const b = createBlob('export const api = true;\n');
      local.objects[b.hash] = b;
      const tree = writeTreeFromFiles(local.objects, { 'README.md': { hash: createBlob('# API\n').hash, mode: '100644' }, 'api.js': { hash: b.hash, mode: '100644' } });
      local.objects[createBlob('# API\n').hash] = createBlob('# API\n');
      const sig = makeSignature(local, 1700000200);
      const c2 = createCommitObject({ tree, parents: [c1.hash], author: sig, committer: sig, message: 'Add api module' });
      local.objects[c2.hash] = c2;
      local.refs.heads['feature/api'] = c2.hash;
      local.HEAD = { type: 'symbolic', ref: 'refs/heads/feature/api' };
      local.index = treeToIndexMap(local, c2.hash);
      local.workingTree = treeToWorkingTree(local, c2.hash);
      const u = createUniverse(local);
      u.repos.origin = origin;
      return u;
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const origin = u.repos.origin;
      const pushed = origin?.refs.heads['feature/api'] === r.refs.heads['feature/api'];
      const tracked = r.upstreams['feature/api']?.remote === 'origin';
      return pushed && tracked
        ? { passed: true, feedback: 'Pushed `feature/api` to `origin` and configured upstream tracking!' }
        : { passed: false, feedback: 'Push `feature/api` to `origin` with `-u` (`git push -u origin feature/api`).' };
    },
  },
  {
    id: 'm5-fetch-vs-pull',
    moduleId: 'm5',
    moduleTitle: 'Remote Repositories',
    moduleOrder: 5,
    order: 12,
    title: 'Fetch vs Pull',
    difficulty: 'Intermediate',
    xp: 100,
    summary: 'Inspect remote updates safely with fetch before integrating.',
    explanation: [
      'A teammate pushed a new commit to `origin/main`.',
      '`git fetch` downloads the remote commit into `origin/main` without changing your local `main`. `git pull` fetches AND merges into your current branch.',
    ],
    task: 'Bring the changes from `origin/main` into your local `main` branch.',
    hints: ['Run `git fetch` and inspect the graph.', 'Then run `git merge origin/main` (or `git pull`).'],
    commonMistakes: ['Assuming `git status` knows about remote commits before running `git fetch`.'],
    takeaway: '`git pull` = `git fetch` + `git merge` (or `--rebase`).',
    suggestedCommands: ['git fetch', 'git log --all --oneline', 'git merge origin/main'],
    setup: () => {
      const origin = createEmptyRepo('origin', 'project', true);
      origin.bare = true;
      const c1 = seedInitialCommit(origin, { 'README.md': '# Team\n' }, 'Initial commit', 1700000100);
      const local = createEmptyRepo('local', 'project', true);
      local.objects = JSON.parse(JSON.stringify(origin.objects));
      local.refs.heads.main = c1.hash;
      local.refs.remotes.origin = { main: c1.hash };
      local.remotes.origin = { name: 'origin', url: 'https://github.com/playground/team.git', repoId: 'origin' };
      local.upstreams.main = { remote: 'origin', branch: 'main' };
      local.index = treeToIndexMap(local, c1.hash);
      local.workingTree = treeToWorkingTree(local, c1.hash);

      // Teammate pushes c2 to origin
      seedInitialCommit(origin, { 'README.md': '# Team\n', 'hotfix.js': 'export const ok = true;\n' }, 'Teammate hotfix', 1700000200, { name: 'Alice' });
      const u = createUniverse(local);
      u.repos.origin = origin;
      return u;
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const origin = u.repos.origin;
      return r.refs.heads.main === origin?.refs.heads.main
        ? { passed: true, feedback: 'Local `main` is now synchronized with `origin/main`!' }
        : { passed: false, feedback: 'Local `main` is still behind `origin/main`. Run `git fetch` + `git merge origin/main` (or `git pull`).' };
    },
  },

  // Module 6
  {
    id: 'm6-reset-modes',
    moduleId: 'm6',
    moduleTitle: 'Undoing Mistakes',
    moduleOrder: 6,
    order: 13,
    title: 'Soft vs Mixed vs Hard Reset',
    difficulty: 'Intermediate',
    xp: 110,
    summary: 'Move the current branch pointer back and control staging/working areas.',
    explanation: [
      '`git reset --soft HEAD~1` moves the branch back 1 commit while keeping the changes staged.',
      '`--mixed` (default) unstages them; `--hard` discards them from the working directory too.',
    ],
    task: 'Undo the last commit (“WIP typo”) and keep its changes staged.',
    hints: ['Inspect `git log --oneline` first.', 'Run `git reset --soft HEAD~1`.'],
    commonMistakes: ['Using `--hard` when you actually wanted to keep and fix your recent edits.'],
    takeaway: 'Soft reset lets you repackage or amend recent commits without losing work.',
    suggestedCommands: ['git log --oneline', 'git reset --soft HEAD~1', 'git status'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      seedInitialCommit(repo, { 'app.js': 'const a = 1;\n' }, 'Add feature A', 1700000100);
      seedInitialCommit(repo, { 'app.js': 'const a = 1;\nconst b = 2;\n' }, 'WIP typo', 1700000200);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r)!;
      const headObj = r.objects[head];
      const hasStagedApp = r.index['app.js']?.[0]?.hash !== treeToIndexMap(r, head)['app.js']?.[0]?.hash;
      return headObj?.type === 'commit' && headObj.message === 'Add feature A' && hasStagedApp
        ? { passed: true, feedback: 'Perfect! HEAD moved back to "Add feature A" while your changes stayed staged.' }
        : { passed: false, feedback: 'Use `git reset --soft HEAD~1` to move HEAD back one commit while keeping changes staged.' };
    },
  },
  {
    id: 'm6-reflog-recovery',
    moduleId: 'm6',
    moduleTitle: 'Undoing Mistakes',
    moduleOrder: 6,
    order: 14,
    title: 'Recover Lost Commits with Reflog',
    difficulty: 'Intermediate',
    xp: 130,
    summary: 'Rescue commits after an accidental git reset --hard.',
    explanation: [
      'Git keeps a local safety log (`git reflog`) of every time HEAD or a branch tip moved.',
      'Even after `git reset --hard`, the "lost" commit still exists in the object database until garbage collection.',
    ],
    task: 'Find the lost commit “Important feature” and move `main` back to it.',
    hints: ['Run `git reflog`.', 'Find the entry for "Important feature" (e.g. `HEAD@{1}`) and run `git reset --hard HEAD@{1}` (or use its SHA).'],
    commonMistakes: ['Panicking and recreating code from scratch instead of checking `git reflog`.'],
    takeaway: 'As long as work was committed once, `git reflog` can almost always bring it back.',
    suggestedCommands: ['git reflog', 'git reset --hard HEAD@{1}'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      const c1 = seedInitialCommit(repo, { 'core.js': 'export const core = 1;\n' }, 'Initial core', 1700000100);
      const c2 = seedInitialCommit(repo, { 'core.js': 'export const core = 2;\n', 'important.js': 'export const gold = true;\n' }, 'Important feature', 1700000200);
      // Simulate accidental reset --hard HEAD~1
      repo.refs.heads.main = c1.hash;
      repo.index = treeToIndexMap(repo, c1.hash);
      repo.workingTree = treeToWorkingTree(repo, c1.hash);
      repo.reflog.unshift({
        id: 'reset-accidental',
        ref: 'HEAD',
        oldHash: c2.hash,
        newHash: c1.hash,
        action: 'reset',
        message: 'moving to HEAD~1',
        timestamp: 1700000300,
      });
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r)!;
      const obj = r.objects[head];
      return obj?.type === 'commit' && obj.message === 'Important feature'
        ? { passed: true, feedback: 'Recovered! "Important feature" is back at the tip of `main`.' }
        : { passed: false, feedback: 'Check `git reflog` and reset `main` to the "Important feature" commit.' };
    },
  },
  {
    id: 'm6-revert',
    moduleId: 'm6',
    moduleTitle: 'Undoing Mistakes',
    moduleOrder: 6,
    order: 15,
    title: 'Safe Undo with git revert',
    difficulty: 'Intermediate',
    xp: 115,
    summary: 'Undo a public commit by adding an inverse commit instead of rewriting history.',
    explanation: [
      'When a broken commit has already been pushed to a shared branch, `git reset` would rewrite history and break teammates.',
      '`git revert` creates a new commit that applies the exact opposite diff, keeping history linear and safe.',
    ],
    task: 'Safely revert the latest commit (“Broken feature”) on `main`.',
    hints: ['Check `git log --oneline` first.', 'Run `git revert HEAD` to create the inverse commit.'],
    commonMistakes: ['Using `git reset --hard` on shared branches rewrites commits others already pulled.'],
    takeaway: '`git revert` adds forward history to cancel an older commit safely.',
    suggestedCommands: ['git log --oneline', 'git revert HEAD'],
    setup: () => {
      const repo = createEmptyRepo('local', 'service', true);
      seedInitialCommit(repo, { 'feature.js': 'export const ok = true;\n' }, 'Stable v1', 1700000100);
      seedInitialCommit(repo, { 'feature.js': 'export const ok = false; // BUG\n' }, 'Broken feature', 1700000200);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r)!;
      const commits = listCommitsReachable(r, [head]);
      const files = treeToWorkingTree(r, head);
      return commits.length >= 3 && files['feature.js']?.includes('ok = true')
        ? { passed: true, feedback: 'Safely reverted! History preserved and `feature.js` restored.' }
        : { passed: false, feedback: 'Run `git revert HEAD` so a new revert commit restores `ok = true`.' };
    },
  },

  // Module 7
  {
    id: 'm7-rebase',
    moduleId: 'm7',
    moduleTitle: 'Advanced History Management',
    moduleOrder: 7,
    order: 16,
    title: 'Linear History with git rebase',
    difficulty: 'Intermediate',
    xp: 120,
    summary: 'Replay feature commits cleanly on top of an updated main branch.',
    explanation: [
      '`git rebase main` takes your feature branch commits and replays them one by one on top of the latest `main` commit, creating brand-new commit hashes.',
      'This produces a clean, linear history without extra merge commits.',
    ],
    task: 'You are on `feature/search`. Rebase it onto `main`.',
    hints: ['Run `git rebase main`.', 'Look at the Commit Graph to see your commit replayed on top of `main`.'],
    commonMistakes: ['Never rebase commits that have already been pushed to a shared branch other teammates depend on!'],
    takeaway: 'Rebase rewrites local branch history by replaying commits onto a new base commit.',
    suggestedCommands: ['git rebase main'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      const c1 = seedInitialCommit(repo, { 'app.js': 'const app = 1;\n' }, 'Initial commit', 1700000100);
      seedInitialCommit(repo, { 'app.js': 'const app = 1;\n', 'README.md': '# Docs\n' }, 'Update README on main', 1700000200);

      const b = createBlob('export const search = () => [];\n');
      repo.objects[b.hash] = b;
      const tree = writeTreeFromFiles(repo.objects, { 'app.js': { hash: createBlob('const app = 1;\n').hash, mode: '100644' }, 'search.js': { hash: b.hash, mode: '100644' } });
      repo.objects[createBlob('const app = 1;\n').hash] = createBlob('const app = 1;\n');
      const sig = makeSignature(repo, 1700000250);
      const feat = createCommitObject({ tree, parents: [c1.hash], author: sig, committer: sig, message: 'Add search module' });
      repo.objects[feat.hash] = feat;
      repo.refs.heads['feature/search'] = feat.hash;
      repo.HEAD = { type: 'symbolic', ref: 'refs/heads/feature/search' };
      repo.index = treeToIndexMap(repo, feat.hash);
      repo.workingTree = treeToWorkingTree(repo, feat.hash);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const featH = r.refs.heads['feature/search'];
      const mainH = r.refs.heads.main;
      const featObj = featH ? r.objects[featH] : null;
      return featObj?.type === 'commit' && featObj.parents[0] === mainH
        ? { passed: true, feedback: 'Rebased! `feature/search` now sits directly on top of `main`.' }
        : { passed: false, feedback: 'Run `git rebase main` while on `feature/search`.' };
    },
  },
  {
    id: 'm7-cherry-pick',
    moduleId: 'm7',
    moduleTitle: 'Advanced History Management',
    moduleOrder: 7,
    order: 17,
    title: 'Port a Single Fix with cherry-pick',
    difficulty: 'Intermediate',
    xp: 120,
    summary: 'Copy one specific commit from another branch without merging the whole branch.',
    explanation: [
      'A critical bugfix (`hotfix.js`) was committed on `experimental`, which is not ready to merge.',
      '`git cherry-pick <hash>` copies just that commit’s diff onto your current branch (`main`).',
    ],
    task: 'Find the commit hash for "Fix null pointer" on `experimental` and cherry-pick it onto `main`.',
    hints: ['Run `git log --all --oneline` to find the hash.', 'Run `git cherry-pick <hash>`.'],
    commonMistakes: ['Cherry-picking creates a new commit with a different SHA-1 hash even though the diff is the same.'],
    takeaway: '`git cherry-pick` is ideal for backporting hotfixes across release branches.',
    suggestedCommands: ['git log --all --oneline', 'git cherry-pick <hash>'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      const c1 = seedInitialCommit(repo, { 'app.js': 'const app = 1;\n' }, 'Initial release', 1700000100);
      const exp1Blob = createBlob('const wip = true;\n');
      repo.objects[exp1Blob.hash] = exp1Blob;
      const t1 = writeTreeFromFiles(repo.objects, { 'app.js': { hash: createBlob('const app = 1;\n').hash, mode: '100644' }, 'wip.js': { hash: exp1Blob.hash, mode: '100644' } });
      repo.objects[createBlob('const app = 1;\n').hash] = createBlob('const app = 1;\n');
      const sig = makeSignature(repo, 1700000200);
      const e1 = createCommitObject({ tree: t1, parents: [c1.hash], author: sig, committer: sig, message: 'Unfinished experiment' });
      repo.objects[e1.hash] = e1;

      const fixBlob = createBlob('export const safe = true;\n');
      repo.objects[fixBlob.hash] = fixBlob;
      const t2 = writeTreeFromFiles(repo.objects, {
        'app.js': { hash: createBlob('const app = 1;\n').hash, mode: '100644' },
        'wip.js': { hash: exp1Blob.hash, mode: '100644' },
        'fix.js': { hash: fixBlob.hash, mode: '100644' },
      });
      const e2 = createCommitObject({ tree: t2, parents: [e1.hash], author: sig, committer: sig, message: 'Fix null pointer' });
      repo.objects[e2.hash] = e2;
      repo.refs.heads.experimental = e2.hash;
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const mainH = r.refs.heads.main;
      const files = treeToWorkingTree(r, mainH);
      return files['fix.js'] !== undefined && files['wip.js'] === undefined
        ? { passed: true, feedback: 'Cherry-picked! Only the fix landed on `main` without the unfinished WIP.' }
        : { passed: false, feedback: 'Cherry-pick only the "Fix null pointer" commit onto `main`.' };
    },
  },

  // Module 8
  {
    id: 'm8-tags-release',
    moduleId: 'm8',
    moduleTitle: 'Professional Collaboration',
    moduleOrder: 8,
    order: 18,
    title: 'Release Tagging',
    difficulty: 'Intermediate',
    xp: 110,
    summary: 'Mark releases with annotated tags.',
    explanation: [
      'Tags mark milestone commits like `v1.0.0`. Annotated tags (`git tag -a v1.0.0 -m "..."`) store tagger metadata and a message.',
    ],
    task: 'Create an annotated tag `v1.0.0` on `main`.',
    hints: ['Run `git tag -a v1.0.0 -m "Release 1.0.0"`.'],
    commonMistakes: ['Unlike branches, tags do not move when you make new commits.'],
    takeaway: 'Use annotated tags for official releases so `git describe` and release notes have metadata.',
    suggestedCommands: ['git tag -a v1.0.0 -m "Release 1.0.0"'],
    setup: () => {
      const repo = createEmptyRepo('local', 'release-app', true);
      seedInitialCommit(repo, { 'package.json': '{"version":"1.0.0"}\n' }, 'Prepare release 1.0.0', 1700000100);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const tagTarget = r.refs.tags['v1.0.0'];
      const obj = tagTarget ? r.objects[tagTarget] : null;
      return obj?.type === 'tag'
        ? { passed: true, feedback: 'Annotated tag `v1.0.0` created on the release commit!' }
        : { passed: false, feedback: 'Create an annotated tag named `v1.0.0` (`git tag -a v1.0.0 -m "..."`).' };
    },
  },
  {
    id: 'm8-squash-merge',
    moduleId: 'm8',
    moduleTitle: 'Professional Collaboration',
    moduleOrder: 8,
    order: 19,
    title: 'Squash Merge Pull Requests',
    difficulty: 'Intermediate',
    xp: 120,
    summary: 'Collapse noisy feature branch commits into one clean commit on main.',
    explanation: [
      'Teams often keep `main` clean by combining all commits of a Pull Request into a single commit via `git merge --squash <branch>`.',
      'Unlike a normal merge, `--squash` stages the combined diff without committing or recording a second parent, letting you make one crisp commit.',
    ],
    task: 'Squash-merge `feature/ui` into `main` and commit the combined result.',
    hints: ['Run `git merge --squash feature/ui`.', 'Run `git commit -m "Add UI components"`.'],
    commonMistakes: ['Forgetting to run `git commit` after `git merge --squash` leaves changes staged but uncommitted.'],
    takeaway: 'Squash merging keeps `main` readable as one commit per feature.',
    suggestedCommands: ['git merge --squash feature/ui', 'git commit -m "Add UI components"'],
    setup: () => {
      const repo = createEmptyRepo('local', 'ui-kit', true);
      const c1 = seedInitialCommit(repo, { 'index.js': 'export {};\n' }, 'Initial repo', 1700000100);
      const b1 = createBlob('export const Button = () => "<button/>";\n');
      const b2 = createBlob('export const Button = () => "<button class=btn/>";\n');
      repo.objects[b1.hash] = b1;
      repo.objects[b2.hash] = b2;
      const idxBlob = createBlob('export {};\n');
      repo.objects[idxBlob.hash] = idxBlob;
      const t1 = writeTreeFromFiles(repo.objects, { 'index.js': { hash: idxBlob.hash, mode: '100644' }, 'button.js': { hash: b1.hash, mode: '100644' } });
      const t2 = writeTreeFromFiles(repo.objects, { 'index.js': { hash: idxBlob.hash, mode: '100644' }, 'button.js': { hash: b2.hash, mode: '100644' } });
      const sig = makeSignature(repo, 1700000200);
      const f1 = createCommitObject({ tree: t1, parents: [c1.hash], author: sig, committer: sig, message: 'wip button' });
      const f2 = createCommitObject({ tree: t2, parents: [f1.hash], author: sig, committer: sig, message: 'fix button class' });
      repo.objects[f1.hash] = f1;
      repo.objects[f2.hash] = f2;
      repo.refs.heads['feature/ui'] = f2.hash;
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const mainH = r.refs.heads.main;
      const mainObj = mainH ? r.objects[mainH] : null;
      const files = treeToWorkingTree(r, mainH);
      return (
        getHeadBranchName(r) === 'main' &&
        mainObj?.type === 'commit' &&
        mainObj.parents.length === 1 &&
        files['button.js']?.includes('class=btn')
      )
        ? { passed: true, feedback: 'Clean squash merge! `main` gained one crisp single-parent commit.' }
        : { passed: false, feedback: 'Run `git merge --squash feature/ui` and then `git commit -m "..."` on `main`.' };
    },
  },

  // Module 9
  {
    id: 'm9-stash',
    moduleId: 'm9',
    moduleTitle: 'Advanced Git Tools',
    moduleOrder: 9,
    order: 20,
    title: 'Temporarily Shelve Work with git stash',
    difficulty: 'Intermediate',
    xp: 110,
    summary: 'Save dirty edits, switch branches cleanly, and restore them later.',
    explanation: [
      'You are halfway through editing `draft.js` on `main`, and need a clean working directory to switch to `hotfix`.',
      '`git stash` saves your uncommitted edits onto a stack and cleans your working tree.',
    ],
    task: 'Stash your uncommitted changes, switch to `hotfix`, and pop the stash back.',
    hints: ['Run `git stash`.', 'Run `git switch hotfix`.', 'Run `git stash pop`.'],
    commonMistakes: ['`git stash apply` keeps the entry on the stash list; `git stash pop` applies AND removes it.'],
    takeaway: '`git stash` lets you context-switch cleanly without making messy WIP commits.',
    suggestedCommands: ['git stash', 'git switch hotfix', 'git stash pop'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      const c1 = seedInitialCommit(repo, { 'draft.js': 'export const step = 1;\n' }, 'Initial commit', 1700000100);
      repo.refs.heads.hotfix = c1.hash;
      repo.workingTree['draft.js'] = 'export const step = 2; // WIP\n';
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      return (
        getHeadBranchName(r) === 'hotfix' &&
        r.workingTree['draft.js']?.includes('WIP') &&
        r.stashes.length === 0
      )
        ? { passed: true, feedback: 'Switched to `hotfix` and popped your stashed edits right back!' }
        : { passed: false, feedback: 'Stash your edits, switch to `hotfix`, and run `git stash pop`.' };
    },
  },
  {
    id: 'm9-bisect',
    moduleId: 'm9',
    moduleTitle: 'Advanced Git Tools',
    moduleOrder: 9,
    order: 21,
    title: 'Binary Search Bugs with git bisect',
    difficulty: 'Advanced',
    xp: 140,
    summary: 'Pinpoint the exact commit that introduced a regression in O(log N) steps.',
    explanation: [
      'When a bug hides across dozens of commits, `git bisect` performs binary search between a known good commit (`v1.0`) and a broken commit (`HEAD`).',
      'At each midpoint, inspect `status.txt` and tell Git whether that revision is `good` or `bad`.',
    ],
    task: 'Start bisect from `HEAD` (bad) to `v1.0` (good), locate the first commit with `BUG=true`, tag it `culprit`, and run `git bisect reset`.',
    hints: [
      'Run `git bisect start HEAD v1.0`.',
      'Check `cat status.txt` at the midpoint (`Refactor math` has `BUG=true`), then run `git bisect bad`.',
      'Tag the identified commit with `git tag culprit HEAD` and end bisect with `git bisect reset`.',
    ],
    commonMistakes: ['Forgetting `git bisect reset` leaves HEAD detached in bisect mode.'],
    takeaway: '`git bisect` finds regressions exponentially faster than checking commits one by one.',
    suggestedCommands: ['git bisect start HEAD v1.0', 'git bisect bad', 'git tag culprit HEAD', 'git bisect reset'],
    setup: () => {
      const repo = createEmptyRepo('local', 'calc', true);
      const c1 = seedInitialCommit(repo, { 'status.txt': 'BUG=false\n' }, 'v1.0 release', 1700000100);
      repo.refs.tags['v1.0'] = c1.hash;
      seedInitialCommit(repo, { 'status.txt': 'BUG=false\n' }, 'Add UI', 1700000200);
      seedInitialCommit(repo, { 'status.txt': 'BUG=true\n' }, 'Refactor math', 1700000300);
      seedInitialCommit(repo, { 'status.txt': 'BUG=true\n' }, 'Polish docs', 1700000400);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const tagH = r.refs.tags.culprit;
      const obj = tagH ? r.objects[tagH] : null;
      return !r.bisectState && obj?.type === 'commit' && obj.message === 'Refactor math'
        ? { passed: true, feedback: 'Culprit isolated ("Refactor math") and bisect exited cleanly!' }
        : { passed: false, feedback: 'Tag the "Refactor math" commit as `culprit` and run `git bisect reset`.' };
    },
  },
  {
    id: 'm9-worktree',
    moduleId: 'm9',
    moduleTitle: 'Advanced Git Tools',
    moduleOrder: 9,
    order: 22,
    title: 'Parallel Workspaces with git worktree',
    difficulty: 'Advanced',
    xp: 120,
    summary: 'Check out multiple branches simultaneously in separate virtual directories.',
    explanation: [
      '`git worktree` lets you inspect or work on a second branch (such as an urgent `hotfix`) in a separate folder without stashing or cloning.',
    ],
    task: 'List your current worktrees and add a new virtual worktree at `../hotfix-wt` for the `hotfix` branch.',
    hints: ['Run `git worktree list`.', 'Run `git worktree add ../hotfix-wt hotfix`.'],
    commonMistakes: ['Git prevents checking out the exact same branch in two worktrees at once.'],
    takeaway: 'Worktrees let you keep long-running builds or reviews open alongside new work.',
    suggestedCommands: ['git worktree list', 'git worktree add ../hotfix-wt hotfix'],
    setup: () => {
      const repo = createEmptyRepo('local', 'app', true);
      const c1 = seedInitialCommit(repo, { 'app.js': 'const v = 1;\n' }, 'Initial commit', 1700000100);
      repo.refs.heads.hotfix = c1.hash;
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      return r.worktrees.some((w) => w.branch === 'hotfix')
        ? { passed: true, feedback: 'Worktree created for `hotfix` alongside `main`!' }
        : { passed: false, feedback: 'Add a worktree for the `hotfix` branch (`git worktree add ../hotfix-wt hotfix`).' };
    },
  },

  // Module 10
  {
    id: 'm10-internals',
    moduleId: 'm10',
    moduleTitle: 'Git Internals',
    moduleOrder: 10,
    order: 23,
    title: 'Explore Objects with Plumbing Commands',
    difficulty: 'Advanced',
    xp: 150,
    summary: 'Inspect blobs, trees, and commits directly using cat-file and hash-object.',
    explanation: [
      'Under the hood, Git is a content-addressable key-value store.',
      'Plumbing commands like `git cat-file -p HEAD`, `git ls-tree HEAD`, and `git hash-object <file>` expose the raw blobs, trees, and commits.',
    ],
    task: 'Inspect the current commit, then store the contents of a new file called `secret.txt` as a Git object.',
    hints: [
      'Run `git cat-file -p HEAD` to view the commit object.',
      'Run `echo "hello plumbing" > secret.txt`.',
      'Run `git hash-object -w secret.txt`.',
    ],
    commonMistakes: ['Forgetting `-w` on `git hash-object` computes the hash without writing the blob to `.git/objects`.'],
    takeaway: 'Every file is a Blob, every folder is a Tree, and every snapshot is a Commit — all addressed by SHA-1.',
    suggestedCommands: ['git cat-file -p HEAD', 'echo "hello plumbing" > secret.txt', 'git hash-object -w secret.txt'],
    setup: () => {
      const repo = createEmptyRepo('local', 'internals', true);
      seedInitialCommit(repo, { 'hello.txt': 'hello world\n' }, 'Root commit', 1700000100);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const hasSecretFile = r.workingTree['secret.txt'] !== undefined;
      const blobs = Object.values(r.objects).filter((o) => o.type === 'blob');
      const hasWrittenBlob = hasSecretFile && blobs.some((b) => b.type === 'blob' && b.content === r.workingTree['secret.txt']);
      return hasWrittenBlob
        ? { passed: true, feedback: 'Object written directly to the database! You just used Git plumbing.' }
        : { passed: false, feedback: 'Create `secret.txt` and store its blob in the database with `git hash-object -w secret.txt`.' };
    },
  },
  {
    id: 'm10-merge-base-fsck',
    moduleId: 'm10',
    moduleTitle: 'Git Internals',
    moduleOrder: 10,
    order: 24,
    title: 'Ancestry & Plumbing Refs (merge-base, update-ref, fsck)',
    difficulty: 'Advanced',
    xp: 160,
    summary: 'Compute common ancestors, write refs with plumbing, and inspect dangling objects.',
    explanation: [
      '`git merge-base <A> <B>` finds the lowest common ancestor commit used during 3-way merges and rebases.',
      '`git update-ref` updates branch pointers directly in `.git/refs/`, and `git fsck` verifies object connectivity across `.git/objects`.',
    ],
    task: 'Find the common ancestor of `main` and `feature`, create a ref `refs/heads/base-copy` pointing to `main~1` using `git update-ref`, and run `git fsck`.',
    hints: [
      'Run `git merge-base main feature`.',
      'Run `git update-ref refs/heads/base-copy main~1`.',
      'Run `git fsck`.',
    ],
    commonMistakes: ['`git branch` is porcelain; under the hood it simply writes a 40-char SHA via `update-ref`.'],
    takeaway: 'Every Git merge and branch operation builds on DAG ancestry (`merge-base`) and ref pointers (`update-ref`).',
    suggestedCommands: ['git merge-base main feature', 'git update-ref refs/heads/base-copy main~1', 'git fsck'],
    setup: () => {
      const repo = createEmptyRepo('local', 'dag', true);
      const c1 = seedInitialCommit(repo, { 'base.txt': 'v1\n' }, 'Common base', 1700000100);
      seedInitialCommit(repo, { 'base.txt': 'v1\n', 'main.txt': 'm\n' }, 'Main commit', 1700000200);
      const b = createBlob('f\n');
      const baseB = createBlob('v1\n');
      repo.objects[b.hash] = b;
      repo.objects[baseB.hash] = baseB;
      const t = writeTreeFromFiles(repo.objects, { 'base.txt': { hash: baseB.hash, mode: '100644' }, 'feat.txt': { hash: b.hash, mode: '100644' } });
      const sig = makeSignature(repo, 1700000250);
      const f = createCommitObject({ tree: t, parents: [c1.hash], author: sig, committer: sig, message: 'Feature commit' });
      repo.objects[f.hash] = f;
      repo.refs.heads.feature = f.hash;
      const orphan = createBlob('dangling draft\n');
      repo.objects[orphan.hash] = orphan;
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const mainCommit = r.objects[r.refs.heads.main];
      const baseHash = mainCommit?.type === 'commit' ? mainCommit.parents[0] : null;
      return baseHash && r.refs.heads['base-copy'] === baseHash
        ? { passed: true, feedback: 'Created plumbing ref `base-copy` at the common ancestor and verified database integrity!' }
        : { passed: false, feedback: 'Run `git update-ref refs/heads/base-copy main~1` to point `base-copy` at the common ancestor.' };
    },
  },
];
