import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeGitObjectHash,
  createEmptyRepo,
  createUniverse,
  executeCommand,
  getActiveRepo,
  getHeadBranchName,
  resolveHeadCommitHash,
  treeToWorkingTree,
} from '../../src/engine';

function hasRealGit(): boolean {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

describe('Real Git CLI Comparison Tests (dev verification)', () => {
  it.skipIf(!hasRealGit())('matches real Git blob SHA-1 hash and branch/merge working tree outcomes', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-playground-cmp-'));
    try {
      const git = (args: string[]) =>
        execFileSync('git', args, { cwd: tmpDir, encoding: 'utf8' }).trim();

      git(['init', '-b', 'main']);
      git(['config', 'user.name', 'Developer']);
      git(['config', 'user.email', 'dev@gitplayground.dev']);

      fs.writeFileSync(path.join(tmpDir, 'index.txt'), 'hello git\n', 'utf8');
      const realBlobHash = git(['hash-object', 'index.txt']);
      const simBlobHash = computeGitObjectHash('blob', 'hello git\n');
      expect(simBlobHash).toBe(realBlobHash);

      git(['add', 'index.txt']);
      git(['commit', '-m', 'Initial commit']);
      git(['switch', '-c', 'feature']);
      fs.writeFileSync(path.join(tmpDir, 'feat.txt'), 'feature content\n', 'utf8');
      git(['add', 'feat.txt']);
      git(['commit', '-m', 'Add feature']);
      git(['switch', 'main']);
      git(['merge', 'feature']);
      const realBranch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
      const realFiles = git(['ls-files']).split(/\r?\n/).sort();

      // Run identical sequence in simulator
      let u = createUniverse(createEmptyRepo('local', 'cmp', false));
      const cmds = [
        'git init -b main',
        'echo "hello git" > index.txt',
        'git add index.txt',
        'git commit -m "Initial commit"',
        'git switch -c feature',
        'echo "feature content" > feat.txt',
        'git add feat.txt',
        'git commit -m "Add feature"',
        'git switch main',
        'git merge feature',
      ];
      for (const cmd of cmds) {
        u = executeCommand(u, cmd).universe;
      }

      const simRepo = getActiveRepo(u);
      expect(getHeadBranchName(simRepo)).toBe(realBranch);
      const simFiles = Object.keys(treeToWorkingTree(simRepo, resolveHeadCommitHash(simRepo)!)).sort();
      expect(simFiles).toEqual(realFiles);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
