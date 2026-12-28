import type { RepositoryState } from './types';

export function normalizePath(input: string, cwd = '/'): string {
  const raw = input.startsWith('/') ? input : `${cwd === '/' ? '' : cwd}/${input}`;
  const parts = raw.split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

export function resolveCwdPath(input: string, cwd: string): string {
  const norm = normalizePath(input, cwd);
  return norm ? `/${norm}` : '/';
}

export function parseGitignore(workingTree: Record<string, string>): string[] {
  const raw = workingTree['.gitignore'];
  if (!raw) return [];
  return raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
}

function globToRegex(pattern: string): RegExp {
  let clean = pattern;
  if (clean.startsWith('/')) clean = clean.slice(1);
  if (clean.endsWith('/')) clean = `${clean}**`;
  const escaped = clean
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '___DOUBLESTAR___')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/___DOUBLESTAR___/g, '.*');
  if (pattern.includes('/')) {
    return new RegExp(`^${escaped}$`);
  }
  return new RegExp(`(^|/)${escaped}(/|$)`);
}

export function isIgnoredPath(path: string, patterns: string[]): boolean {
  let ignored = false;
  for (const pat of patterns) {
    if (pat.startsWith('!')) {
      const rx = globToRegex(pat.slice(1));
      if (rx.test(path)) ignored = false;
    } else {
      const rx = globToRegex(pat);
      if (rx.test(path)) ignored = true;
    }
  }
  return ignored;
}

export function listDirectoryEntries(
  repo: RepositoryState,
  dirPath: string
): Array<{ name: string; type: 'dir' | 'file'; fullPath: string }> {
  const prefix = dirPath === '/' ? '' : `${dirPath.replace(/^\/+/, '')}/`;
  const dirs = new Set<string>();
  const files = new Map<string, string>();

  for (const filePath of Object.keys(repo.workingTree)) {
    if (!filePath.startsWith(prefix)) continue;
    const rest = filePath.slice(prefix.length);
    if (!rest) continue;
    const slash = rest.indexOf('/');
    if (slash === -1) {
      files.set(rest, filePath);
    } else {
      dirs.add(rest.slice(0, slash));
    }
  }

  for (const emptyDir of repo.emptyDirs) {
    if (!emptyDir.startsWith(prefix)) continue;
    const rest = emptyDir.slice(prefix.length);
    if (!rest) continue;
    const slash = rest.indexOf('/');
    dirs.add(slash === -1 ? rest : rest.slice(0, slash));
  }

  const out: Array<{ name: string; type: 'dir' | 'file'; fullPath: string }> = [];
  for (const d of Array.from(dirs).sort()) {
    out.push({ name: d, type: 'dir', fullPath: `${prefix}${d}` });
  }
  for (const [name, fullPath] of Array.from(files.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  )) {
    out.push({ name, type: 'file', fullPath });
  }
  return out;
}

export function hasConflictMarkers(content: string): boolean {
  return (
    content.includes('<<<<<<<') &&
    content.includes('=======') &&
    content.includes('>>>>>>>')
  );
}
