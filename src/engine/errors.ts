import type { EducationalExplanation } from './types';

export function notAGitRepoError(): { stderr: string[]; educational: EducationalExplanation } {
  return {
    stderr: ['fatal: not a git repository (or any of the parent directories): .git'],
    educational: {
      title: 'Not a Git Repository',
      whatHappened: 'Git looked for a .git metadata directory in this folder and could not find one.',
      whyItHappened: 'You need to initialize a repository (or clone an existing one) before running Git commands here.',
      suggestedCommand: 'git init',
      suggestedEffect: 'Creates a .git database and initializes the default branch (main).',
    },
  };
}

export function noUpstreamError(branch: string, hasOrigin: boolean): {
  stderr: string[];
  educational: EducationalExplanation;
} {
  const remote = hasOrigin ? 'origin' : '<remote>';
  return {
    stderr: [
      `fatal: The current branch ${branch} has no upstream branch.`,
      `To push the current branch and set the remote as upstream, use`,
      '',
      `    git push --set-upstream ${remote} ${branch}`,
    ],
    educational: {
      title: 'No Upstream Branch Configured',
      whatHappened: `Local branch '${branch}' does not know which remote branch it corresponds to.`,
      whyItHappened:
        'Newly created local branches are independent until you link them to a remote tracking branch.',
      suggestedCommand: `git push -u ${remote} ${branch}`,
      suggestedEffect: `Pushes '${branch}' to '${remote}' and remembers the link so future git push / git pull work with no arguments.`,
    },
  };
}

export function nothingToCommitError(hasUntracked: boolean, hasUnstaged: boolean): {
  stdout: string[];
  educational: EducationalExplanation;
} {
  return {
    stdout: [
      hasUntracked || hasUnstaged
        ? 'Changes not staged for commit / untracked files present (use "git add <file>..." to update what will be committed)'
        : 'nothing to commit, working tree clean',
    ],
    educational: {
      title: hasUntracked || hasUnstaged ? 'Changes Are Not Staged Yet' : 'Nothing to Commit',
      whatHappened:
        hasUntracked || hasUnstaged
          ? 'You have modified or untracked files in your working directory, but the staging area matches the last commit.'
          : 'Your working directory and staging area match HEAD identically.',
      whyItHappened:
        'Git uses a two-step commit model: first stage changes with git add, then snapshot the staging area with git commit.',
      suggestedCommand: hasUntracked || hasUnstaged ? 'git add .' : undefined,
      suggestedEffect: hasUntracked || hasUnstaged ? 'Stages all current working directory changes for the next commit.' : undefined,
    },
  };
}

export function mergeConflictExplanation(conflicts: string[]): EducationalExplanation {
  return {
    title: 'Merge Conflict Detected',
    whatHappened: `Git paused the merge because ${conflicts.length} file(s) were modified differently in both branches: ${conflicts.join(', ')}.`,
    whyItHappened:
      'Git automatically merges non-overlapping changes, but refuses to guess when two branches edit the exact same lines.',
    suggestedCommand: 'git status',
    suggestedEffect:
      'Open the conflicted file in the Conflict Editor (or edit conflict markers), choose the desired code, then run `git add <file>` and `git commit`.',
  };
}

export function branchNotMergedError(branch: string): EducationalExplanation {
  return {
    title: 'Branch Has Unmerged Commits',
    whatHappened: `Git refused to delete '${branch}' with -d because it contains commits not yet merged into your current branch.`,
    whyItHappened:
      'git branch -d is a safety guard to prevent accidentally losing work.',
    suggestedCommand: `git branch -D ${branch}`,
    suggestedEffect: `Force-deletes '${branch}' regardless of merge status (commits remain recoverable briefly in reflog).`,
    isDestructiveWarning: true,
  };
}

export function resetHardWarning(): EducationalExplanation {
  return {
    title: 'Destructive Operation: git reset --hard',
    whatHappened: 'HEAD, the current branch, the staging area, AND your working directory were reset.',
    whyItHappened:
      'Unlike --soft or --mixed, --hard discards uncommitted edits in tracked files. Commits left behind can still be found via git reflog.',
    isDestructiveWarning: true,
  };
}
