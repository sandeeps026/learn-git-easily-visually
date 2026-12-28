import { useEffect, useRef, useState } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { AlertTriangle, Play, Lightbulb, Sparkles, Trash2 } from 'lucide-react';
import { getActiveRepo, getAutocompleteSuggestions, getHeadBranchName } from '../../engine';
import { useRepoStore } from '../../store/useRepoStore';
import { useUIStore } from '../../store/useUIStore';

interface InteractiveTerminalProps {
  compact?: boolean;
}

const DARK_THEME = {
  background: '#0d1117',
  foreground: '#e6edf3',
  cursor: '#22c55e',
  green: '#3fb950',
  cyan: '#39c5cf',
  magenta: '#bc8cff',
  red: '#f85149',
  yellow: '#d29922',
};

const LIGHT_THEME = {
  background: '#f8fafc',
  foreground: '#0f172a',
  cursor: '#2563eb',
  green: '#16a34a',
  cyan: '#0891b2',
  magenta: '#7c3aed',
  red: '#dc2626',
  yellow: '#ca8a04',
};

export function InteractiveTerminal({ compact = false }: InteractiveTerminalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const inputBufferRef = useRef('');
  const cursorPosRef = useRef(0);
  const historyIdxRef = useRef(-1);

  const { universe, terminalLogs, clearTerminal } = useRepoStore();
  const learningMode = useUIStore((s) => s.learningMode);
  const theme = useUIStore((s) => s.theme);

  const [suggestions, setSuggestions] = useState<string[]>([]);
  const guide = useUIStore(s => s.centerTab === 'guide');
  const transcript = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = transcript.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [guide, terminalLogs]);
  const localCommand = useRef(false);
  const quickHistory = useRef(-1);
  const quickInput = useRef<HTMLInputElement>(null);
  const draft = useUIStore(s => s.commandDraft);
  const [fallbackInput, setFallbackInput] = useState('');

  useEffect(() => {
    if (!draft) return;
    quickHistory.current = -1;
    setFallbackInput(draft);
    quickInput.current?.focus();
    useUIStore.setState({ commandDraft: '' });
  }, [draft]);

  const repo = getActiveRepo(universe);
  const branch = getHeadBranchName(repo);
  const lastEducational = terminalLogs.at(-1)?.educational;

  const writePrompt = (term: XTerm) => {
    const u = useRepoStore.getState().universe;
    const r = getActiveRepo(u);
    const br = r.initialized ? getHeadBranchName(r) : null;
    const branchLabel = br ? ` \x1b[35m(${br})\x1b[0m` : '';
    const cwdLabel = u.cwd === '/' ? `~/${r.name}` : `~/${r.name}${u.cwd}`;
    term.write(`\r\n\x1b[32muser@playground\x1b[0m \x1b[36m${cwdLabel}\x1b[0m${branchLabel}\r\n\x1b[32m$\x1b[0m `);
  };

  const replaceCurrentInput = (term: XTerm, nextText: string, nextCursor = nextText.length) => {
    const oldLen = inputBufferRef.current.length;
    const oldCursor = cursorPosRef.current;
    // Move cursor to start of input
    if (oldCursor > 0) {
      term.write(`\x1b[${oldCursor}D`);
    }
    // Overwrite with spaces and reset cursor
    if (oldLen > 0) {
      term.write(' '.repeat(oldLen));
      term.write(`\x1b[${oldLen}D`);
    }
    inputBufferRef.current = nextText;
    cursorPosRef.current = Math.max(0, Math.min(nextCursor, nextText.length));
    if (nextText.length > 0) {
      term.write(nextText);
      const back = nextText.length - cursorPosRef.current;
      if (back > 0) {
        term.write(`\x1b[${back}D`);
      }
    }
  };

  const writeLinesSafely = (term: XTerm, lines: string[], colorPrefix = '', colorSuffix = '') => {
    for (const rawLine of lines) {
      const subLines = rawLine.split(/\r?\n/);
      for (const sub of subLines) {
        term.writeln(`${colorPrefix}${sub}${colorSuffix}`);
      }
    }
  };

  const fromTerminal = (cmd: string) => {
    localCommand.current = true;
    try {
      return useRepoStore.getState().runCommand(cmd);
    } finally {
      localCommand.current = false;
    }
  };

  // Mirror editor and inspector commands without losing an unfinished shell line.
  useEffect(() => useRepoStore.subscribe((state, previous) => {
    const term = termRef.current;
    if (!term || localCommand.current || previous.terminalLogs === state.terminalLogs ||
        state.terminalVersion !== previous.terminalVersion) return;
    const entry = state.terminalLogs.at(-1);
    if (!entry?.command) return;
    const pending = inputBufferRef.current;
    const cursor = cursorPosRef.current;
    replaceCurrentInput(term, entry.command);
    term.write('\r\n');
    writeLinesSafely(term, entry.stdout);
    writeLinesSafely(term, entry.stderr, '\x1b[31m', '\x1b[0m');
    writePrompt(term);
    inputBufferRef.current = '';
    cursorPosRef.current = 0;
    replaceCurrentInput(term, pending, cursor);
  }), []);

  // Update theme dynamically without recreating terminal instance
  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = theme === 'dark' ? DARK_THEME : LIGHT_THEME;
    }
  }, [theme]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // xterm schedules an uncancellable viewport sync on open. Skip transient
    // mounts (including React StrictMode's initial effect replay).
    let cleanup: (() => void) | undefined;
    const init = window.setTimeout(() => {
      let disposed = false;
      let rafId = 0;

      const term = new XTerm({
        cursorBlink: true,
        fontFamily: "'JetBrains Mono', ui-monospace, monospace",
        fontSize: compact ? 12 : 13,
        lineHeight: 1.35,
        theme: useUIStore.getState().theme === 'dark' ? DARK_THEME : LIGHT_THEME,
      });

      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(el);

      const safeFit = () => {
        if (disposed || !el.isConnected || el.clientWidth === 0 || el.clientHeight === 0) return;
        try {
          fit.fit();
        } catch {
          // Ignore transient dimensions before renderer initializes
        }
      };

      rafId = requestAnimationFrame(() => {
        safeFit();
      });

      safeFit();
      inputBufferRef.current = '';
      cursorPosRef.current = 0;
      historyIdxRef.current = -1;
      for (const entry of useRepoStore.getState().terminalLogs) {
        if (entry.command) term.writeln('$ ' + entry.command);
        writeLinesSafely(term, entry.stdout);
        writeLinesSafely(term, entry.stderr, '\x1b[31m', '\x1b[0m');
      }
      writePrompt(term);

      termRef.current = term;
      fitRef.current = fit;

      const handleResize = () => {
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(safeFit);
      };
      const ro = new ResizeObserver(handleResize);
      ro.observe(el);

      const runLine = (cmdLine: string) => {
        const cmd = cmdLine.trim();
        term.write('\r\n');
        inputBufferRef.current = '';
        cursorPosRef.current = 0;
        historyIdxRef.current = -1;
        setSuggestions([]);

        if (cmd) {
          const res = fromTerminal(cmd);
          if (res.clearTerminal) {
            term.reset();
          } else {
            writeLinesSafely(term, res.stdout);
            writeLinesSafely(term, res.stderr, '\x1b[31m', '\x1b[0m');
          }
        }
        writePrompt(term);
      };

      const insertTextAtCursor = (text: string) => {
        const buf = inputBufferRef.current;
        const pos = cursorPosRef.current;
        const next = buf.slice(0, pos) + text + buf.slice(pos);
        replaceCurrentInput(term, next, pos + text.length);
        const curU = useRepoStore.getState().universe;
        setSuggestions(getAutocompleteSuggestions(curU, next).slice(0, 5));
      };

      const disposeData = term.onData((data) => {
        // Ctrl+L clear
        if (data === '\x0c') {
          useRepoStore.getState().clearTerminal();
          term.reset();
          inputBufferRef.current = '';
          cursorPosRef.current = 0;
          writePrompt(term);
          return;
        }

        // Ctrl+C cancel line
        if (data === '\x03') {
          term.write('^C');
          inputBufferRef.current = '';
          cursorPosRef.current = 0;
          historyIdxRef.current = -1;
          setSuggestions([]);
          writePrompt(term);
          return;
        }

        // Ctrl+U clear current line
        if (data === '\x15') {
          replaceCurrentInput(term, '', 0);
          setSuggestions([]);
          return;
        }

        // Ctrl+A / Home
        if (data === '\x01' || data === '\x1b[H' || data === '\x1b[1~') {
          if (cursorPosRef.current > 0) {
            term.write(`\x1b[${cursorPosRef.current}D`);
            cursorPosRef.current = 0;
          }
          return;
        }

        // Ctrl+E / End
        if (data === '\x05' || data === '\x1b[F' || data === '\x1b[4~') {
          const diff = inputBufferRef.current.length - cursorPosRef.current;
          if (diff > 0) {
            term.write(`\x1b[${diff}C`);
            cursorPosRef.current = inputBufferRef.current.length;
          }
          return;
        }

        // Ctrl+V paste from clipboard
        if (data === '\x16') {
          navigator.clipboard?.readText?.().then((clip) => {
            if (!clip) return;
            const cleaned = clip.replace(/\r?\n/g, ' ');
            insertTextAtCursor(cleaned);
          }).catch(() => {
            // Clipboard permission denied — ignore safely
          });
          return;
        }

        // Enter
        if (data === '\r') {
          runLine(inputBufferRef.current);
          return;
        }

        // Backspace
        if (data === '\x7f' || data === '\b') {
          const pos = cursorPosRef.current;
          if (pos > 0) {
            const buf = inputBufferRef.current;
            const next = buf.slice(0, pos - 1) + buf.slice(pos);
            replaceCurrentInput(term, next, pos - 1);
            const curU = useRepoStore.getState().universe;
            setSuggestions(getAutocompleteSuggestions(curU, next).slice(0, 5));
          }
          return;
        }

        // Delete key
        if (data === '\x1b[3~') {
          const pos = cursorPosRef.current;
          const buf = inputBufferRef.current;
          if (pos < buf.length) {
            const next = buf.slice(0, pos) + buf.slice(pos + 1);
            replaceCurrentInput(term, next, pos);
          }
          return;
        }

        // Left arrow
        if (data === '\x1b[D') {
          if (cursorPosRef.current > 0) {
            cursorPosRef.current -= 1;
            term.write('\x1b[D');
          }
          return;
        }

        // Right arrow
        if (data === '\x1b[C') {
          if (cursorPosRef.current < inputBufferRef.current.length) {
            cursorPosRef.current += 1;
            term.write('\x1b[C');
          }
          return;
        }

        // Tab autocomplete
        if (data === '\t') {
          const curU = useRepoStore.getState().universe;
          const matches = getAutocompleteSuggestions(curU, inputBufferRef.current);
          setSuggestions(matches.slice(0, 5));
          if (matches.length === 1) {
            replaceCurrentInput(term, matches[0]);
          } else if (matches.length > 1) {
            term.write('\r\n' + matches.slice(0, 6).join('  '));
            const saved = inputBufferRef.current;
            inputBufferRef.current = '';
            cursorPosRef.current = 0;
            writePrompt(term);
            replaceCurrentInput(term, saved);
          }
          return;
        }

        // Arrow Up (history)
        if (data === '\x1b[A') {
          const hist = useRepoStore.getState().commandHistory;
          if (hist.length === 0) return;
          const nextIdx = Math.min(historyIdxRef.current + 1, hist.length - 1);
          historyIdxRef.current = nextIdx;
          replaceCurrentInput(term, hist[nextIdx]);
          return;
        }

        // Arrow Down (history)
        if (data === '\x1b[B') {
          const hist = useRepoStore.getState().commandHistory;
          if (historyIdxRef.current <= 0) {
            historyIdxRef.current = -1;
            replaceCurrentInput(term, '');
          } else {
            historyIdxRef.current -= 1;
            replaceCurrentInput(term, hist[historyIdxRef.current]);
          }
          return;
        }

        // Ignore other escape/control sequences
        if (data.startsWith('\x1b')) return;

        // Handle multi-line pasted payloads vs normal printable text
        if (data.includes('\r') || data.includes('\n')) {
          const parts = data.split(/\r\n|\r|\n/);
          for (let i = 0; i < parts.length; i++) {
            const printable = parts[i].replace(/[^\x20-\x7e\u00a0-\uffff]/g, '');
            if (printable) insertTextAtCursor(printable);
            if (i < parts.length - 1) {
              runLine(inputBufferRef.current);
            }
          }
          return;
        }

        const printable = data.replace(/[^\x20-\x7e\u00a0-\uffff]/g, '');
        if (printable) {
          insertTextAtCursor(printable);
        }
      });

      cleanup = () => {
        termRef.current = null;
        disposed = true;
        cancelAnimationFrame(rafId);
        disposeData.dispose();
        ro.disconnect();
        term.dispose();
      };
    }, 0);
    return () => {
      window.clearTimeout(init);
      cleanup?.();
    };
  }, [compact, guide]);

  const executeExplicit = (cmd: string) => {
    const trimmed = cmd.trim();
    if (!trimmed) return;
    const term = termRef.current;
    const res = fromTerminal(trimmed);
    if (term) {
      replaceCurrentInput(term, trimmed);
      term.write('\r\n');
      inputBufferRef.current = '';
      cursorPosRef.current = 0;
      if (res.clearTerminal) {
        term.reset();
      } else {
        writeLinesSafely(term, res.stdout);
        writeLinesSafely(term, res.stderr, '\x1b[31m', '\x1b[0m');
      }
      writePrompt(term);
    }
    quickHistory.current = -1;
    setFallbackInput('');
    setSuggestions([]);
  };

  return (
    <div className="terminal-panel h-full flex flex-col bg-slate-50 dark:bg-[#0d1117] border-t border-slate-200 dark:border-[#2a303a]">
      <div className="terminal-bar h-9 shrink-0 px-3 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-[#2a303a] bg-slate-100 dark:bg-[#13171e] text-xs overflow-hidden">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0">
            Terminal
          </span>
          <span className="hidden sm:inline truncate text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {repo.initialized
              ? branch
                ? `HEAD -> ${branch}`
                : 'detached HEAD'
              : 'No repository yet'}
          </span>
          {suggestions.length > 0 && (
            <div className="hidden lg:flex items-center gap-1 overflow-auto">
              <Sparkles className="w-3 h-3 text-cyan-400" />
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => {
                    if (termRef.current) {
                      replaceCurrentInput(termRef.current, s);
                      termRef.current.focus();
                    }
                  }}
                  className="px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-500 dark:text-cyan-300 font-mono text-[10px] hover:bg-cyan-500/20"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">

          <button
            onClick={() => {
              clearTerminal();
              if (termRef.current) {
                termRef.current.reset();
                inputBufferRef.current = '';
                cursorPosRef.current = 0;
                writePrompt(termRef.current);
              }
            }}
            title="Clear terminal (Ctrl+L)"
            className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-white/5"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex">
        {guide ? (
          <div ref={transcript} role="log" aria-label="Command output" tabIndex={0} className="guide-output">
            {!terminalLogs.some(entry => entry.command) &&
              <p>Ready in <b>{repo.name}{universe.cwd === '/' ? '' : universe.cwd}</b>. Commands only affect this practice project.</p>}
            {terminalLogs.map(entry => entry.command && <div key={entry.id}>
              <b>$ {entry.command}</b>
              {entry.stdout.length > 0 && <div>{entry.stdout.join('\n')}</div>}
              {entry.stderr.length > 0 && <div className="command-error">{entry.stderr.join('\n')}</div>}
              {!entry.exitCode && !entry.stdout.length && !entry.stderr.length && <div>Command completed.</div>}
              {learningMode && entry.exitCode !== 0 && entry.educational && (
                <p>
                  {entry.educational.whatHappened}{' '}
                  {entry.educational.suggestedCommand && (
                    <button
                      type="button"
                      onClick={() => useUIStore.setState({ commandDraft: entry.educational!.suggestedCommand })}
                      className="underline text-cyan-400 hover:text-cyan-300 ml-1"
                    >
                      Try {entry.educational.suggestedCommand}
                    </button>
                  )}
                </p>
              )}
            </div>)}
          </div>
        ) : <div ref={containerRef} className="flex-1 min-w-0 h-full px-2 py-1 overflow-hidden" />}

        {!guide && learningMode && lastEducational && !compact && (
          <div className="hidden lg:flex w-[35%] max-w-80 shrink-0 border-l border-slate-200 dark:border-[#2a303a] bg-amber-500/5 dark:bg-[#141922] p-2.5 flex-col gap-1.5 overflow-y-auto text-xs">
            <div className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-300">
              {lastEducational.isDestructiveWarning ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Lightbulb className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{lastEducational.title}</span>
            </div>
            <p className="text-slate-600 dark:text-slate-300 text-[11px] leading-relaxed">
              {lastEducational.whatHappened}
            </p>
            <p className="text-slate-500 dark:text-slate-400 text-[11px] leading-relaxed">
              {lastEducational.whyItHappened}
            </p>
            {lastEducational.suggestedCommand && (
              <div className="mt-1 pt-1.5 border-t border-slate-200 dark:border-[#2a303a]">
                <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                  <span>Suggested Fix</span>
                  <button
                    type="button"
                    onClick={() =>
                      useUIStore.setState({ commandDraft: lastEducational.suggestedCommand })
                    }
                    className="text-cyan-400 hover:text-cyan-300 normal-case font-medium"
                  >
                    Insert Fix
                  </button>
                </div>
                <code className="block px-2 py-1 rounded bg-slate-900 text-cyan-300 font-mono text-[11px]">
                  {lastEducational.suggestedCommand}
                </code>
              </div>
            )}
          </div>
        )}
      </div>
      <form className="command-line" onSubmit={e => {
        e.preventDefault();
        executeExplicit(fallbackInput);
        quickInput.current?.focus();
      }}>
        <span aria-hidden="true">$</span>
        <input ref={quickInput} aria-label="Command input" spellCheck={false} autoComplete="off"
          autoCapitalize="off" value={fallbackInput} placeholder="Type a command here..."
          onChange={e => { quickHistory.current = -1; setFallbackInput(e.target.value); }}
          onKeyDown={e => {
            if (e.ctrlKey && e.key.toLowerCase() === 'l') {
              e.preventDefault();
              clearTerminal();
              if (termRef.current) {
                termRef.current.reset();
                inputBufferRef.current = '';
                cursorPosRef.current = 0;
                writePrompt(termRef.current);
              }
              return;
            }
            if (e.key === 'Tab' && !e.shiftKey && fallbackInput) {
              const matches = getAutocompleteSuggestions(universe, fallbackInput);
              if (matches.length === 1 && matches[0] !== fallbackInput) {
                e.preventDefault();
                setFallbackInput(matches[0]);
              }
              return;
            }
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            const history = useRepoStore.getState().commandHistory;
            if (!history.length || (quickHistory.current === -1 && e.key === 'ArrowDown')) return;
            e.preventDefault();
            quickHistory.current = Math.max(-1, Math.min(history.length - 1,
              quickHistory.current + (e.key === 'ArrowUp' ? 1 : -1)));
            setFallbackInput(history[quickHistory.current] ?? '');
          }} />
        <button type="submit" disabled={!fallbackInput.trim()}><Play size={14} fill="currentColor"/>Run</button>
      </form>
    </div>
  );
}
