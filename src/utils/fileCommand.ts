// Explorer paths are rooted at the project. The simulated shell may be in a subfolder.
export function fileCommand(action: 'add' | 'restore' | 'restore --staged' | 'rm --cached', path: string, cwd: string) {
  const up = '../'.repeat(cwd.split('/').filter(Boolean).length);
  const relative = up + path;
  const argument = /^[\w./-]+$/.test(relative) ? relative : JSON.stringify(relative);
  return `git ${action} -- ${argument}`;
}
