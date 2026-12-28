import { computeFileDiff, formatUnifiedDiff } from '../diff';
import { notAGitRepoError } from '../errors';
import { readTreeFlat } from '../objects';
import { commandRegistry } from '../registry';
import {
  getActiveRepo,
  getCommitAncestors,
  getHeadBranchName,
  listCommitsReachable,
  resolveHeadCommitHash,
  resolveRevision,
} from '../repo';
import { normalizePath } from '../vfs';
import { errResult, okResult } from './setup';

export function registerHistoryCommands(): void {
  commandRegistry.register({
    name: 'log',
    category: 'history',
    support: 'full',
    summary: 'Show commit logs',
    syntax: 'git log [--oneline] [--graph] [--all] [-n <count>] [<rev>]',
    docsUrl: 'https://git-scm.com/docs/git-log',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }

      const showAll = Boolean(cmd.flags.all);
      const oneline = Boolean(cmd.flags.oneline);
      const graph = Boolean(cmd.flags.graph);
      const showPatch = Boolean(cmd.flags.p || cmd.flags.patch);
      const showStat = Boolean(cmd.flags.stat);
      const limit = typeof cmd.flags.n === 'string' ? parseInt(cmd.flags.n, 10) : Infinity;

      let starts: string[] = [];
      if (showAll) {
        starts = [
          ...Object.values(repo.refs.heads),
          ...Object.values(repo.refs.remotes).flatMap((r) => Object.values(r)),
          ...Object.values(repo.refs.tags).map((t) => {
            const o = repo.objects[t];
            return o && o.type === 'tag' ? o.object : t;
          }),
        ];
        const head = resolveHeadCommitHash(repo);
        if (head) starts.push(head);
      } else if (cmd.args[0]) {
        const h = resolveRevision(repo, cmd.args[0]);
        if (!h) return errResult(universe, [`fatal: bad revision '${cmd.args[0]}'`], 128);
        starts = [h];
      } else {
        const head = resolveHeadCommitHash(repo);
        if (!head) {
          const branch = getHeadBranchName(repo) || 'main';
          return errResult(universe, [`fatal: your current branch '${branch}' does not have any commits yet`], 128);
        }
        starts = [head];
      }

      const commits = listCommitsReachable(repo, starts).slice(0, limit);
      const headHash = resolveHeadCommitHash(repo);
      const headBranch = getHeadBranchName(repo);

      const getDecorations = (hash: string): string => {
        const decs: string[] = [];
        if (hash === headHash) {
          decs.push(headBranch ? `HEAD -> ${headBranch}` : 'HEAD');
        }
        for (const [b, h] of Object.entries(repo.refs.heads)) {
          if (h === hash && b !== headBranch) decs.push(b);
        }
        for (const [rem, branches] of Object.entries(repo.refs.remotes)) {
          for (const [b, h] of Object.entries(branches)) {
            if (h === hash) decs.push(`${rem}/${b}`);
          }
        }
        for (const [tag, target] of Object.entries(repo.refs.tags)) {
          const o = repo.objects[target];
          const cHash = o && o.type === 'tag' ? o.object : target;
          if (cHash === hash) decs.push(`tag: ${tag}`);
        }
        return decs.length > 0 ? ` (${decs.join(', ')})` : '';
      };

      const lines: string[] = [];
      commits.forEach((c, idx) => {
        const dec = getDecorations(c.hash);
        const prefix = graph ? (c.parents.length > 1 ? '* ' : idx > 0 && commits[idx - 1].parents.length > 1 ? '|\\ ' : '* ') : '';
        if (oneline) {
          lines.push(`${prefix}${c.hash.slice(0, 7)}${dec} ${c.message.split('\n')[0]}`);
        } else {
          lines.push(`${prefix}commit ${c.hash}${dec}`);
          if (c.parents.length > 1) {
            lines.push(`Merge: ${c.parents.map((p) => p.slice(0, 7)).join(' ')}`);
          }
          lines.push(`Author: ${c.author.name} <${c.author.email}>`);
          lines.push(`Date:   ${new Date(c.timestamp * 1000).toUTCString()}`);
          lines.push('');
          lines.push(`    ${c.message}`);
          lines.push('');
        }
        if (showStat || showPatch) {
          const parentFiles = c.parents[0] ? readTreeFlat(repo, c.parents[0]) : {};
          const curFiles = readTreeFlat(repo, c.hash);
          const paths = new Set([...Object.keys(parentFiles), ...Object.keys(curFiles)]);
          for (const p of Array.from(paths).sort()) {
            const d = computeFileDiff(p, parentFiles[p]?.content, curFiles[p]?.content);
            if (!d) continue;
            if (showStat) {
              lines.push(` ${d.path} | +${d.additions} -${d.deletions}`);
            }
            if (showPatch) {
              lines.push(...formatUnifiedDiff(d));
            }
          }
          lines.push('');
        }
      });

      return okResult(universe, lines);
    },
  });

  commandRegistry.register({
    name: 'show',
    category: 'history',
    support: 'full',
    summary: 'Show commit details, tags, trees, or blobs',
    syntax: 'git show [<object>]',
    docsUrl: 'https://git-scm.com/docs/git-show',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }
      const target = cmd.args[0] || 'HEAD';
      const hash = resolveRevision(repo, target);
      if (!hash) {
        return errResult(universe, [`fatal: bad object ${target}`], 128);
      }
      const obj = repo.objects[hash];
      if (!obj) return errResult(universe, [`fatal: object ${hash} missing`], 128);

      if (obj.type === 'blob') {
        return okResult(universe, obj.content.split('\n'));
      }
      if (obj.type === 'commit') {
        const lines: string[] = [
          `commit ${obj.hash}`,
          `Author: ${obj.author.name} <${obj.author.email}>`,
          `Date:   ${new Date(obj.timestamp * 1000).toUTCString()}`,
          '',
          `    ${obj.message}`,
          '',
        ];
        const parentFiles = obj.parents[0] ? readTreeFlat(repo, obj.parents[0]) : {};
        const curFiles = readTreeFlat(repo, obj.hash);
        const paths = new Set([...Object.keys(parentFiles), ...Object.keys(curFiles)]);
        for (const p of Array.from(paths).sort()) {
          const d = computeFileDiff(p, parentFiles[p]?.content, curFiles[p]?.content);
          if (d) lines.push(...formatUnifiedDiff(d));
        }
        return okResult(universe, lines);
      }
      return okResult(universe, [JSON.stringify(obj, null, 2)]);
    },
  });

  commandRegistry.register({
    name: 'blame',
    category: 'history',
    support: 'full',
    summary: 'Show what revision and author last modified each line of a file',
    syntax: 'git blame <file>',
    docsUrl: 'https://git-scm.com/docs/git-blame',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) {
        const err = notAGitRepoError();
        return errResult(universe, err.stderr, 128, { educational: err.educational });
      }
      const fileArg = cmd.args[0];
      if (!fileArg) return errResult(universe, ['usage: git blame <file>']);
      const path = normalizePath(fileArg, universe.cwd);
      const headHash = resolveHeadCommitHash(repo);
      if (!headHash) return errResult(universe, ['fatal: no commits yet']);

      const commits = listCommitsReachable(repo, [headHash]).reverse();
      const headFiles = readTreeFlat(repo, headHash);
      const file = headFiles[path];
      if (!file) return errResult(universe, [`fatal: no such path '${path}' in HEAD`], 128);

      const lines = file.content.split('\n');
      if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();

      const output = lines.map((line, idx) => {
        // Find earliest commit on first-parent chain where this line appeared unchanged up to HEAD
        let blameCommit = commits[commits.length - 1];
        for (const c of commits) {
          const files = readTreeFlat(repo, c.hash);
          const content = files[path]?.content;
          if (content && content.split('\n').includes(line)) {
            blameCommit = c;
            break;
          }
        }
        return `${blameCommit.hash.slice(0, 8)} (${blameCommit.author.name.padEnd(10)} ${idx + 1}) ${line}`;
      });
      return okResult(universe, output);
    },
  });

  commandRegistry.register({
    name: 'shortlog',
    category: 'history',
    support: 'full',
    summary: 'Summarize git log output grouped by author',
    syntax: 'git shortlog [-s] [-n]',
    docsUrl: 'https://git-scm.com/docs/git-shortlog',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const head = resolveHeadCommitHash(repo);
      if (!head) return okResult(universe, []);
      const commits = listCommitsReachable(repo, [head]);
      const byAuthor = new Map<string, string[]>();
      for (const c of commits) {
        const list = byAuthor.get(c.author.name) ?? [];
        list.push(c.message.split('\n')[0]);
        byAuthor.set(c.author.name, list);
      }
      const entries = Array.from(byAuthor.entries());
      if (cmd.flags.n) entries.sort((a, b) => b[1].length - a[1].length);
      const lines: string[] = [];
      for (const [author, msgs] of entries) {
        if (cmd.flags.s) {
          lines.push(`${String(msgs.length).padStart(6)}  ${author}`);
        } else {
          lines.push(`${author} (${msgs.length}):`);
          for (const m of msgs) lines.push(`      ${m}`);
          lines.push('');
        }
      }
      return okResult(universe, lines);
    },
  });

  commandRegistry.register({
    name: 'reflog',
    category: 'history',
    support: 'full',
    summary: 'Manage reflog information (reference logs for HEAD and branches)',
    syntax: 'git reflog [show [<ref>]]',
    docsUrl: 'https://git-scm.com/docs/git-reflog',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const target = cmd.args[0] === 'show' ? cmd.args[1] || 'HEAD' : cmd.args[0] || 'HEAD';
      const refKey = target === 'HEAD' ? 'HEAD' : `refs/heads/${target}`;
      const entries = repo.reflog.filter((e) => e.ref === refKey);
      const lines = entries.map(
        (e, i) => `${e.newHash.slice(0, 7)} ${target}@{${i}}: ${e.action}: ${e.message}`
      );
      return okResult(universe, lines);
    },
  });

  commandRegistry.register({
    name: 'describe',
    category: 'history',
    support: 'full',
    summary: 'Give an object a human readable name based on an available ref',
    syntax: 'git describe [--tags] [<commit>]',
    docsUrl: 'https://git-scm.com/docs/git-describe',
    handler: (universe, cmd) => {
      const repo = getActiveRepo(universe);
      if (!repo.initialized) return errResult(universe, notAGitRepoError().stderr, 128);
      const target = cmd.args[0] || 'HEAD';
      const hash = resolveRevision(repo, target);
      if (!hash) return errResult(universe, [`fatal: Not a valid object name ${target}`], 128);

      const ancestors = getCommitAncestors(repo, hash);
      const includeLightweight = Boolean(cmd.flags.tags);
      let bestTag: { name: string; distance: number } | null = null;

      const commits = listCommitsReachable(repo, [hash]);
      for (const [tagName, tagTarget] of Object.entries(repo.refs.tags)) {
        const obj = repo.objects[tagTarget];
        const isAnnotated = obj?.type === 'tag';
        if (!isAnnotated && !includeLightweight) continue;
        const commitHash = obj?.type === 'tag' ? obj.object : tagTarget;
        if (!ancestors.has(commitHash)) continue;
        const dist = commits.findIndex((c) => c.hash === commitHash);
        if (dist !== -1 && (!bestTag || dist < bestTag.distance)) {
          bestTag = { name: tagName, distance: dist };
        }
      }

      if (!bestTag) {
        return errResult(universe, ['fatal: No names found, cannot describe anything.'], 128);
      }
      if (bestTag.distance === 0) {
        return okResult(universe, [bestTag.name]);
      }
      return okResult(universe, [`${bestTag.name}-${bestTag.distance}-g${hash.slice(0, 7)}`]);
    },
  });
}
