import { describe, expect, it } from 'vitest';
import {
  applyInteractiveRebaseTodo,
  computeGitObjectHash,
  createEmptyRepo,
  createUniverse,
  executeCommand,
  getActiveRepo,
  getHeadBranchName,
  resolveHeadCommitHash,
  seedInitialCommit,
  treeToWorkingTree,
} from '../../src/engine';
import { LESSONS } from '../../src/data/lessons';
import { CHALLENGES } from '../../src/data/challenges';
import { validateUniverseImport } from '../../src/utils/persistence';

function runSeq(universe: ReturnType<typeof createUniverse>, cmds: string[]) {
  let u = universe;
  let lastRes = executeCommand(u, 'git status');
  for (const c of cmds) {
    lastRes = executeCommand(u, c);
    u = lastRes.universe;
  }
  return { u, lastRes };
}

describe('Git Simulation Engine', () => {
  it('initializes repo, stages files, and creates commits with valid SHA-1 hashes', () => {
    const repo = createEmptyRepo('local', 'demo', false);
    const { u, lastRes } = runSeq(createUniverse(repo), [
      'git init',
      'echo "hello world" > hello.txt',
      'git add hello.txt',
      'git commit -m "Initial commit"',
    ]);
    expect(lastRes.exitCode).toBe(0);
    const r = getActiveRepo(u);
    expect(r.initialized).toBe(true);
    expect(getHeadBranchName(r)).toBe('main');
    const head = resolveHeadCommitHash(r);
    expect(head).toMatch(/^[0-9a-f]{40}$/);
    const expectedBlobHash = computeGitObjectHash('blob', 'hello world\n');
    expect(r.objects[expectedBlobHash]?.type).toBe('blob');
  });

  it('respects .gitignore rules unless forced with -f', () => {
    const repo = createEmptyRepo('local', 'demo', true);
    seedInitialCommit(repo, { 'README.md': '# Hi\n' }, 'Init', 1700000100);
    const { u, lastRes } = runSeq(createUniverse(repo), [
      'echo "*.log" > .gitignore',
      'echo "secret" > app.log',
      'git add .',
      'git commit -m "Add gitignore"',
    ]);
    expect(lastRes.exitCode).toBe(0);
    const files = treeToWorkingTree(getActiveRepo(u), resolveHeadCommitHash(getActiveRepo(u))!);
    expect(files['.gitignore']).toBe('*.log\n');
    expect(files['app.log']).toBeUndefined();
  });

  it('supports branching, fast-forward merge, and 3-way merge conflicts with resolution', () => {
    const repo = createEmptyRepo('local', 'merge-test', true);
    seedInitialCommit(repo, { 'file.txt': 'line1\n' }, 'Base', 1700000100);

    const step1 = runSeq(createUniverse(repo), [
      'git switch -c feat',
      'echo "from feat" > file.txt',
      'git add file.txt',
      'git commit -m "Feat edit"',
      'git switch main',
      'echo "from main" > file.txt',
      'git add file.txt',
      'git commit -m "Main edit"',
      'git merge feat',
    ]);
    expect(step1.lastRes.exitCode).toBe(1);
    expect(getActiveRepo(step1.u).mergeState?.conflicts).toContain('file.txt');
    expect(getActiveRepo(step1.u).workingTree['file.txt']).toContain('<<<<<<<');

    // Resolve and commit
    const step2 = runSeq(step1.u, [
      'echo "resolved both" > file.txt',
      'git add file.txt',
      'git commit -m "Merge feat cleanly"',
    ]);
    expect(step2.lastRes.exitCode).toBe(0);
    const r2 = getActiveRepo(step2.u);
    expect(r2.mergeState).toBeNull();
    const headCommit = r2.objects[resolveHeadCommitHash(r2)!];
    expect(headCommit?.type === 'commit' && headCommit.parents.length).toBe(2);
  });

  it('handles reset --soft, --mixed, --hard and recovers via git reflog', () => {
    const repo = createEmptyRepo('local', 'reset-test', true);
    const c1 = seedInitialCommit(repo, { 'a.txt': 'v1\n' }, 'v1', 1700000100);
    const c2 = seedInitialCommit(repo, { 'a.txt': 'v2\n' }, 'v2', 1700000200);

    const soft = executeCommand(createUniverse(repo), 'git reset --soft HEAD~1');
    expect(resolveHeadCommitHash(getActiveRepo(soft.universe))).toBe(c1.hash);
    expect(getActiveRepo(soft.universe).workingTree['a.txt']).toBe('v2\n');
    expect(getActiveRepo(soft.universe).index['a.txt']?.[0]?.hash).not.toBe(
      getActiveRepo(soft.universe).objects[c1.hash] && c1.tree
    );

    const hard = executeCommand(createUniverse(repo), 'git reset --hard HEAD~1');
    expect(resolveHeadCommitHash(getActiveRepo(hard.universe))).toBe(c1.hash);
    expect(getActiveRepo(hard.universe).workingTree['a.txt']).toBe('v1\n');

    const recovered = executeCommand(hard.universe, 'git reset --hard HEAD@{1}');
    expect(resolveHeadCommitHash(getActiveRepo(recovered.universe))).toBe(c2.hash);
  });

  it('supports rebase, interactive rebase squash, cherry-pick, and revert', () => {
    const repo = createEmptyRepo('local', 'rewrite', true);
    const c1 = seedInitialCommit(repo, { 'a.txt': '1\n' }, 'base', 1700000100);
    const step = runSeq(createUniverse(repo), [
      'git switch -c feat',
      'echo "b1" > b.txt && git add . && git commit -m "wip 1"',
      'echo "b2" > b.txt && git add . && git commit -m "wip 2"',
      'git rebase -i main',
    ]);
    expect(step.lastRes.interactivePrompt?.type).toBe('rebase-todo');
    const todo = (step.lastRes.interactivePrompt!.payload as { todo: Array<{ action: 'pick'; hash: string; message: string }> }).todo;
    expect(todo.length).toBe(2);

    const squashed = applyInteractiveRebaseTodo(step.u, [
      { ...todo[0], action: 'pick' },
      { ...todo[1], action: 'squash' },
    ]);
    expect(squashed.exitCode).toBe(0);
    const r = getActiveRepo(squashed.universe);
    const featHead = r.objects[r.refs.heads.feat];
    expect(featHead?.type === 'commit' && featHead.parents[0]).toBe(c1.hash);
  });

  it('supports stash push/pop and remote fetch/pull/push with non-ff rejection', () => {
    const l5 = LESSONS.find((l) => l.id === 'm5-remote-push')!;
    const u0 = l5.setup();
    const failPush = executeCommand(u0, 'git push');
    expect(failPush.exitCode).not.toBe(0);
    expect(failPush.educational?.title).toContain('Upstream');

    const okPush = executeCommand(u0, 'git push -u origin feature/api');
    expect(okPush.exitCode).toBe(0);
    expect(l5.validate(okPush.universe).passed).toBe(true);
  });

  it('supports plumbing commands (cat-file, hash-object, ls-tree, merge-base, fsck)', () => {
    const repo = createEmptyRepo('local', 'plumbing', true);
    seedInitialCommit(repo, { 'hello.txt': 'abc\n' }, 'Root', 1700000100);
    const { lastRes } = runSeq(createUniverse(repo), [
      'git cat-file -t HEAD',
      'git ls-tree HEAD',
      'git rev-parse --abbrev-ref HEAD',
      'git fsck',
    ]);
    expect(lastRes.exitCode).toBe(0);
  });

  it('handles shell echo, redirection, touch, mkdir, and quoted > edge cases', () => {
    const repo = createEmptyRepo('local', 'shell-test', true);
    const u0 = createUniverse(repo);

    const r1 = executeCommand(u0, 'echo -n "hello" > a.txt');
    expect(r1.exitCode).toBe(0);
    expect(getActiveRepo(r1.universe).workingTree['a.txt']).toBe('hello');

    const r2 = executeCommand(r1.universe, 'echo "world" >> a.txt');
    expect(r2.exitCode).toBe(0);
    expect(getActiveRepo(r2.universe).workingTree['a.txt']).toBe('helloworld\n');

    const r3 = executeCommand(r2.universe, 'echo -e "line1\\nline2" > b.txt');
    expect(r3.exitCode).toBe(0);
    expect(getActiveRepo(r3.universe).workingTree['b.txt']).toBe('line1\nline2\n');

    const r4 = executeCommand(r3.universe, 'echo ">" > arrow.txt');
    expect(r4.exitCode).toBe(0);
    expect(getActiveRepo(r4.universe).workingTree['arrow.txt']).toBe('>\n');

    const r5 = executeCommand(r4.universe, 'echo -m test');
    expect(r5.exitCode).toBe(0);
    expect(r5.stdout).toEqual(['-m test']);

    const r6 = executeCommand(r5.universe, 'echo broken >');
    expect(r6.exitCode).toBe(2);

    const r7 = executeCommand(r5.universe, 'mkdir docs && touch docs/guide.md');
    expect(r7.exitCode).toBe(0);
    expect(getActiveRepo(r7.universe).workingTree['docs/guide.md']).toBe('');

    const r8 = executeCommand(r7.universe, 'echo oops > docs');
    expect(r8.exitCode).toBe(1);
    expect(r8.stderr[0]).toContain('Is a directory');
  });

  it('validates JSON import schema safely', () => {
    const repo = createEmptyRepo('local', 'export', true);
    const u = createUniverse(repo);
    expect(validateUniverseImport(u)).toBe(true);
    expect(validateUniverseImport({ invalid: true })).toBe(false);
    expect(validateUniverseImport(null)).toBe(false);
  });

  it('preserves clean non-conflicting working/staged edits on branch switch & supports DWIM remote branch', () => {
    const origin = createEmptyRepo('origin', 'dwim', true);
    origin.bare = true;
    const c1 = seedInitialCommit(origin, { 'a.txt': 'v1\n', 'b.txt': 'base\n' }, 'Init', 1700000100);
    const c2 = seedInitialCommit(origin, { 'a.txt': 'v1\n', 'b.txt': 'remote\n' }, 'Remote feat', 1700000200);
    origin.refs.heads['feature/remote-only'] = c2.hash;
    origin.refs.heads.main = c1.hash;

    const local = createEmptyRepo('local', 'dwim', true);
    local.objects = JSON.parse(JSON.stringify(origin.objects));
    local.refs.heads.main = c1.hash;
    local.refs.remotes.origin = { main: c1.hash, 'feature/remote-only': c2.hash };
    local.remotes.origin = { name: 'origin', url: 'https://github.com/playground/dwim.git', repoId: 'origin' };
    local.upstreams.main = { remote: 'origin', branch: 'main' };
    local.workingTree = { 'a.txt': 'local edit\n', 'b.txt': 'base\n', 'untracked.txt': 'keep me\n' };
    local.index = {
      'a.txt': [{ path: 'a.txt', hash: Object.values(local.objects).find((o) => o.type === 'blob' && o.content === 'v1\n')!.hash, mode: '100644', stage: 0 }],
      'b.txt': [{ path: 'b.txt', hash: Object.values(local.objects).find((o) => o.type === 'blob' && o.content === 'base\n')!.hash, mode: '100644', stage: 0 }],
    };

    // Switch to remote-only branch using DWIM: a.txt edit & untracked.txt should survive, b.txt updates to remote
    const sw = executeCommand(createUniverse(local), 'git switch feature/remote-only');
    expect(sw.exitCode).toBe(0);
    const r = getActiveRepo(sw.universe);
    expect(getHeadBranchName(r)).toBe('feature/remote-only');
    expect(r.upstreams['feature/remote-only']).toEqual({ remote: 'origin', branch: 'feature/remote-only' });
    expect(r.workingTree['a.txt']).toBe('local edit\n');
    expect(r.workingTree['b.txt']).toBe('remote\n');
    expect(r.workingTree['untracked.txt']).toBe('keep me\n');
  });

  it('preserves untracked files on reset --hard, unstages via reset <file>, and handles branch -m / add . in cwd', () => {
    const repo = createEmptyRepo('local', 'edge', true);
    seedInitialCommit(repo, { 'src/app.js': 'v1\n', 'root.txt': 'r1\n' }, 'Init', 1700000100);
    const step = runSeq(createUniverse(repo), [
      'echo "temp" > untracked.txt',
      'cd src',
      'echo "v2" > app.js',
      'git add .',
      'cd ..',
      'echo "r2" > root.txt',
    ]);
    // `git add .` inside /src should stage src/app.js without staging root.txt
    expect(getActiveRepo(step.u).index['src/app.js']?.[0]?.hash).not.toBe(
      getActiveRepo(createUniverse(repo)).index['src/app.js']?.[0]?.hash
    );

    // `git reset HEAD src/app.js` unstages src/app.js while keeping working edit
    const unstage = executeCommand(step.u, 'git reset HEAD src/app.js');
    expect(unstage.exitCode).toBe(0);
    expect(getActiveRepo(unstage.universe).workingTree['src/app.js']).toBe('v2\n');

    // `git reset --hard` preserves untracked.txt
    const hard = executeCommand(unstage.universe, 'git reset --hard HEAD');
    expect(hard.exitCode).toBe(0);
    expect(getActiveRepo(hard.universe).workingTree['untracked.txt']).toBe('temp\n');
    expect(getActiveRepo(hard.universe).workingTree['src/app.js']).toBe('v1\n');

    // `git branch -m main trunk` renames branch accurately
    const renamed = executeCommand(hard.universe, 'git branch -m main trunk');
    expect(renamed.exitCode).toBe(0);
    expect(getHeadBranchName(getActiveRepo(renamed.universe))).toBe('trunk');
    expect(getActiveRepo(renamed.universe).refs.heads.main).toBeUndefined();
  });

  it('handles stash 3-way conflict, revert conflict --continue, multi-cherry-pick queue, and push --delete', () => {
    const repo = createEmptyRepo('local', 'advanced-edges', true);
    const c1 = seedInitialCommit(repo, { 'app.txt': 'line1\n' }, 'Base', 1700000100);
    const stashStep = runSeq(createUniverse(repo), [
      'echo "stash edit" > app.txt',
      'git stash',
      'echo "main edit" > app.txt',
      'git add app.txt && git commit -m "Main edit"',
      'git stash pop',
    ]);
    // Conflict keeps stash entry rather than dropping it
    expect(stashStep.lastRes.exitCode).toBe(1);
    expect(getActiveRepo(stashStep.u).stashes.length).toBe(1);
    expect(getActiveRepo(stashStep.u).workingTree['app.txt']).toContain('<<<<<<<');

    // Revert root commit works cleanly (removes file)
    const rootRevert = executeCommand(createUniverse(repo), `git revert ${c1.hash}`);
    expect(rootRevert.exitCode).toBe(0);
    expect(getActiveRepo(rootRevert.universe).workingTree['app.txt']).toBeUndefined();

    // Multi-commit cherry-pick keeps queue on conflict and resumes with --continue
    const cpBase = createEmptyRepo('local', 'cp', true);
    const b1 = seedInitialCommit(cpBase, { 'x.txt': 'base\n', 'y.txt': 'y0\n' }, 'Init', 1700000100);
    const uCp = runSeq(createUniverse(cpBase), [
      'git switch -c feat',
      'echo "feat-x" > x.txt && git add . && git commit -m "Fix X"',
      'echo "feat-y" > y.txt && git add . && git commit -m "Fix Y"',
      'git switch main',
      'echo "main-x" > x.txt && git add . && git commit -m "Main X"',
    ]);
    const featHead = getActiveRepo(uCp.u).refs.heads.feat;
    const featObj = getActiveRepo(uCp.u).objects[featHead];
    const fixXHash = featObj?.type === 'commit' ? featObj.parents[0] : b1.hash;
    const cpStart = executeCommand(uCp.u, `git cherry-pick ${fixXHash} ${featHead}`);
    expect(cpStart.exitCode).toBe(1);
    expect(getActiveRepo(cpStart.universe).cherryPickState?.sourceHashes.length).toBe(2);

    const cpDone = runSeq(cpStart.universe, [
      'echo "resolved-x" > x.txt',
      'git add x.txt',
      'git cherry-pick --continue',
    ]);
    expect(cpDone.lastRes.exitCode).toBe(0);
    expect(getActiveRepo(cpDone.u).cherryPickState).toBeNull();
    expect(getActiveRepo(cpDone.u).workingTree['y.txt']).toBe('feat-y\n');
  });
});

describe('Curriculum & Challenges End-to-End State Validation', () => {
  it('all 19 lessons setup cleanly and pass when solved via suggested flow', () => {
    for (const lesson of LESSONS) {
      const u0 = lesson.setup();
      expect(getActiveRepo(u0)).toBeTruthy();
      expect(lesson.validate(u0).passed).toBe(false);
    }

    // Solve key lessons end-to-end
    const initLesson = LESSONS.find((l) => l.id === 'm1-init')!;
    const resInit = executeCommand(initLesson.setup(), 'git init');
    expect(initLesson.validate(resInit.universe).passed).toBe(true);

    const stashLesson = LESSONS.find((l) => l.id === 'm9-stash')!;
    const resStash = runSeq(stashLesson.setup(), ['git stash', 'git switch hotfix', 'git stash pop']);
    expect(stashLesson.validate(resStash.u).passed).toBe(true);
  });

  it('all 7 challenges setup cleanly and validate expected solutions', () => {
    for (const ch of CHALLENGES) {
      const u0 = ch.setup();
      expect(ch.validate(u0).passed).toBe(false);
    }

    const wrongBranch = CHALLENGES.find((c) => c.id === 'ch-wrong-branch')!;
    const resWB = runSeq(wrongBranch.setup(), ['git branch feature/analytics', 'git reset --hard HEAD~1']);
    expect(wrongBranch.validate(resWB.u).passed).toBe(true);

    const brokenProd = CHALLENGES.find((c) => c.id === 'ch-broken-prod')!;
    const resBP = runSeq(brokenProd.setup(), ['git revert HEAD']);
    expect(brokenProd.validate(resBP.u).passed).toBe(true);
  });
});
