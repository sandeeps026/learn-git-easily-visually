import { useMemo, useState } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, ExternalLink, Play, Search } from 'lucide-react';
import { CHEAT_SHEET_ITEMS } from '../data/cheatsheet';
import { COMMAND_COMPARISONS, ENCYCLOPEDIA_COMMANDS } from '../data/encyclopedia';
import { commandRegistry, ensureCommandsRegistered } from '../engine';
import { openWorkspace } from '../store/useRepoStore';
import { useUIStore } from '../store/useUIStore';

export function EncyclopediaPage() {
  ensureCommandsRegistered();
  const [tab, setTab] = useState<'commands' | 'comparisons' | 'cheatsheet' | 'coverage'>('commands');
  const [query, setQuery] = useState('');
  const { setCenterTab } = useUIStore();


  const q = query.trim().toLowerCase();

  const filteredCommands = useMemo(
    () =>
      ENCYCLOPEDIA_COMMANDS.filter(
        (c) =>
          !q ||
          c.command.toLowerCase().includes(q) ||
          c.summary.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q)
      ),
    [q]
  );

  const filteredCheat = useMemo(
    () =>
      CHEAT_SHEET_ITEMS.filter(
        (item) =>
          !q ||
          item.task.toLowerCase().includes(q) ||
          item.keywords.some((k) => k.toLowerCase().includes(q)) ||
          item.commands.some((c) => c.toLowerCase().includes(q))
      ),
    [q]
  );

  const coverage = commandRegistry.listAll();

  const tryInPlayground = (exampleCmd: string) => {
    openWorkspace('sandbox');
    setCenterTab('graph');
    useUIStore.setState({ terminalOpen: true, commandDraft: exampleCmd });
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <BookOpen className="w-6 h-6 text-blue-500" />
              Git Reference & Cheat Sheet
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Search commands, compare frequently confused workflows, or search by task.
            </p>
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search e.g. "undo last commit" or "rebase"…'
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-white dark:bg-[#13171e] border border-slate-200 dark:border-[#2a303a] text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-[#2a303a] pb-2">
          {[
            { id: 'commands', label: 'Command Encyclopedia' },
            { id: 'cheatsheet', label: 'Task Cheat Sheet' },
            { id: 'comparisons', label: 'Command Comparisons' },
            { id: 'coverage', label: `Simulator Coverage (${coverage.length})` },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium ${
                tab === t.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-white dark:bg-[#13171e] border border-slate-200 dark:border-[#2a303a] text-slate-600 dark:text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'commands' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredCommands.map((doc) => (
              <div
                key={doc.command}
                className="p-4 rounded-xl border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <code className="text-base font-bold text-blue-500">{doc.command}</code>
                    <div className="text-[11px] text-slate-500 mt-0.5">{doc.category}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        doc.risk === 'Safe'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : doc.risk === 'Moderate'
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {doc.risk}
                    </span>
                    <a
                      href={doc.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="p-1 rounded hover:bg-white/10 text-slate-400"
                      title="Official Git documentation"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>

                <code className="block px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#0d1117] font-mono text-[11px] text-cyan-500">
                  {doc.syntax}
                </code>

                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{doc.summary}</p>

                {doc.flags.length > 0 && (
                  <div className="space-y-1">
                    <div className="font-semibold text-slate-400 text-[10px] uppercase">Common Flags</div>
                    {doc.flags.map((f) => (
                      <div key={f.flag} className="flex gap-2">
                        <code className="font-mono text-purple-400 shrink-0">{f.flag}</code>
                        <span className="text-slate-500 dark:text-slate-400">{f.meaning}</span>
                      </div>
                    ))}
                  </div>
                )}

                {doc.riskNote && (
                  <div className="p-2 rounded bg-rose-500/10 border border-rose-500/20 text-rose-400 flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{doc.riskNote}</span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <div className="flex flex-wrap gap-1">
                    {doc.examples.slice(0, 2).map((ex) => (
                      <code key={ex} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#0d1117] text-[10px]">
                        {ex}
                      </code>
                    ))}
                  </div>
                  <button
                    onClick={() => tryInPlayground(doc.examples[0] || doc.command)}
                    className="px-2.5 py-1 rounded bg-blue-600 text-white hover:bg-blue-500 flex items-center gap-1 shrink-0"
                  >
                    <Play className="w-3 h-3" /> Try in Playground
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'cheatsheet' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredCheat.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] space-y-2 text-xs"
              >
                <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                  {item.task}
                </div>
                <div className="space-y-1">
                  {item.commands.map((c) => (
                    <code
                      key={c}
                      className="block px-2.5 py-1.5 rounded bg-slate-100 dark:bg-[#0d1117] font-mono text-cyan-500"
                    >
                      {c}
                    </code>
                  ))}
                </div>
                <p className="text-slate-600 dark:text-slate-300">{item.explanation}</p>
                {item.warning && (
                  <p className="text-amber-400 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    {item.warning}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'comparisons' && (
          <div className="space-y-4">
            {COMMAND_COMPARISONS.map((cmp) => (
              <div
                key={cmp.id}
                className="p-5 rounded-xl border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] space-y-3 text-xs"
              >
                <div>
                  <h2 className="text-base font-semibold">{cmp.title}</h2>
                  <p className="text-slate-500 mt-0.5">{cmp.summary}</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-[#2a303a] text-slate-400">
                        <th className="py-2 pr-4">Aspect</th>
                        <th className="py-2 pr-4 font-mono text-blue-400">{cmp.leftName}</th>
                        <th className="py-2 font-mono text-purple-400">{cmp.rightName}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cmp.rows.map((r) => (
                        <tr key={r.aspect} className="border-b border-slate-200/60 dark:border-[#2a303a]/60">
                          <td className="py-2 pr-4 font-medium">{r.aspect}</td>
                          <td className="py-2 pr-4 text-slate-600 dark:text-slate-300">{r.left}</td>
                          <td className="py-2 text-slate-600 dark:text-slate-300">{r.right}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="p-2.5 rounded bg-blue-500/10 border border-blue-500/20">
                    <strong className="text-blue-400">Use {cmp.leftName}:</strong> {cmp.whenToUseLeft}
                  </div>
                  <div className="p-2.5 rounded bg-purple-500/10 border border-purple-500/20">
                    <strong className="text-purple-400">Use {cmp.rightName}:</strong> {cmp.whenToUseRight}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'coverage' && (
          <div className="rounded-xl border border-slate-200 dark:border-[#2a303a] bg-white dark:bg-[#13171e] overflow-hidden text-xs">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#11161d] text-slate-400">
                  <th className="py-2.5 px-4">Command</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Support</th>
                  <th className="py-2.5 px-4">Summary</th>
                </tr>
              </thead>
              <tbody>
                {coverage.map((c) => (
                  <tr key={c.name} className="border-b border-slate-200/50 dark:border-[#2a303a]/50">
                    <td className="py-2 px-4 font-mono font-semibold text-blue-400">git {c.name}</td>
                    <td className="py-2 px-4 capitalize text-slate-500">{c.category}</td>
                    <td className="py-2 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          c.support === 'full'
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : c.support === 'partial'
                              ? 'bg-amber-500/15 text-amber-400'
                              : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {c.support === 'full' && <CheckCircle2 className="w-3 h-3" />}
                        {c.support}
                      </span>
                    </td>
                    <td className="py-2 px-4 text-slate-600 dark:text-slate-300">{c.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
