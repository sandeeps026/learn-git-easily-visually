export interface ParsedCommand {
  raw: string;
  program: string;
  subcommand: string | null;
  args: string[];
  flags: Record<string, string | boolean | string[]>;
  redirect?: { mode: '>' | '>>'; target: string };
  parseError?: string;
}

interface ShellToken {
  value: string;
  quoted: boolean;
}

/**
 * Splits a command line on `&&` and `;` outside quotes.
 */
export function splitCommandChain(input: string): Array<{ segment: string; op: '&&' | ';' | null }> {
  const segments: Array<{ segment: string; op: '&&' | ';' | null }> = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let escape = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escape) {
      cur += ch;
      escape = false;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      cur += ch;
      escape = true;
      continue;
    }
    if ((ch === '"' || ch === "'") && (!quote || quote === ch)) {
      quote = quote ? null : (ch as '"' | "'");
      cur += ch;
      continue;
    }
    if (!quote) {
      if (ch === '&' && input[i + 1] === '&') {
        if (cur.trim()) segments.push({ segment: cur.trim(), op: '&&' });
        cur = '';
        i++;
        continue;
      }
      if (ch === ';') {
        if (cur.trim()) segments.push({ segment: cur.trim(), op: ';' });
        cur = '';
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim()) {
    segments.push({ segment: cur.trim(), op: null });
  }
  return segments;
}

export function tokenizeShellDetailed(input: string): { tokens: ShellToken[]; unclosedQuote?: string } {
  const tokens: ShellToken[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let escape = false;
  let hasToken = false;
  let wasQuoted = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escape) {
      cur += ch === 'n' ? '\n' : ch === 't' ? '\t' : ch;
      escape = false;
      hasToken = true;
      continue;
    }
    if (ch === '\\' && quote !== "'") {
      escape = true;
      hasToken = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      hasToken = true;
      wasQuoted = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      wasQuoted = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push({ value: cur, quoted: wasQuoted });
        cur = '';
        hasToken = false;
        wasQuoted = false;
      }
      continue;
    }
    if (ch === '>') {
      if (hasToken) {
        tokens.push({ value: cur, quoted: wasQuoted });
        cur = '';
        hasToken = false;
        wasQuoted = false;
      }
      if (input[i + 1] === '>') {
        tokens.push({ value: '>>', quoted: false });
        i++;
      } else {
        tokens.push({ value: '>', quoted: false });
      }
      continue;
    }
    cur += ch;
    hasToken = true;
  }
  if (hasToken) {
    tokens.push({ value: cur, quoted: wasQuoted });
  }
  return { tokens, unclosedQuote: quote ?? undefined };
}

export function tokenizeShell(input: string): string[] {
  return tokenizeShellDetailed(input).tokens.map((t) => t.value);
}

const GIT_VALUE_FLAGS = new Set([
  'm',
  'b',
  'B',
  'c',
  'C',
  'n',
  't',
  'o',
  'onto',
  'author',
  'date',
  'depth',
  'branch',
  'abbrev',
  'format',
  'pretty',
  'strategy',
]);

// Subcommands where `-m` is a boolean flag (e.g. `git branch -m <old> <new>`) rather than `-m <message>`
const BOOLEAN_M_SUBCOMMANDS = new Set(['branch']);

export function parseCommand(raw: string): ParsedCommand | null {
  const { tokens: detailed, unclosedQuote } = tokenizeShellDetailed(raw.trim());
  if (detailed.length === 0) return null;

  if (unclosedQuote) {
    return {
      raw,
      program: detailed[0].value,
      subcommand: null,
      args: [],
      flags: {},
      parseError: `bash: syntax error: unclosed ${unclosedQuote} quote`,
    };
  }

  let redirect: ParsedCommand['redirect'];
  const redirIdx = detailed.findIndex((t) => !t.quoted && (t.value === '>' || t.value === '>>'));
  const mainDetailed = redirIdx !== -1 ? detailed.slice(0, redirIdx) : detailed;
  if (redirIdx !== -1) {
    const targetTok = detailed[redirIdx + 1];
    if (!targetTok) {
      return {
        raw,
        program: detailed[0].value,
        subcommand: null,
        args: [],
        flags: {},
        parseError: `bash: syntax error near unexpected token 'newline' (missing filename after ${detailed[redirIdx].value})`,
      };
    }
    redirect = {
      mode: detailed[redirIdx].value as '>' | '>>',
      target: targetTok.value,
    };
  }

  if (mainDetailed.length === 0) {
    return {
      raw,
      program: '',
      subcommand: null,
      args: [],
      flags: {},
      parseError: `bash: syntax error near unexpected token '${redirect?.mode ?? '>'}'`,
    };
  }

  const mainTokens = mainDetailed.map((t) => t.value);
  const program = mainTokens[0];
  let idx = 1;
  let subcommand: string | null = null;

  // Special handling for echo: keep all arguments verbatim except leading -n / -e / -E
  if (program === 'echo') {
    const flags: Record<string, string | boolean | string[]> = {};
    while (idx < mainDetailed.length && !mainDetailed[idx].quoted && /^-[neE]+$/.test(mainTokens[idx])) {
      for (const c of mainTokens[idx].slice(1)) {
        flags[c] = true;
      }
      idx++;
    }
    return {
      raw,
      program,
      subcommand: null,
      args: mainTokens.slice(idx),
      flags,
      redirect,
    };
  }

  if (program === 'git' && mainTokens[idx] && !mainTokens[idx].startsWith('-')) {
    subcommand = mainTokens[idx];
    idx++;
  } else if (program === 'git' && (mainTokens[idx] === '--version' || mainTokens[idx] === '-v')) {
    subcommand = '--version';
    idx++;
  } else if (program === 'git' && (mainTokens[idx] === '--help' || mainTokens[idx] === '-h')) {
    subcommand = 'help';
    idx++;
  }

  const args: string[] = [];
  const flags: Record<string, string | boolean | string[]> = {};
  let doubleDash = false;
  const isGit = program === 'git';

  const isValueFlag = (key: string) => {
    if (!isGit) return false;
    if (key === 'm' && subcommand && BOOLEAN_M_SUBCOMMANDS.has(subcommand)) return false;
    return GIT_VALUE_FLAGS.has(key);
  };

  const assignFlag = (key: string, val: string | boolean) => {
    if (key === 'm' && typeof val === 'string' && typeof flags[key] === 'string') {
      flags[key] = `${flags[key]}\n\n${val}`;
    } else {
      flags[key] = val;
    }
  };

  for (; idx < mainTokens.length; idx++) {
    const tok = mainTokens[idx];
    if (doubleDash) {
      args.push(tok);
      continue;
    }
    if (tok === '--') {
      doubleDash = true;
      continue;
    }
    if (tok.startsWith('--')) {
      const eq = tok.indexOf('=');
      if (eq !== -1) {
        const key = tok.slice(2, eq);
        const val = tok.slice(eq + 1);
        assignFlag(key, val);
      } else {
        const key = tok.slice(2);
        if (isValueFlag(key) && mainTokens[idx + 1] && !mainTokens[idx + 1].startsWith('-')) {
          assignFlag(key, mainTokens[++idx]);
        } else {
          flags[key] = true;
        }
      }
      continue;
    }
    if (tok.startsWith('-') && tok.length > 1) {
      // Handle numeric shorthand like `git log -5` -> `-n 5`
      if (isGit && /^-\d+$/.test(tok)) {
        flags.n = tok.slice(1);
        continue;
      }
      const chars = tok.slice(1);
      for (let j = 0; j < chars.length; j++) {
        const c = chars[j];
        if (isValueFlag(c)) {
          const rest = chars.slice(j + 1);
          if (rest.length > 0) {
            assignFlag(c, rest);
          } else if (mainTokens[idx + 1] !== undefined) {
            assignFlag(c, mainTokens[++idx]);
          } else {
            flags[c] = true;
          }
          break;
        } else {
          flags[c] = true;
        }
      }
      continue;
    }
    args.push(tok);
  }

  return { raw, program, subcommand, args, flags, redirect };
}
