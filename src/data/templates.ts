import {
  createEmptyRepo,
  createUniverse,
  seedInitialCommit,
  createBlob,
  createCommitObject,
  writeTreeFromFiles,
  makeSignature,
  treeToIndexMap,
  treeToWorkingTree,
} from '../engine';
import type { SimulationUniverse } from '../engine';

export interface SandboxTemplate {
  id: string;
  name: string;
  language: string;
  description: string;
  build: () => SimulationUniverse;
}

export const SANDBOX_TEMPLATES: SandboxTemplate[] = [
  {
    id: 'blank-web',
    name: 'Starter Web App (HTML/CSS/JS)',
    language: 'Web',
    description: 'Initialized repository with index.html, style.css, and app.js plus a clean initial commit.',
    build: () => {
      const repo = createEmptyRepo('local', 'web-app', true);
      seedInitialCommit(
        repo,
        {
          'index.html': '<!doctype html>\n<html>\n  <head><link rel="stylesheet" href="style.css" /></head>\n  <body><h1>Hello Git Playground</h1><script src="app.js"></script></body>\n</html>\n',
          'style.css': 'body {\n  font-family: system-ui, sans-serif;\n  background: #0d1117;\n  color: #e6edf3;\n}\n',
          'app.js': 'console.log("Git Playground ready");\n',
          '.gitignore': 'node_modules/\ndist/\n.env\n',
        },
        'Initial web app scaffold',
        1700000100
      );
      return createUniverse(repo);
    },
  },
  {
    id: 'python-cli',
    name: 'Python CLI Starter',
    language: 'Python',
    description: 'Python utility project with main.py, utils.py, and requirements.txt.',
    build: () => {
      const repo = createEmptyRepo('local', 'py-cli', true);
      seedInitialCommit(
        repo,
        {
          'README.md': '# Task Tracker CLI\n\nA lightweight Python CLI.\n',
          'main.py': 'from utils import greet\n\nif __name__ == "__main__":\n    print(greet("Developer"))\n',
          'utils.py': 'def greet(name: str) -> str:\n    return f"Hello, {name}!"\n',
          'requirements.txt': 'pytest==8.2.0\n',
          '.gitignore': '__pycache__/\n*.pyc\n.venv/\n',
        },
        'Initial Python CLI commit',
        1700000100
      );
      return createUniverse(repo);
    },
  },
  {
    id: 'java-service',
    name: 'Java Service Starter',
    language: 'Java',
    description: 'Structured Java project with Main.java, Calculator.java, and pom.xml.',
    build: () => {
      const repo = createEmptyRepo('local', 'java-app', true);
      seedInitialCommit(
        repo,
        {
          'src/Main.java': 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Sum: " + Calculator.add(2, 3));\n    }\n}\n',
          'src/Calculator.java': 'public class Calculator {\n    public static int add(int a, int b) {\n        return a + b;\n    }\n}\n',
          'pom.xml': '<project><modelVersion>4.0.0</modelVersion><artifactId>demo</artifactId></project>\n',
        },
        'Initial Java project setup',
        1700000100
      );
      return createUniverse(repo);
    },
  },
  {
    id: 'diverged-branches',
    name: 'Diverged Feature Branches',
    language: 'Git Scenario',
    description: 'main, feature/login, and feature/ui with diverged commits and unstaged/staged changes (matches IDE concept).',
    build: () => {
      const repo = createEmptyRepo('local', 'project', true);
      const c1 = seedInitialCommit(
        repo,
        { 'index.html': '<h1>Git Playground</h1>\n', 'style.css': 'body { margin: 0; }\n' },
        'Initial commit',
        1700000100
      );
      const c2 = seedInitialCommit(
        repo,
        { 'index.html': '<h1>Git Playground</h1>\n<main></main>\n', 'style.css': 'body { margin: 0; }\n' },
        'Add main layout',
        1700000200
      );
      const c3 = seedInitialCommit(
        repo,
        { 'index.html': '<h1>Git Playground</h1>\n<main>Home</main>\n', 'style.css': 'body { margin: 0; }\n' },
        'Add home section',
        1700000300
      );

      // Add 2 more commits on main
      seedInitialCommit(
        repo,
        { 'index.html': '<h1>Git Playground</h1>\n<main>Home v2</main>\n', 'style.css': 'body { margin: 0; }\n' },
        'Refine homepage copy',
        1700000400
      );
      seedInitialCommit(
        repo,
        { 'index.html': '<h1>Git Playground</h1>\n<main>Home v3</main>\n', 'style.css': 'body { margin: 0; color: #fff; }\n' },
        'Update header styling',
        1700000500
      );

      // Helper to create branch commits off c3
      const mkCommit = (parent: string, files: Record<string, string>, msg: string, ts: number) => {
        const fileMap: Record<string, { hash: string; mode: '100644' }> = {};
        for (const [p, content] of Object.entries(files)) {
          const b = createBlob(content);
          repo.objects[b.hash] = b;
          fileMap[p] = { hash: b.hash, mode: '100644' };
        }
        const tree = writeTreeFromFiles(repo.objects, fileMap);
        const sig = makeSignature(repo, ts);
        const commit = createCommitObject({ tree, parents: [parent], author: sig, committer: sig, message: msg });
        repo.objects[commit.hash] = commit;
        return commit.hash;
      };

      const fl1 = mkCommit(c3.hash, { 'index.html': '<h1>Git Playground</h1>\n', 'login.js': 'export function login() {}\n' }, 'Add login helper', 1700000350);
      const fl2 = mkCommit(fl1, { 'index.html': '<h1>Git Playground</h1>\n', 'login.js': 'export function login(u) { return !!u; }\n' }, 'Validate login user', 1700000450);
      repo.refs.heads['feature/login'] = fl2;

      const fu1 = mkCommit(c3.hash, { 'index.html': '<h1>Git Playground</h1>\n', 'theme.css': ':root { --accent: #38bdf8; }\n' }, 'Add UI theme tokens', 1700000360);
      const fu2 = mkCommit(fu1, { 'index.html': '<h1>Git Playground</h1>\n', 'theme.css': ':root { --accent: #38bdf8; --bg: #0d1117; }\n' }, 'Polish UI palette', 1700000460);
      repo.refs.heads['feature/ui'] = fu2;

      // Also add staged style.css, modified index.html, untracked app.js on main
      const stagedCss = 'body { margin: 0; color: #fff; background: #0d1117; }\n';
      const cssBlob = createBlob(stagedCss);
      repo.objects[cssBlob.hash] = cssBlob;
      repo.index['style.css'] = [{ path: 'style.css', hash: cssBlob.hash, mode: '100644', stage: 0 }];
      repo.workingTree['style.css'] = stagedCss;
      repo.workingTree['index.html'] = '<h1>Git Playground</h1>\n<main>Home v3 (editing)</main>\n';
      repo.workingTree['app.js'] = 'console.log("draft feature");\n';

      void c1;
      void c2;
      return createUniverse(repo);
    },
  },
  {
    id: 'remote-sync',
    name: 'Local + Remote (origin) Repo',
    language: 'Remote Sync',
    description: 'Local repository connected to a simulated origin remote with upstream tracking.',
    build: () => {
      const origin = createEmptyRepo('origin', 'project', true);
      origin.bare = true;
      const c1 = seedInitialCommit(origin, { 'README.md': '# Team Project\n' }, 'Initial commit', 1700000100);
      const c2 = seedInitialCommit(origin, { 'README.md': '# Team Project\n', 'config.json': '{"port":3000}\n' }, 'Add config', 1700000200);

      const local = createEmptyRepo('local', 'project', true);
      local.objects = JSON.parse(JSON.stringify(origin.objects));
      local.refs.heads.main = c2.hash;
      local.refs.remotes.origin = { main: c2.hash };
      local.remotes.origin = { name: 'origin', url: 'https://github.com/playground/project.git', repoId: 'origin' };
      local.upstreams.main = { remote: 'origin', branch: 'main' };
      local.index = treeToIndexMap(local, c2.hash);
      local.workingTree = treeToWorkingTree(local, c2.hash);

      void c1;
      const u = createUniverse(local);
      u.repos.origin = origin;
      return u;
    },
  },
  {
    id: 'uninitialized',
    name: 'Empty Folder (Before git init)',
    language: 'Beginner',
    description: 'Plain directory with starter files not yet initialized as a Git repository.',
    build: () => {
      const repo = createEmptyRepo('local', 'my-app', false);
      repo.workingTree = {
        'README.md': '# My First Repo\n',
        'notes.txt': 'Learn Git step by step.\n',
      };
      return createUniverse(repo);
    },
  },
];
