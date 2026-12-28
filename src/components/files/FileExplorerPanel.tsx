import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Edit3,
  FileCode,
  FilePlus,
  Folder,
  FolderPlus,
  GitMerge,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  computeFileDiff,
  computeStatus,
  getActiveRepo,
  hasConflictMarkers,
  normalizePath,
  readTreeFlat,
  resolveHeadCommitHash,
} from '../../engine';
import { fileCommand } from '../../utils/fileCommand';
import { useUIStore } from '../../store/useUIStore';
import { useRepoStore } from '../../store/useRepoStore';

interface ConflictHunk {
  index: number;
  startLine: number;
  endLine: number;
  oursLabel: string;
  theirsLabel: string;
  ours: string;
  theirs: string;
}

function parseAllConflictBlocks(content: string): ConflictHunk[] {
  const lines = content.split('\n');
  const hunks: ConflictHunk[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].startsWith('<<<<<<<')) {
      const start = i;
      const sep = lines.findIndex((l, idx) => idx > start && l.startsWith('======='));
      const end = sep !== -1 ? lines.findIndex((l, idx) => idx > sep && l.startsWith('>>>>>>>')) : -1;
      if (sep !== -1 && end !== -1) {
        hunks.push({
          index: hunks.length,
          startLine: start,
          endLine: end,
          oursLabel: lines[start].replace('<<<<<<<', '').trim() || 'Current (HEAD)',
          theirsLabel: lines[end].replace('>>>>>>>', '').trim() || 'Incoming',
          ours: lines.slice(start + 1, sep).join('\n'),
          theirs: lines.slice(sep + 1, end).join('\n'),
        });
        i = end + 1;
        continue;
      }
    }
    i++;
  }
  return hunks;
}

export function FileExplorerPanel() {
  const {
    universe,
    updateWorkingFile,
    createWorkingFolder,
    renameWorkingFile,
    deleteWorkingFile,
    runCommand,
  } = useRepoStore();
  const repo = getActiveRepo(universe);
  const files = Object.keys(repo.workingTree).sort();

  const [selectedFile, setSelectedFile] = useState<string>(files[0] || '');
  const [newFileName, setNewFileName] = useState('');
  const [viewMode, setViewMode] = useState<'edit' | 'diff'>('edit');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);

  const request = useUIStore(s => s.fileRequest);
  useEffect(() => {
    if (!request) return;
    setSelectedFile(request.path);
    setViewMode('edit');
    useUIStore.setState({ fileRequest: null });
  }, [request]);

  const activeFile = repo.workingTree[selectedFile] !== undefined ? selectedFile : files[0] || '';
  const activeContent = activeFile ? repo.workingTree[activeFile] ?? '' : '';
  const statusMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeStatus>[number]>();
    if (repo.initialized) {
      for (const s of computeStatus(repo)) map.set(s.path, s);
    }
    return map;
  }, [repo]);

  const conflictHunks = useMemo(() => parseAllConflictBlocks(activeContent), [activeContent]);
  const conflictBlock = conflictHunks[0] ?? null;

  const unstagedDiff = useMemo(() => {
    if (!activeFile) return null;
    const idx = repo.index[activeFile]?.[0];
    const idxObj = idx ? repo.objects[idx.hash] : undefined;
    const idxContent = idxObj && idxObj.type === 'blob' ? idxObj.content : undefined;
    return computeFileDiff(activeFile, idxContent, activeContent);
  }, [repo, activeFile, activeContent]);

  const stagedDiff = useMemo(() => {
    if (!activeFile) return null;
    const headHash = resolveHeadCommitHash(repo);
    const headFiles = headHash ? readTreeFlat(repo, headHash) : {};
    const idx = repo.index[activeFile]?.[0];
    const idxObj = idx ? repo.objects[idx.hash] : undefined;
    const idxContent = idxObj && idxObj.type === 'blob' ? idxObj.content : undefined;
    return computeFileDiff(activeFile, headFiles[activeFile]?.content, idxContent);
  }, [repo, activeFile]);

  const flashNotice = (text: string, isError = false) => {
    setNotice({ text, isError });
    setTimeout(() => setNotice(null), 3000);
  };

  const handleCreateFile = (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = normalizePath(newFileName.trim(), '/');
    if (!clean) {
      flashNotice('Enter a valid file name (e.g. app.js or src/utils.ts).', true);
      return;
    }
    if (repo.workingTree[clean] !== undefined) {
      setSelectedFile(clean);
      setNewFileName('');
      flashNotice(`Opened existing file "${clean}".`);
      return;
    }
    updateWorkingFile(clean, '');
    setSelectedFile(clean);
    setViewMode('edit');
    setNewFileName('');
    flashNotice(`Created "${clean}".`);
  };

  const handleCreateFolder = () => {
    const clean = normalizePath(newFileName.trim(), '/');
    if (!clean) {
      flashNotice('Enter a folder name first (e.g. src/utils).', true);
      return;
    }
    createWorkingFolder(clean);
    setNewFileName('');
    flashNotice(`Created folder "${clean}/".`);
  };

  const resolveConflictChoice = (choice: 'ours' | 'theirs' | 'both', hunkIdx = 0) => {
    const hunk = conflictHunks[hunkIdx];
    if (!hunk || !activeFile) return;
    const lines = activeContent.split('\n');
    const middle =
      choice === 'ours'
        ? hunk.ours
        : choice === 'theirs'
          ? hunk.theirs
          : [hunk.ours, hunk.theirs].filter(Boolean).join('\n');
    const replacementLines = middle ? middle.split('\n') : [];
    const nextLines = [
      ...lines.slice(0, hunk.startLine),
      ...replacementLines,
      ...lines.slice(hunk.endLine + 1),
    ];
    updateWorkingFile(activeFile, nextLines.join('\n'));
    const remaining = conflictHunks.length - 1;
    flashNotice(
      remaining > 0
        ? `Resolved conflict ${hunkIdx + 1}; ${remaining} conflict(s) remaining in "${activeFile}".`
        : `Resolved all conflicts in "${activeFile}". Click Stage File to mark resolved.`
    );
  };

  return (
    <div className="h-full flex max-sm:flex-col bg-white dark:bg-[#0d1117] text-xs overflow-hidden">
      {/* Virtual File Tree */}
      <div className="max-sm:w-full max-sm:h-[37%] w-48 lg:w-52 shrink-0 border-r border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#13171e] flex flex-col">
        <div className="p-2 border-b border-slate-200 dark:border-[#2a303a] space-y-1.5">
          <form onSubmit={handleCreateFile} className="flex gap-1">
            <input
              aria-label="New file or folder path"
              value={newFileName}
              onChange={(e) => setNewFileName(e.target.value)}
              placeholder="New file (e.g. src/app.js)"
              className="flex-1 min-w-0 px-2 py-1 rounded text-[11px] bg-white dark:bg-[#0d1117] border border-slate-300 dark:border-[#2a303a] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              aria-label="Create file"
              title="Create file"
              className="p-1.5 rounded bg-blue-600 text-white hover:bg-blue-500 shrink-0"
            >
              <FilePlus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleCreateFolder}
              aria-label="Create folder"
              title="Create folder"
              className="p-1.5 rounded bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-white/20 shrink-0"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </form>
          {notice && (
            <div
              className={`px-2 py-1 rounded text-[10px] ${
                notice.isError
                  ? 'bg-rose-500/15 text-rose-400'
                  : 'bg-emerald-500/15 text-emerald-400'
              }`}
            >
              {notice.text}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          {repo.emptyDirs.map((dir) => (
            <div
              key={`dir-${dir}`}
              className="flex items-center gap-1.5 px-2 py-1 rounded font-mono text-[11px] text-slate-500 dark:text-slate-400"
            >
              <Folder className="w-3.5 h-3.5 shrink-0 text-amber-400/70" />
              <span className="truncate">{dir}/</span>
            </div>
          ))}

          {files.map((file) => {
            const st = statusMap.get(file);
            const isConflicted = hasConflictMarkers(repo.workingTree[file] || '') || st?.unstaged === 'U';
            return (
              <div
                key={file}
                className={`group flex items-center justify-between px-2 py-1.5 rounded cursor-pointer font-mono text-[11px] ${
                  activeFile === file
                    ? 'bg-blue-600/15 text-blue-600 dark:text-blue-400'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/5'
                }`}
                onClick={() => setSelectedFile(file)}
              >
                {renaming === file ? (
                  <input
                    autoFocus
                    value={renameDraft}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={() => {
                      const norm = normalizePath(renameDraft.trim(), '/');
                      if (norm && norm !== file && repo.workingTree[norm] !== undefined) {
                        flashNotice('That filename is already in use.', true);
                      } else if (norm && norm !== file) {
                        renameWorkingFile(file, norm);
                        setSelectedFile(norm);
                      }
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                    className="w-full px-1 bg-slate-900 text-white rounded"
                  />
                ) : (
                  <>
                    <span className="flex items-center gap-1.5 min-w-0 truncate">
                      <FileCode className="w-3.5 h-3.5 shrink-0 opacity-60" />
                      <span className="truncate">{file}</span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {isConflicted && <AlertCircle className="w-3 h-3 text-rose-400" />}
                      {st && !isConflicted && (
                        <span
                          className={`text-[10px] font-bold ${
                            st.staged ? 'text-emerald-400' : st.unstaged === '?' ? 'text-slate-400' : 'text-amber-400'
                          }`}
                        >
                          {st.unstaged || st.staged}
                        </span>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenaming(file);
                          setRenameDraft(file);
                        }}
                        title="Rename file"
                        className="opacity-40 group-hover:opacity-100 focus:opacity-100 p-0.5 hover:text-blue-400"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteWorkingFile(file);
                        }}
                        title="Delete file"
                        className="opacity-40 group-hover:opacity-100 focus:opacity-100 p-0.5 hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Code Editor / Diff / Conflict Resolver */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-auto">
        {activeFile ? (
          <>
            <div className="min-h-9 py-1 px-2.5 border-b border-slate-200 dark:border-[#2a303a] bg-slate-50 dark:bg-[#13171e] flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-mono font-medium text-slate-800 dark:text-slate-200 truncate max-w-[160px]">
                {activeFile}
              </span>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  onClick={() => setViewMode('edit')}
                  className={`px-2 py-1 rounded text-[11px] whitespace-nowrap ${
                    viewMode === 'edit'
                      ? 'bg-blue-600/20 text-blue-400 font-medium'
                      : 'text-slate-500 hover:text-slate-200'
                  }`}
                >
                  Editor
                </button>
                <button
                  onClick={() => setViewMode('diff')}
                  className={`px-2 py-1 rounded text-[11px] whitespace-nowrap ${
                    viewMode === 'diff'
                      ? 'bg-blue-600/20 text-blue-400 font-medium'
                      : 'text-slate-500 hover:text-slate-200'
                  }`}
                >
                  Diff View
                </button>
                <button
                  onClick={() => {
                    if (conflictBlock) {
                      flashNotice('Choose a version or remove the conflict markers before staging.', true);
                      return;
                    }
                    const res = runCommand(fileCommand('add', activeFile, universe.cwd));
                    if (res.exitCode !== 0) {
                      flashNotice(res.stderr[0] || 'Initialize repo with `git init` before staging.', true);
                    } else {
                      flashNotice(`Staged "${activeFile}".`);
                    }
                  }}
                  className="px-2 py-1 rounded text-[11px] whitespace-nowrap bg-emerald-600/20 text-emerald-400 hover:bg-emerald-600/30 flex items-center gap-1"
                >
                  <Check className="w-3 h-3" /> Stage File
                </button>
                <button
                  onClick={() => {
                    const res = runCommand(fileCommand('restore', activeFile, universe.cwd));
                    if (res.exitCode !== 0) {
                      flashNotice(res.stderr[0] || 'Cannot restore untracked file.', true);
                    } else {
                      flashNotice(`Restored "${activeFile}".`);
                    }
                  }}
                  title="Restore to staged/HEAD version"
                  className="px-2 py-1 rounded text-[11px] whitespace-nowrap bg-slate-200 dark:bg-white/5 hover:bg-slate-300 dark:hover:bg-white/10 flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Restore
                </button>
              </div>
            </div>

            {conflictHunks.length > 0 && (
              <div className="p-2.5 bg-rose-500/10 border-b border-rose-500/30 space-y-2">
                <div className="flex items-center justify-between gap-2 text-rose-400 font-medium">
                  <span className="flex items-center gap-2">
                    <GitMerge className="w-4 h-4" />
                    <span>
                      {conflictHunks.length === 1
                        ? `Merge conflict detected in ${activeFile}`
                        : `${conflictHunks.length} merge conflicts detected in ${activeFile}`}
                    </span>
                  </span>
                </div>
                <div className="space-y-1.5">
                  {conflictHunks.map((hunk) => (
                    <div
                      key={hunk.index}
                      className="flex flex-wrap items-center justify-between gap-2 rounded bg-white/60 dark:bg-[#0d1117]/70 px-2 py-1.5 border border-rose-500/20"
                    >
                      <span className="font-mono text-[11px] text-slate-500">
                        {conflictHunks.length > 1
                          ? `Conflict #${hunk.index + 1} (line ${hunk.startLine + 1})`
                          : `Line ${hunk.startLine + 1}`}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          onClick={() => resolveConflictChoice('ours', hunk.index)}
                          className="px-2 py-1 rounded bg-blue-600 text-white text-[11px] hover:bg-blue-500"
                        >
                          Accept Current ({hunk.oursLabel})
                        </button>
                        <button
                          onClick={() => resolveConflictChoice('theirs', hunk.index)}
                          className="px-2 py-1 rounded bg-purple-600 text-white text-[11px] hover:bg-purple-500"
                        >
                          Accept Incoming ({hunk.theirsLabel})
                        </button>
                        <button
                          onClick={() => resolveConflictChoice('both', hunk.index)}
                          className="px-2 py-1 rounded bg-cyan-600 text-white text-[11px] hover:bg-cyan-500"
                        >
                          Accept Both
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {viewMode === 'edit' ? (
              <textarea
                aria-label={`Code editor for ${activeFile}`}
                value={activeContent}
                onChange={(e) => updateWorkingFile(activeFile, e.target.value)}
                placeholder="Start typing file contents…"
                spellCheck={false}
                className="flex-1 w-full p-3 font-mono text-xs leading-relaxed bg-white dark:bg-[#0d1117] text-slate-900 dark:text-slate-100 resize-none focus:outline-none"
              />
            ) : (
              <div className="flex-1 overflow-y-auto p-3 space-y-4 font-mono text-[11px]">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                    Unstaged Changes (Working Tree vs Staging Area)
                  </div>
                  {!unstagedDiff ? (
                    <p className="text-slate-500 italic">No unstaged changes.</p>
                  ) : (
                    <div className="rounded border border-slate-200 dark:border-[#2a303a] p-2 space-y-0.5">
                      {unstagedDiff.lines.map((l, i) => (
                        <div
                          key={i}
                          className={
                            l.type === 'add'
                              ? 'bg-emerald-500/15 text-emerald-400 px-1.5'
                              : l.type === 'del'
                                ? 'bg-rose-500/15 text-rose-400 px-1.5'
                                : 'text-slate-500 px-1.5'
                          }
                        >
                          {l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' '} {l.content}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-400 mb-1">
                    Staged Changes (Staging Area vs HEAD)
                  </div>
                  {!stagedDiff ? (
                    <p className="text-slate-500 italic">No staged changes.</p>
                  ) : (
                    <div className="rounded border border-slate-200 dark:border-[#2a303a] p-2 space-y-0.5">
                      {stagedDiff.lines.map((l, i) => (
                        <div
                          key={i}
                          className={
                            l.type === 'add'
                              ? 'bg-emerald-500/15 text-emerald-400 px-1.5'
                              : l.type === 'del'
                                ? 'bg-rose-500/15 text-rose-400 px-1.5'
                                : 'text-slate-500 px-1.5'
                          }
                        >
                          {l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' '} {l.content}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-slate-500">
            Create a file on the left (or use `touch` / `echo &gt;` in the terminal) to start editing.
          </div>
        )}
      </div>
    </div>
  );
}
