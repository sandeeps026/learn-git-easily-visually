export interface CheatSheetItem {
  id: string;
  task: string;
  keywords: string[];
  commands: string[];
  explanation: string;
  warning?: string;
}

export const CHEAT_SHEET_ITEMS: CheatSheetItem[] = [
  {
    id: 'undo-last-commit',
    task: 'Undo my last commit (keep my code changes)',
    keywords: ['undo', 'last commit', 'soft', 'reset', 'mistake'],
    commands: ['git reset --soft HEAD~1'],
    explanation: 'Moves your current branch back 1 commit while keeping all changes staged in the index.',
  },
  {
    id: 'discard-local-edits',
    task: 'Discard uncommitted edits in a file',
    keywords: ['discard', 'revert file', 'restore', 'undo changes', 'working directory'],
    commands: ['git restore <file>'],
    explanation: 'Overwrites the working directory file with the last staged or committed version.',
    warning: 'Uncommitted edits in that file will be permanently lost.',
  },
  {
    id: 'unstage-file',
    task: 'Remove a staged file from the staging area',
    keywords: ['unstage', 'remove staged', 'reset', 'restore'],
    commands: ['git restore --staged <file>'],
    explanation: 'Moves the file out of the staging area without deleting your working directory edits.',
  },
  {
    id: 'create-switch-branch',
    task: 'Create a new branch and switch to it',
    keywords: ['new branch', 'create branch', 'switch', 'checkout'],
    commands: ['git switch -c <branch-name>', 'git checkout -b <branch-name>'],
    explanation: 'Creates a branch pointer at HEAD and updates HEAD to point to it.',
  },
  {
    id: 'recover-deleted-commits',
    task: 'Recover deleted commits or a deleted branch',
    keywords: ['recover', 'lost commit', 'deleted branch', 'reflog', 'reset --hard'],
    commands: ['git reflog', 'git branch <name> <hash>', 'git reset --hard HEAD@{1}'],
    explanation: 'Checks local reflog history for previous HEAD positions and restores the commit or branch.',
  },
  {
    id: 'update-local-repo',
    task: 'Update my local repository with remote changes',
    keywords: ['update', 'sync', 'pull', 'fetch', 'remote', 'behind'],
    commands: ['git fetch origin', 'git pull --rebase'],
    explanation: 'Downloads new commits from origin and replays or merges them onto your current branch.',
  },
  {
    id: 'combine-commits',
    task: 'Combine multiple commits into one (squash)',
    keywords: ['combine', 'squash', 'merge commits', 'rebase', 'clean history'],
    commands: ['git rebase -i main'],
    explanation: 'Opens interactive rebase so you can mark follow-up commits as squash or fixup.',
    warning: 'Do not squash or rebase commits already pushed to a shared branch.',
  },
  {
    id: 'find-bug-commit',
    task: 'Find the commit that introduced a bug',
    keywords: ['find bug', 'bisect', 'regression', 'binary search'],
    commands: ['git bisect start', 'git bisect bad', 'git bisect good <old-tag>'],
    explanation: 'Uses binary search across commit history to pinpoint the exact breaking commit.',
  },
  {
    id: 'save-wip-switch',
    task: 'Save uncommitted work temporarily to switch branches',
    keywords: ['stash', 'wip', 'save changes', 'switch branch'],
    commands: ['git stash', 'git switch <other-branch>', 'git stash pop'],
    explanation: 'Shelves dirty changes onto the stash stack and restores them later.',
  },
  {
    id: 'fix-commit-message',
    task: 'Fix the last commit message or add a forgotten file',
    keywords: ['amend', 'typo', 'commit message', 'forgot file'],
    commands: ['git add <forgotten-file>', 'git commit --amend -m "New message"'],
    explanation: 'Replaces the tip commit with an updated snapshot and message.',
  },
  {
    id: 'blame-file-lines',
    task: 'See who last changed each line of a file',
    keywords: ['blame', 'author', 'who edited', 'line history'],
    commands: ['git blame <file>', 'git show <commit-hash>'],
    explanation: 'Shows the commit hash and author beside every line in a tracked file.',
  },
  {
    id: 'delete-remote-branch',
    task: 'Delete a branch on the remote repository',
    keywords: ['delete remote branch', 'cleanup', 'origin', 'push delete'],
    commands: ['git push origin --delete <branch-name>'],
    explanation: 'Removes the branch reference from the remote repository after a PR is merged.',
  },
];
