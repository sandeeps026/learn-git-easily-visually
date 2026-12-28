import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, SkipForward, X } from 'lucide-react';
import { computeFileDiff, getActiveRepo, type RebaseTodoItem } from '../../engine';
import { useRepoStore } from '../../store/useRepoStore';
import { useUIStore } from '../../store/useUIStore';

export function Modals() {
  const {
    universe,
    interactivePrompt,
    submitInteractiveRebase,
    dismissInteractivePrompt,
    runCommand,
  } = useRepoStore();
  const {
    settingsOpen,
    setSettingsOpen,
    learningMode,
    setLearningMode,
    reducedMotion,
    setReducedMotion,
    theme,
    toggleTheme,
  } = useUIStore();

  const rebasePayload =
    interactivePrompt?.type === 'rebase-todo'
      ? (interactivePrompt.payload as { todo: RebaseTodoItem[]; onto: string })
      : null;

  const patchPayload =
    interactivePrompt?.type === 'add-patch'
      ? (interactivePrompt.payload as { files: string[] })
      : null;

  const [todoItems, setTodoItems] = useState<RebaseTodoItem[]>([]);
  const [skippedFiles, setSkippedFiles] = useState<string[]>([]);

  useEffect(() => {
    if (rebasePayload) {
      setTodoItems(rebasePayload.todo);
    } else {
      setTodoItems([]);
    }
  }, [rebasePayload]);

  useEffect(() => {
    if (patchPayload) {
      setSkippedFiles([]);
    }
  }, [patchPayload]);

  const repo = getActiveRepo(universe);
  const remainingPatchFiles = patchPayload
    ? patchPayload.files.filter((f) => !skippedFiles.includes(f))
    : [];

  return (
    <>
      {/* Interactive Rebase Modal */}
      {rebasePayload && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-700 bg-[#13171e] text-slate-100 shadow-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-700 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Interactive Rebase Todo</h2>
                <p className="text-xs text-slate-400">
                  Reordering or combining commits onto {rebasePayload.onto} (oldest commit is at the top)
                </p>
              </div>
              <button
                onClick={() => {
                  setTodoItems([]);
                  dismissInteractivePrompt();
                }}
                className="p-1 rounded hover:bg-white/10"
                aria-label="Close rebase modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 max-h-80 overflow-y-auto">
              {(todoItems.length ? todoItems : rebasePayload.todo).map((item, idx) => (
                <div
                  key={`${item.hash}-${idx}`}
                  className="flex items-center gap-2 p-2 rounded border border-slate-700 bg-[#0d1117] text-xs"
                >
                  <select
                    aria-label={`Action for ${item.hash.slice(0, 7)}`}
                    value={item.action}
                    onChange={(e) => {
                      const next = [...(todoItems.length ? todoItems : rebasePayload.todo)];
                      next[idx] = {
                        ...next[idx],
                        action: e.target.value as RebaseTodoItem['action'],
                      };
                      setTodoItems(next);
                    }}
                    className="px-2 py-1 rounded bg-[#161b22] border border-slate-600 font-mono"
                  >
                    <option value="pick">pick</option>
                    <option value="reword">reword</option>
                    <option value="edit">edit</option>
                    <option value="squash" disabled={idx === 0}>
                      squash {idx === 0 ? '(needs prev)' : ''}
                    </option>
                    <option value="fixup" disabled={idx === 0}>
                      fixup {idx === 0 ? '(needs prev)' : ''}
                    </option>
                    <option value="drop">drop</option>
                  </select>
                  <span className="font-mono text-cyan-400">{item.hash.slice(0, 7)}</span>
                  <input
                    value={item.message}
                    disabled={item.action !== 'reword'}
                    onChange={(e) => {
                      const next = [...(todoItems.length ? todoItems : rebasePayload.todo)];
                      next[idx] = { ...next[idx], message: e.target.value };
                      setTodoItems(next);
                    }}
                    className="flex-1 bg-transparent border-b border-transparent focus:border-blue-500 focus:outline-none disabled:opacity-80"
                  />
                  <button
                    disabled={idx === 0}
                    onClick={() => {
                      const list = [...(todoItems.length ? todoItems : rebasePayload.todo)];
                      [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
                      if (list[0] && (list[0].action === 'squash' || list[0].action === 'fixup')) {
                        list[0] = { ...list[0], action: 'pick' };
                      }
                      setTodoItems(list);
                    }}
                    className="p-1 rounded hover:bg-white/10 disabled:opacity-30"
                    title="Move up"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    disabled={idx === (todoItems.length ? todoItems : rebasePayload.todo).length - 1}
                    onClick={() => {
                      const list = [...(todoItems.length ? todoItems : rebasePayload.todo)];
                      [list[idx + 1], list[idx]] = [list[idx], list[idx + 1]];
                      if (list[0] && (list[0].action === 'squash' || list[0].action === 'fixup')) {
                        list[0] = { ...list[0], action: 'pick' };
                      }
                      setTodoItems(list);
                    }}
                    className="p-1 rounded hover:bg-white/10 disabled:opacity-30"
                    title="Move down"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="px-4 py-3 border-t border-slate-700 flex justify-end gap-2">
              <button
                onClick={() => {
                  setTodoItems([]);
                  runCommand('git rebase --abort');
                  dismissInteractivePrompt();
                }}
                className="px-3 py-1.5 rounded border border-slate-600 text-xs hover:bg-white/5"
              >
                Abort
              </button>
              <button
                onClick={() => {
                  const list = todoItems.length ? todoItems : rebasePayload.todo;
                  setTodoItems([]);
                  submitInteractiveRebase(list);
                }}
                className="px-3 py-1.5 rounded bg-blue-600 text-white text-xs font-medium hover:bg-blue-500 flex items-center gap-1"
              >
                <Check className="w-3.5 h-3.5" /> Execute Rebase
              </button>
            </div>
          </div>
        </div>
      )}

      {/* git add -p Interactive Patch Modal */}
      {patchPayload && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-xl border border-slate-700 bg-[#13171e] text-slate-100 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Interactive Patch Staging (git add -p)</h2>
              <button onClick={dismissInteractivePrompt} className="p-1 rounded hover:bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Review diff hunks before choosing which modified files to stage:
            </p>
            <div className="space-y-3 max-h-80 overflow-y-auto">
              {remainingPatchFiles.length === 0 ? (
                <p className="text-xs text-slate-400 italic">All changes reviewed.</p>
              ) : (
                remainingPatchFiles.map((file) => {
                  const idxEntry = repo.index[file]?.[0];
                  const idxObj = idxEntry ? repo.objects[idxEntry.hash] : undefined;
                  const idxContent = idxObj && idxObj.type === 'blob' ? idxObj.content : undefined;
                  const diff = computeFileDiff(file, idxContent, repo.workingTree[file]);
                  return (
                    <div
                      key={file}
                      className="rounded-lg border border-slate-700 bg-[#0d1117] overflow-hidden text-xs"
                    >
                      <div className="px-3 py-2 bg-[#161b22] border-b border-slate-700 flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-cyan-400">{file}</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => {
                              runCommand(`git add -- ${JSON.stringify(file)}`);
                              setSkippedFiles((prev) => [...prev, file]);
                            }}
                            className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" /> Stage (y)
                          </button>
                          <button
                            onClick={() => setSkippedFiles((prev) => [...prev, file])}
                            className="px-2 py-1 rounded border border-slate-600 hover:bg-white/5 text-[11px] flex items-center gap-1"
                          >
                            <SkipForward className="w-3 h-3" /> Skip (n)
                          </button>
                        </div>
                      </div>
                      {diff && (
                        <div className="p-2 font-mono text-[11px] space-y-0.5 max-h-36 overflow-y-auto">
                          {diff.lines.map((l, i) => (
                            <div
                              key={i}
                              className={
                                l.type === 'add'
                                  ? 'text-emerald-400 bg-emerald-500/10 px-1'
                                  : l.type === 'del'
                                    ? 'text-rose-400 bg-rose-500/10 px-1'
                                    : 'text-slate-500 px-1'
                              }
                            >
                              {l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' '} {l.content}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <div className="flex justify-end">
              <button
                onClick={dismissInteractivePrompt}
                className="px-3 py-1.5 rounded bg-blue-600 text-white text-xs"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#13171e] text-slate-900 dark:text-slate-100 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Workspace Settings</h2>
              <button
                onClick={() => setSettingsOpen(false)}
                className="p-1 rounded hover:bg-slate-200 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="flex items-center justify-between p-2.5 rounded border border-slate-200 dark:border-[#2a303a]">
                <div>
                  <div className="font-medium">Educational Error Explanations</div>
                  <div className="text-slate-500">Show helpful guidance when commands fail</div>
                </div>
                <input
                  type="checkbox"
                  checked={learningMode}
                  onChange={(e) => setLearningMode(e.target.checked)}
                />
              </label>

              <label className="flex items-center justify-between p-2.5 rounded border border-slate-200 dark:border-[#2a303a]">
                <div>
                  <div className="font-medium">Reduced Motion</div>
                  <div className="text-slate-500">Minimize animated transitions in visualizers</div>
                </div>
                <input
                  type="checkbox"
                  checked={reducedMotion}
                  onChange={(e) => setReducedMotion(e.target.checked)}
                />
              </label>

              <div className="flex items-center justify-between p-2.5 rounded border border-slate-200 dark:border-[#2a303a]">
                <div>
                  <div className="font-medium">Color Theme</div>
                  <div className="text-slate-500">Current: {theme === 'dark' ? 'Dark Charcoal' : 'Light'}</div>
                </div>
                <button
                  onClick={toggleTheme}
                  className="px-3 py-1 rounded bg-blue-600 text-white"
                >
                  Switch
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
