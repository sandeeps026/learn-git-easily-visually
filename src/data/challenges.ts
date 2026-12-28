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
import type { Difficulty } from './lessons';

export interface ChallengeDefinition {
  id: string;
  title: string;
  category: string;
  difficulty: Difficulty;
  xp: number;
  scenario: string;
  goal: string;
  hints: string[];
  recommendedWorkflow: string;
  securityNote?: string;
  setup: () => SimulationUniverse;
  validate: (u: SimulationUniverse) => { passed: boolean; feedback: string };
}

export const CHALLENGES: ChallengeDefinition[] = [
  {
    id: 'ch-wrong-branch',
    title: 'Committed to the Wrong Branch',
    category: 'Branch Recovery',
    difficulty: 'Beginner',
    xp: 120,
    scenario:
      'You accidentally committed "Add analytics tracker" directly onto `main` instead of creating a `feature/analytics` branch.',
    goal: 'Move the commit onto a new branch `feature/analytics` and reset `main` back to the initial commit.',
    hints: [
      'First create the branch while `main` still points to the new commit: `git branch feature/analytics`.',
      'Then move `main` back one commit: `git reset --hard HEAD~1`.',
      'Optionally switch to `feature/analytics` to continue working.',
    ],
    recommendedWorkflow:
      'Create the new branch at the current tip first (`git branch feature/analytics`), then `git reset --hard HEAD~1` on `main`.',
    setup: () => {
      const repo = createEmptyRepo('local', 'webapp', true);
      seedInitialCommit(repo, { 'index.html': '<h1>App</h1>\n' }, 'Initial production build', 1700000100);
      seedInitialCommit(
        repo,
        { 'index.html': '<h1>App</h1>\n', 'analytics.js': 'export const track = () => {};\n' },
        'Add analytics tracker',
        1700000200
      );
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const mainH = r.refs.heads.main;
      const featH = r.refs.heads['feature/analytics'];
      const mainObj = mainH ? r.objects[mainH] : null;
      const featObj = featH ? r.objects[featH] : null;
      if (
        mainObj?.type === 'commit' &&
        mainObj.message === 'Initial production build' &&
        featObj?.type === 'commit' &&
        featObj.message === 'Add analytics tracker'
      ) {
        return { passed: true, feedback: 'Clean fix! `main` is restored and `feature/analytics` has your commit.' };
      }
      return { passed: false, feedback: '`main` should point to "Initial production build" and `feature/analytics` should have "Add analytics tracker".' };
    },
  },
  {
    id: 'ch-deleted-branch',
    title: 'Rescue a Deleted Branch',
    category: 'Recovery',
    difficulty: 'Intermediate',
    xp: 150,
    scenario:
      'A teammate ran `git branch -D feature/payments` before merging it. That branch had the commit "Stripe webhook handler".',
    goal: 'Find the orphaned commit in `git reflog` and recreate the branch `feature/payments` pointing to it.',
    hints: [
      'Run `git reflog` to locate the commit hash before switching back to `main`.',
      'Run `git branch feature/payments <commit-hash>` (or `git checkout -b feature/payments <hash>`).',
    ],
    recommendedWorkflow: 'Inspect `git reflog`, copy the commit hash, and recreate the branch with `git branch <name> <hash>`.',
    setup: () => {
      const repo = createEmptyRepo('local', 'billing', true);
      const c1 = seedInitialCommit(repo, { 'server.js': 'console.log("up");\n' }, 'Initial server', 1700000100);
      const b = createBlob('export function handleWebhook() { return 200; }\n');
      repo.objects[b.hash] = b;
      const t = writeTreeFromFiles(repo.objects, {
        'server.js': { hash: createBlob('console.log("up");\n').hash, mode: '100644' },
        'webhook.js': { hash: b.hash, mode: '100644' },
      });
      repo.objects[createBlob('console.log("up");\n').hash] = createBlob('console.log("up");\n');
      const sig = makeSignature(repo, 1700000200);
      const c2 = createCommitObject({ tree: t, parents: [c1.hash], author: sig, committer: sig, message: 'Stripe webhook handler' });
      repo.objects[c2.hash] = c2;
      // Record reflog history as if user committed on feature/payments then switched to main and deleted it
      repo.reflog.unshift({
        id: 'rf-1',
        ref: 'HEAD',
        oldHash: c1.hash,
        newHash: c2.hash,
        action: 'commit',
        message: 'Stripe webhook handler',
        timestamp: 1700000200,
      });
      repo.reflog.unshift({
        id: 'rf-2',
        ref: 'HEAD',
        oldHash: c2.hash,
        newHash: c1.hash,
        action: 'checkout',
        message: 'moving from feature/payments to main',
        timestamp: 1700000300,
      });
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const h = r.refs.heads['feature/payments'];
      const obj = h ? r.objects[h] : null;
      return obj?.type === 'commit' && obj.message === 'Stripe webhook handler'
        ? { passed: true, feedback: 'Branch rescued! `feature/payments` points to the recovered commit.' }
        : { passed: false, feedback: 'Recreate `feature/payments` pointing to the "Stripe webhook handler" commit.' };
    },
  },
  {
    id: 'ch-leaked-secret',
    title: 'Remove a Leaked API Secret',
    category: 'Security & History',
    difficulty: 'Intermediate',
    xp: 160,
    scenario:
      'In the latest commit ("Add config"), an API key `API_KEY=sk_live_99999` was accidentally committed into `.env` and not yet pushed.',
    goal: 'Remove `.env` from the commit and working/staging area (or replace via `git commit --amend`) and add `.env` to `.gitignore`.',
    hints: [
      'Remove `.env` from Git tracking with `git rm .env` (or `git rm --cached .env`).',
      'Add `.env` to `.gitignore` (`echo ".env" > .gitignore && git add .gitignore`).',
      'Amend the latest commit (`git commit --amend -m "Add config without secrets"`).',
    ],
    recommendedWorkflow:
      'Use `git rm --cached .env`, ignore `.env` in `.gitignore`, and `git commit --amend` if unpushed. Crucially, ALWAYS rotate any exposed secret immediately!',
    securityNote:
      'IMPORTANT: Rewriting Git history only removes a secret from future fetches. If a secret was ever pushed to a remote or shared, consider it compromised and rotate/revoke it immediately.',
    setup: () => {
      const repo = createEmptyRepo('local', 'api-service', true);
      seedInitialCommit(repo, { 'index.js': 'console.log("api");\n' }, 'Initial commit', 1700000100);
      seedInitialCommit(
        repo,
        { 'index.html': '<h1>API</h1>\n', '.env': 'API_KEY=sk_live_99999\n' },
        'Add config',
        1700000200
      );
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r)!;
      const commits = listCommitsReachable(r, [head]);
      const anyHasEnv = commits.some((c) => treeToWorkingTree(r, c.hash)['.env'] !== undefined);
      const headFiles = treeToWorkingTree(r, head);
      if (!anyHasEnv && headFiles['.gitignore']?.includes('.env')) {
        return { passed: true, feedback: 'Secret scrubbed from commit history and `.env` ignored! Remember: always rotate leaked keys too.' };
      }
      return { passed: false, feedback: 'Ensure `.env` is absent from every reachable commit on `main` and `.gitignore` contains `.env`.' };
    },
  },
  {
    id: 'ch-behind-remote',
    title: 'Push Rejected: Branch Behind Remote',
    category: 'Remote Sync',
    difficulty: 'Intermediate',
    xp: 140,
    scenario:
      'You made a local commit "Add footer" on `main`, while Alice pushed "Update navbar" to `origin/main`. Your `git push` is rejected.',
    goal: 'Integrate Alice’s remote commit and successfully push your `main` branch to `origin`.',
    hints: [
      'Try `git push` to observe the non-fast-forward rejection.',
      'Run `git pull --rebase` (or `git pull` to merge).',
      'Run `git push` to publish both changes cleanly.',
    ],
    recommendedWorkflow: 'Run `git pull --rebase origin main` (or `git pull`) and then `git push`.',
    setup: () => {
      const origin = createEmptyRepo('origin', 'team-site', true);
      origin.bare = true;
      const c1 = seedInitialCommit(origin, { 'index.html': '<h1>Home</h1>\n' }, 'Initial commit', 1700000100);

      const local = createEmptyRepo('local', 'team-site', true);
      local.objects = JSON.parse(JSON.stringify(origin.objects));
      local.refs.heads.main = c1.hash;
      local.refs.remotes.origin = { main: c1.hash };
      local.remotes.origin = { name: 'origin', url: 'https://github.com/playground/team-site.git', repoId: 'origin' };
      local.upstreams.main = { remote: 'origin', branch: 'main' };
      local.index = treeToIndexMap(local, c1.hash);
      local.workingTree = treeToWorkingTree(local, c1.hash);

      // Local commit
      seedInitialCommit(local, { 'index.html': '<h1>Home</h1>\n', 'footer.html': '<footer>2026</footer>\n' }, 'Add footer', 1700000200);
      // Remote commit from Alice
      seedInitialCommit(origin, { 'index.html': '<h1>Home</h1>\n', 'nav.html': '<nav>Links</nav>\n' }, 'Update navbar', 1700000250, { name: 'Alice' });

      const u = createUniverse(local);
      u.repos.origin = origin;
      return u;
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const origin = u.repos.origin;
      if (!origin || r.refs.heads.main !== origin.refs.heads.main) {
        return { passed: false, feedback: '`origin/main` and local `main` are not synced yet. Pull and push!' };
      }
      const files = treeToWorkingTree(origin, origin.refs.heads.main);
      return files['footer.html'] && files['nav.html']
        ? { passed: true, feedback: 'Synced and pushed! Both navbar and footer are on `origin/main`.' }
        : { passed: false, feedback: 'Make sure both `footer.html` and `nav.html` exist on `origin/main`.' };
    },
  },
  {
    id: 'ch-broken-prod',
    title: 'Revert a Broken Production Commit',
    category: 'Undoing Mistakes',
    difficulty: 'Intermediate',
    xp: 140,
    scenario:
      'Commit "Enable experimental cache" broke production on `main` (which is already shared with the team, so rewriting history with reset is unsafe).',
    goal: 'Safely undo the broken commit on `main` by creating a revert commit using `git revert`.',
    hints: [
      'Inspect `git log --oneline` to find the hash of "Enable experimental cache".',
      'Run `git revert <hash>` (or `git revert HEAD` if it is the latest commit).',
    ],
    recommendedWorkflow: 'On shared branches like `main`, use `git revert <commit>` to add an inverse commit without rewriting history.',
    setup: () => {
      const repo = createEmptyRepo('local', 'prod-api', true);
      seedInitialCommit(repo, { 'cache.js': 'export const enabled = false;\n' }, 'Stable v1.0', 1700000100);
      seedInitialCommit(repo, { 'cache.js': 'export const enabled = true; // BUG\n' }, 'Enable experimental cache', 1700000200);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r)!;
      const commits = listCommitsReachable(r, [head]);
      const files = treeToWorkingTree(r, head);
      return commits.length >= 3 && files['cache.js']?.includes('enabled = false')
        ? { passed: true, feedback: 'Safely reverted! Production config is back to `enabled = false` without rewriting history.' }
        : { passed: false, feedback: 'Create a revert commit on `main` so `cache.js` returns to `enabled = false` and history has 3 commits.' };
    },
  },
  {
    id: 'ch-squash-wip',
    title: 'Squash Messy WIP Commits',
    category: 'History Cleanup',
    difficulty: 'Advanced',
    xp: 180,
    scenario:
      'Your `feature/checkout` branch has 4 messy commits ("wip 1", "wip 2", "fix typo", "done") on top of `main`.',
    goal: 'Combine the 4 feature commits into a single clean commit on `feature/checkout` before opening a PR.',
    hints: [
      'Option A: Run `git rebase -i main` and mark the 2nd, 3rd, and 4th commits as `squash` or `fixup`.',
      'Option B: Run `git reset --soft main` and then `git commit -m "Implement checkout"`.',
    ],
    recommendedWorkflow: 'Use `git rebase -i main` (marking follow-up commits as `squash`/`fixup`) or `git reset --soft main && git commit`.',
    setup: () => {
      const repo = createEmptyRepo('local', 'store', true);
      const base = seedInitialCommit(repo, { 'app.js': 'const store = 1;\n' }, 'Initial store', 1700000100);
      repo.HEAD = { type: 'symbolic', ref: 'refs/heads/feature/checkout' };
      repo.refs.heads['feature/checkout'] = base.hash;
      seedInitialCommit(repo, { 'app.js': 'const store = 1;\n', 'checkout.js': 'step 1\n' }, 'wip 1', 1700000200);
      seedInitialCommit(repo, { 'app.js': 'const store = 1;\n', 'checkout.js': 'step 1\nstep 2\n' }, 'wip 2', 1700000300);
      seedInitialCommit(repo, { 'app.js': 'const store = 1;\n', 'checkout.js': 'step 1\nstep 2\nstep 3\n' }, 'fix typo', 1700000400);
      seedInitialCommit(repo, { 'app.js': 'const store = 1;\n', 'checkout.js': 'complete checkout\n' }, 'done', 1700000500);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const mainH = r.refs.heads.main;
      const featH = r.refs.heads['feature/checkout'];
      const featObj = featH ? r.objects[featH] : null;
      const files = treeToWorkingTree(r, featH);
      return (
        getHeadBranchName(r) === 'feature/checkout' &&
        featObj?.type === 'commit' &&
        featObj.parents[0] === mainH &&
        files['checkout.js']?.includes('complete checkout')
      )
        ? { passed: true, feedback: 'Clean! All 4 WIP commits are squashed into 1 crisp commit on top of `main`.' }
        : { passed: false, feedback: '`feature/checkout` should have exactly 1 commit ahead of `main` containing the final `checkout.js`.' };
    },
  },
  {
    id: 'ch-bisect-bug',
    title: 'Hunt the Bug with git bisect',
    category: 'Debugging',
    difficulty: 'Advanced',
    xp: 180,
    scenario:
      'A bug ("BUG=true") was introduced somewhere in the last 5 commits on `main`. Check `config.txt` across commits using `git bisect`.',
    goal: 'Use `git bisect` to identify the exact first bad commit, then tag it as `bug-commit` and run `git bisect reset`.',
    hints: [
      'Run `git log --oneline` to find the oldest good commit (`v1.0`).',
      'Run `git bisect start HEAD <good-hash>`.',
      'At each step, run `cat config.txt`. If it has `BUG=true`, run `git bisect bad`; otherwise run `git bisect good`.',
      'Once Git reports the first bad commit, tag it with `git tag bug-commit <hash>` and run `git bisect reset`.',
    ],
    recommendedWorkflow: 'Use binary search (`git bisect start`, `good`, `bad`) to locate regressions in O(log N) steps.',
    setup: () => {
      const repo = createEmptyRepo('local', 'engine', true);
      const c1 = seedInitialCommit(repo, { 'config.txt': 'VERSION=1\nBUG=false\n' }, 'v1.0 clean release', 1700000100);
      repo.refs.tags['v1.0'] = c1.hash;
      seedInitialCommit(repo, { 'config.txt': 'VERSION=2\nBUG=false\n' }, 'Add logging', 1700000200);
      seedInitialCommit(repo, { 'config.txt': 'VERSION=3\nBUG=true\n' }, 'Refactor parser', 1700000300);
      seedInitialCommit(repo, { 'config.txt': 'VERSION=4\nBUG=true\n' }, 'Update styles', 1700000400);
      seedInitialCommit(repo, { 'config.txt': 'VERSION=5\nBUG=true\n' }, 'Add footer', 1700000500);
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const tagHash = r.refs.tags['bug-commit'];
      const obj = tagHash ? r.objects[tagHash] : null;
      return !r.bisectState && obj?.type === 'commit' && obj.message === 'Refactor parser'
        ? { passed: true, feedback: 'Bullseye! You identified "Refactor parser" as the first bad commit and reset bisect.' }
        : { passed: false, feedback: 'Tag the first bad commit ("Refactor parser") as `bug-commit` and end bisect with `git bisect reset`.' };
    },
  },
  {
    id: 'ch-merge-conflict',
    title: 'Two Developers Edited the Same Lines',
    category: 'Merge Conflicts',
    difficulty: 'Intermediate',
    xp: 150,
    scenario:
      'Both `main` and `feature/config` modified the port and timeout settings in `config.json`.',
    goal: 'Merge `feature/config` into `main`, resolve all conflict blocks cleanly in `config.json`, stage, and commit.',
    hints: [
      'Run `git merge feature/config`.',
      'Open `config.json` in the Files tab and resolve each conflict hunk cleanly (no `<<<<<<<` markers left).',
      'Run `git add config.json` and `git commit -m "Merge config updates"`.',
    ],
    recommendedWorkflow: 'Merge the branch, inspect every conflict hunk in the editor, stage with `git add`, and finish with `git commit`.',
    setup: () => {
      const repo = createEmptyRepo('local', 'server', true);
      const base = seedInitialCommit(
        repo,
        { 'config.json': '{\n  "port": 3000,\n  "env": "dev",\n  "timeout": 5000\n}\n' },
        'Initial config',
        1700000100
      );
      seedInitialCommit(
        repo,
        { 'config.json': '{\n  "port": 8080,\n  "env": "dev",\n  "timeout": 10000\n}\n' },
        'Update main ports',
        1700000200
      );
      const b = createBlob('{\n  "port": 4000,\n  "env": "dev",\n  "timeout": 15000\n}\n');
      repo.objects[b.hash] = b;
      const t = writeTreeFromFiles(repo.objects, { 'config.json': { hash: b.hash, mode: '100644' } });
      const sig = makeSignature(repo, 1700000250, );
      const feat = createCommitObject({ tree: t, parents: [base.hash], author: sig, committer: sig, message: 'Tune feature config' });
      repo.objects[feat.hash] = feat;
      repo.refs.heads['feature/config'] = feat.hash;
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      if (r.mergeState) return { passed: false, feedback: 'Merge still in progress. Resolve all conflicts, stage `config.json`, and commit.' };
      const head = resolveHeadCommitHash(r)!;
      const obj = r.objects[head];
      const files = treeToWorkingTree(r, head);
      return obj?.type === 'commit' && obj.parents.length === 2 && !files['config.json']?.includes('<<<<<<<')
        ? { passed: true, feedback: 'Multi-hunk conflict resolved and merged cleanly!' }
        : { passed: false, feedback: 'Merge `feature/config` into `main`, resolve `config.json`, and commit.' };
    },
  },
  {
    id: 'ch-reset-hard-disaster',
    title: 'Accidental git reset --hard Disaster',
    category: 'Recovery',
    difficulty: 'Intermediate',
    xp: 160,
    scenario:
      'You accidentally ran `git reset --hard HEAD~2`, wiping out "Add rate limiter" and "Add auth tests" from `main`.',
    goal: 'Use `git reflog` to locate "Add auth tests" and restore `main` back to it.',
    hints: [
      'Run `git reflog`.',
      'Reset `main` back to the entry for "Add auth tests" (`git reset --hard HEAD@{1}` or its SHA).',
    ],
    recommendedWorkflow: 'Any committed snapshot stays in the object store until GC; check `git reflog` and `git reset --hard <hash>`.',
    setup: () => {
      const repo = createEmptyRepo('local', 'gateway', true);
      const c1 = seedInitialCommit(repo, { 'index.js': 'const gw = 1;\n' }, 'Initial gateway', 1700000100);
      const c2 = seedInitialCommit(repo, { 'index.js': 'const gw = 1;\n', 'rate.js': 'export const limit = 60;\n' }, 'Add rate limiter', 1700000200);
      const c3 = seedInitialCommit(repo, { 'index.js': 'const gw = 1;\n', 'rate.js': 'export const limit = 60;\n', 'auth.test.js': 'test("ok");\n' }, 'Add auth tests', 1700000300);
      repo.refs.heads.main = c1.hash;
      repo.index = treeToIndexMap(repo, c1.hash);
      repo.workingTree = treeToWorkingTree(repo, c1.hash);
      repo.reflog.unshift({
        id: 'oops-reset-2',
        ref: 'HEAD',
        oldHash: c3.hash,
        newHash: c1.hash,
        action: 'reset',
        message: 'moving to HEAD~2',
        timestamp: 1700000400,
      });
      void c2;
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const head = resolveHeadCommitHash(r)!;
      const obj = r.objects[head];
      return obj?.type === 'commit' && obj.message === 'Add auth tests'
        ? { passed: true, feedback: 'Disaster averted! Both commits are restored onto `main`.' }
        : { passed: false, feedback: 'Use `git reflog` and `git reset --hard` to restore `main` to "Add auth tests".' };
    },
  },
  {
    id: 'ch-cherry-pick-hotfix',
    title: 'Apply an Emergency Bug Fix from Another Branch',
    category: 'Hotfix',
    difficulty: 'Intermediate',
    xp: 150,
    scenario:
      'The `experimental` branch contains "WIP broken redesign" followed by "Fix critical security header". Production `main` needs ONLY the security header fix immediately.',
    goal: 'Cherry-pick "Fix critical security header" onto `main` without bringing in `redesign.js`.',
    hints: [
      'Run `git log --all --oneline` to find the hash of "Fix critical security header".',
      'Make sure you are on `main`, then run `git cherry-pick <hash>`.',
    ],
    recommendedWorkflow: 'Use `git cherry-pick <commit>` when you need a single isolated fix from an unmerged branch.',
    setup: () => {
      const repo = createEmptyRepo('local', 'web', true);
      const c1 = seedInitialCommit(repo, { 'headers.js': 'export const csp = false;\n' }, 'Prod v2.1', 1700000100);
      const wipB = createBlob('broken redesign\n');
      const hdrB = createBlob('export const csp = false;\n');
      const fixB = createBlob('export const csp = true;\n');
      repo.objects[wipB.hash] = wipB;
      repo.objects[hdrB.hash] = hdrB;
      repo.objects[fixB.hash] = fixB;
      const t1 = writeTreeFromFiles(repo.objects, { 'headers.js': { hash: hdrB.hash, mode: '100644' }, 'redesign.js': { hash: wipB.hash, mode: '100644' } });
      const t2 = writeTreeFromFiles(repo.objects, { 'headers.js': { hash: fixB.hash, mode: '100644' }, 'redesign.js': { hash: wipB.hash, mode: '100644' } });
      const sig = makeSignature(repo, 1700000200);
      const e1 = createCommitObject({ tree: t1, parents: [c1.hash], author: sig, committer: sig, message: 'WIP broken redesign' });
      const e2 = createCommitObject({ tree: t2, parents: [e1.hash], author: sig, committer: sig, message: 'Fix critical security header' });
      repo.objects[e1.hash] = e1;
      repo.objects[e2.hash] = e2;
      repo.refs.heads.experimental = e2.hash;
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      const mainH = r.refs.heads.main;
      const files = treeToWorkingTree(r, mainH);
      return getHeadBranchName(r) === 'main' && files['headers.js']?.includes('csp = true') && files['redesign.js'] === undefined
        ? { passed: true, feedback: 'Security header hotfix cherry-picked cleanly onto `main`!' }
        : { passed: false, feedback: 'Cherry-pick only "Fix critical security header" onto `main`.' };
    },
  },
  {
    id: 'ch-stash-switch',
    title: 'Uncommitted Changes Block Branch Switch',
    category: 'Workflow',
    difficulty: 'Beginner',
    xp: 120,
    scenario:
      'You have uncommitted edits in `dashboard.js` on `main`, and need to switch to `hotfix` (which also modified `dashboard.js`) without losing your draft.',
    goal: 'Stash your edits on `main`, switch to `hotfix`, and restore your stashed work onto `hotfix` with `git stash pop`.',
    hints: [
      'Run `git stash`.',
      'Run `git switch hotfix`.',
      'Run `git stash pop` (resolve any conflict if needed).',
    ],
    recommendedWorkflow: 'Use `git stash` to temporarily shelve dirty working edits before switching branches.',
    setup: () => {
      const repo = createEmptyRepo('local', 'dash', true);
      const c1 = seedInitialCommit(repo, { 'dashboard.js': 'const title = "Dash";\nconst v = 1;\n' }, 'Base dash', 1700000100);
      const b = createBlob('const title = "Dash Hotfix";\nconst v = 1;\n');
      repo.objects[b.hash] = b;
      const t = writeTreeFromFiles(repo.objects, { 'dashboard.js': { hash: b.hash, mode: '100644' } });
      const sig = makeSignature(repo, 1700000200);
      const hf = createCommitObject({ tree: t, parents: [c1.hash], author: sig, committer: sig, message: 'Update hotfix title' });
      repo.objects[hf.hash] = hf;
      repo.refs.heads.hotfix = hf.hash;
      repo.workingTree['dashboard.js'] = 'const title = "Dash";\nconst v = 2; // my draft\n';
      return createUniverse(repo);
    },
    validate: (u) => {
      const r = getActiveRepo(u);
      return (
        getHeadBranchName(r) === 'hotfix' &&
        r.workingTree['dashboard.js']?.includes('my draft') &&
        r.workingTree['dashboard.js']?.includes('Dash Hotfix') &&
        r.stashes.length === 0
      )
        ? { passed: true, feedback: 'Clean context switch! Your draft merged smoothly onto `hotfix`.' }
        : { passed: false, feedback: 'Stash your changes on `main`, switch to `hotfix`, and pop the stash.' };
    },
  },
];
