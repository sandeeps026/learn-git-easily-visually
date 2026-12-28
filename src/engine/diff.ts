export interface DiffLine {
  type: 'context' | 'add' | 'del';
  content: string;
  oldLine?: number;
  newLine?: number;
}

export interface FileDiff {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  lines: DiffLine[];
  additions: number;
  deletions: number;
}

function splitLines(text: string): string[] {
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

/**
 * Computes line-level diff using Myers/LCS dynamic programming.
 */
export function diffLines(oldText: string, newText: string): DiffLine[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const m = a.length;
  const n = b.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let oldLn = 1;
  let newLn = 1;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      result.push({ type: 'context', content: a[i], oldLine: oldLn++, newLine: newLn++ });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: 'del', content: a[i], oldLine: oldLn++ });
      i++;
    } else {
      result.push({ type: 'add', content: b[j], newLine: newLn++ });
      j++;
    }
  }

  while (i < m) {
    result.push({ type: 'del', content: a[i], oldLine: oldLn++ });
    i++;
  }
  while (j < n) {
    result.push({ type: 'add', content: b[j], newLine: newLn++ });
    j++;
  }

  return result;
}

export function computeFileDiff(
  path: string,
  oldContent: string | undefined,
  newContent: string | undefined
): FileDiff | null {
  if (oldContent === newContent) return null;
  const status: FileDiff['status'] =
    oldContent === undefined ? 'added' : newContent === undefined ? 'deleted' : 'modified';
  const lines = diffLines(oldContent ?? '', newContent ?? '');
  let additions = 0;
  let deletions = 0;
  for (const l of lines) {
    if (l.type === 'add') additions++;
    if (l.type === 'del') deletions++;
  }
  return { path, status, lines, additions, deletions };
}

export function formatUnifiedDiff(diff: FileDiff): string[] {
  const out: string[] = [`diff --git a/${diff.path} b/${diff.path}`];
  if (diff.status === 'added') {
    out.push('new file mode 100644');
    out.push('--- /dev/null');
    out.push(`+++ b/${diff.path}`);
  } else if (diff.status === 'deleted') {
    out.push('deleted file mode 100644');
    out.push(`--- a/${diff.path}`);
    out.push('+++ /dev/null');
  } else {
    out.push(`--- a/${diff.path}`);
    out.push(`+++ b/${diff.path}`);
  }
  const oldCount = diff.lines.filter((l) => l.type !== 'add').length;
  const newCount = diff.lines.filter((l) => l.type !== 'del').length;
  out.push(`@@ -${oldCount > 0 ? 1 : 0},${oldCount} +${newCount > 0 ? 1 : 0},${newCount} @@`);
  for (const l of diff.lines) {
    if (l.type === 'context') out.push(` ${l.content}`);
    else if (l.type === 'del') out.push(`-${l.content}`);
    else out.push(`+${l.content}`);
  }
  return out;
}

export interface ThreeWayMergeResult {
  merged: string;
  hasConflict: boolean;
}

/**
 * Performs line-based 3-way merge (base, ours, theirs).
 * Resolves non-overlapping hunks automatically and emits standard Git conflict markers
 * when both ours and theirs modify the same region differently.
 */
export function threeWayMergeText(
  base: string,
  ours: string,
  theirs: string,
  oursLabel = 'HEAD',
  theirsLabel = 'incoming'
): ThreeWayMergeResult {
  if (ours === theirs) return { merged: ours, hasConflict: false };
  if (ours === base) return { merged: theirs, hasConflict: false };
  if (theirs === base) return { merged: ours, hasConflict: false };

  const baseLines = splitLines(base);
  const oursLines = splitLines(ours);
  const theirsLines = splitLines(theirs);

  interface EditHunk {
    baseStart: number;
    baseEnd: number;
    replacement: string[];
  }

  function extractHunks(b: string[], target: string[]): EditHunk[] {
    const dl = diffLines(b.join('\n'), target.join('\n'));
    const hunks: EditHunk[] = [];
    let bIdx = 0;
    let i = 0;
    while (i < dl.length) {
      if (dl[i].type === 'context') {
        bIdx++;
        i++;
        continue;
      }
      const start = bIdx;
      const replacement: string[] = [];
      while (i < dl.length && dl[i].type !== 'context') {
        if (dl[i].type === 'del') {
          bIdx++;
        } else {
          replacement.push(dl[i].content);
        }
        i++;
      }
      hunks.push({ baseStart: start, baseEnd: bIdx, replacement });
    }
    return hunks;
  }

  const oursHunks = extractHunks(baseLines, oursLines);
  const theirsHunks = extractHunks(baseLines, theirsLines);

  const out: string[] = [];
  let bPos = 0;
  let oIdx = 0;
  let tIdx = 0;
  let hasConflict = false;

  while (oIdx < oursHunks.length || tIdx < theirsHunks.length) {
    const o = oursHunks[oIdx];
    const t = theirsHunks[tIdx];

    if (o && (!t || o.baseEnd < t.baseStart || (o.baseEnd === t.baseStart && o.baseStart < t.baseStart))) {
      while (bPos < o.baseStart) out.push(baseLines[bPos++]);
      out.push(...o.replacement);
      bPos = o.baseEnd;
      oIdx++;
      continue;
    }

    if (t && (!o || t.baseEnd < o.baseStart || (t.baseEnd === o.baseStart && t.baseStart < o.baseStart))) {
      while (bPos < t.baseStart) out.push(baseLines[bPos++]);
      out.push(...t.replacement);
      bPos = t.baseEnd;
      tIdx++;
      continue;
    }

    // Overlapping hunks at the same base region
    if (o && t) {
      const start = Math.min(o.baseStart, t.baseStart);
      const end = Math.max(o.baseEnd, t.baseEnd);
      while (bPos < start) out.push(baseLines[bPos++]);

      // Compute exact replacements across [start, end)
      const oRep = [
        ...baseLines.slice(start, o.baseStart),
        ...o.replacement,
        ...baseLines.slice(o.baseEnd, end),
      ];
      const tRep = [
        ...baseLines.slice(start, t.baseStart),
        ...t.replacement,
        ...baseLines.slice(t.baseEnd, end),
      ];

      if (oRep.join('\n') === tRep.join('\n')) {
        out.push(...oRep);
      } else {
        hasConflict = true;
        out.push(`<<<<<<< ${oursLabel}`);
        out.push(...oRep);
        out.push('=======');
        out.push(...tRep);
        out.push(`>>>>>>> ${theirsLabel}`);
      }
      bPos = end;
      oIdx++;
      tIdx++;
    }
  }

  while (bPos < baseLines.length) {
    out.push(baseLines[bPos++]);
  }

  const trailingNewline = ours.endsWith('\n') || theirs.endsWith('\n') || base.endsWith('\n');
  return {
    merged: out.length > 0 ? out.join('\n') + (trailingNewline ? '\n' : '') : '',
    hasConflict,
  };
}
