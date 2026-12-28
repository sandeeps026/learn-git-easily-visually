export type GitObjectType = 'blob' | 'tree' | 'commit' | 'tag';

export interface GitSignature {
  name: string;
  email: string;
  timestamp: number;
  timezone: string;
}

export interface GitBlob {
  type: 'blob';
  hash: string;
  content: string;
}

export interface GitTreeEntry {
  mode: '100644' | '100755' | '040000';
  type: 'blob' | 'tree';
  name: string;
  hash: string;
}

export interface GitTree {
  type: 'tree';
  hash: string;
  entries: Record<string, GitTreeEntry>;
}

export interface GitCommit {
  type: 'commit';
  hash: string;
  tree: string;
  parents: string[];
  author: GitSignature;
  committer: GitSignature;
  message: string;
  timestamp: number;
}

export interface GitTagObject {
  type: 'tag';
  hash: string;
  object: string;
  objectType: GitObjectType;
  tag: string;
  tagger: GitSignature;
  message: string;
}

export type GitObject = GitBlob | GitTree | GitCommit | GitTagObject;

export interface IndexEntry {
  path: string;
  hash: string;
  mode: '100644' | '100755';
  stage: 0 | 1 | 2 | 3; // 0 = clean, 1 = base, 2 = ours, 3 = theirs
}

export type IndexMap = Record<string, IndexEntry[]>;

export type HeadState =
  | { type: 'symbolic'; ref: string }
  | { type: 'detached'; hash: string };

export interface ReflogEntry {
  id: string;
  ref: string;
  oldHash: string;
  newHash: string;
  action: string;
  message: string;
  timestamp: number;
}

export interface StashEntry {
  id: string;
  index: number;
  branch: string;
  baseCommit: string;
  message: string;
  indexSnapshot: IndexMap;
  workingTreeSnapshot: Record<string, string>;
  timestamp: number;
}

export interface RebaseTodoItem {
  action: 'pick' | 'reword' | 'edit' | 'squash' | 'fixup' | 'drop';
  hash: string;
  message: string;
}

export interface MergeState {
  targetBranch: string;
  targetHash: string;
  message: string;
  conflicts: string[];
  squash?: boolean;
}

export interface RebaseState {
  ontoHash: string;
  ontoLabel: string;
  originalBranch: string | null;
  originalHash: string;
  todo: RebaseTodoItem[];
  currentIndex: number;
  currentCommitHash: string | null;
  pendingMessage?: string;
  conflicts: string[];
  pausedForEdit?: boolean;
  interactive?: boolean;
}

export interface CherryPickState {
  sourceHashes: string[];
  currentIndex: number;
  conflicts: string[];
}

export interface RevertState {
  targetHash: string;
  message: string;
  conflicts: string[];
}

export interface BisectState {
  bad: string | null;
  good: string[];
  skipped: string[];
  current: string | null;
  originalHead: HeadState;
  candidates: string[];
  log: string[];
}

export interface WorktreeInfo {
  id: string;
  path: string;
  branch: string | null;
  headHash: string;
}

export interface SubmoduleInfo {
  name: string;
  path: string;
  url: string;
  commitHash: string;
}

export interface RemoteConfig {
  name: string;
  url: string;
  repoId: string;
}

export interface RepoConfig {
  'user.name': string;
  'user.email': string;
  'init.defaultBranch': string;
  [key: string]: string;
}

export interface RepositoryState {
  id: string;
  name: string;
  initialized: boolean;
  bare: boolean;
  objects: Record<string, GitObject>;
  workingTree: Record<string, string>;
  emptyDirs: string[];
  index: IndexMap;
  HEAD: HeadState;
  refs: {
    heads: Record<string, string>;
    remotes: Record<string, Record<string, string>>;
    tags: Record<string, string>; // tag name -> commit hash (lightweight) or tag object hash
  };
  upstreams: Record<string, { remote: string; branch: string }>;
  remotes: Record<string, RemoteConfig>;
  stashes: StashEntry[];
  reflog: ReflogEntry[];
  config: RepoConfig;
  notes: Record<string, string>; // commitHash -> note text
  rerere: Record<string, string>; // conflict signature -> resolved content
  sparseCheckout: string[] | null;
  worktrees: WorktreeInfo[];
  submodules: SubmoduleInfo[];
  mergeState: MergeState | null;
  rebaseState: RebaseState | null;
  cherryPickState: CherryPickState | null;
  revertState: RevertState | null;
  bisectState: BisectState | null;
}

export interface SimulationUniverse {
  activeRepoId: string;
  repos: Record<string, RepositoryState>;
  cwd: string;
  clock: number;
}

export type SupportLevel = 'full' | 'partial' | 'unsupported';

export interface VisualStep {
  title: string;
  detail: string;
  highlightArea?: 'working' | 'staging' | 'repository' | 'remote' | 'head';
}

export interface VisualOperationEvent {
  operation:
    | 'init'
    | 'add'
    | 'commit'
    | 'switch'
    | 'branch'
    | 'merge'
    | 'rebase'
    | 'cherry-pick'
    | 'reset'
    | 'revert'
    | 'stash'
    | 'fetch'
    | 'pull'
    | 'push'
    | 'tag'
    | 'restore'
    | 'clean';
  summary: string;
  steps: VisualStep[];
  affectedFiles?: string[];
  createdCommits?: string[];
  movedRefs?: Array<{ ref: string; from?: string; to?: string }>;
}

export interface EducationalExplanation {
  title: string;
  whatHappened: string;
  whyItHappened: string;
  suggestedCommand?: string;
  suggestedEffect?: string;
  isDestructiveWarning?: boolean;
}

export interface CommandResult {
  exitCode: number;
  stdout: string[];
  stderr: string[];
  universe: SimulationUniverse;
  visualEvent?: VisualOperationEvent;
  educational?: EducationalExplanation;
  clearTerminal?: boolean;
  interactivePrompt?: {
    type: 'rebase-todo' | 'add-patch';
    payload: unknown;
  };
}

export interface FileStatusEntry {
  path: string;
  staged: 'A' | 'M' | 'D' | 'R' | 'U' | null;
  unstaged: 'M' | 'D' | 'U' | '?' | null;
  ignored: boolean;
}
