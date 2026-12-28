// One explanation for each suggested command, in lesson order.
export const commandNotes: Record<string, string[]> = {
  'm1-init': ['Set up Git in this folder. Your files stay exactly as they are.'],
  'm1-status': [
    'Look for app.js under untracked files. Git can see it, but hasn’t saved it yet.',
    'Select app.js for the next snapshot. This is called staging. Stop here, before you commit.',
  ],
  'm1-first-commit': [
    'Choose index.html for your snapshot.',
    'Save the staged file. The words in quotes describe what changed.',
  ],
  'm2-modify-diff': [
    'Compare the saved and edited lines. A minus means removed and a plus means added.',
    'Select the new version of config.json.',
    'Record the change in the project’s history.',
  ],
  'm2-gitignore': [
    'Create a rule that ignores files ending in .log.',
    'Check that debug.log no longer appears in the list.',
    'Select the rules file so others will get the same rules.',
    'Save the rule in a commit.',
  ],
  'm2-restore-staged': [
    'Remove notes.txt from the next snapshot. Your edits stay in the file.',
    'Commit the remaining staged file, feature.js.',
  ],
  'm3-branch-switch': [
    'Start a separate line of work called feature/auth and switch to it.',
    'Create an empty file called auth.js.',
    'Select the changes in this folder. The dot means the current folder.',
    'Save the file on your new branch. The main branch stays where it was.',
  ],
  'm3-detached-head': ['Give your current snapshot a branch name so you can return to it.'],
  'm4-fast-forward': [
    'Move to the branch that should receive the changes.',
    'Bring the navbar work into main. Look for the two branch names on the same commit.',
  ],
  'm4-three-way-conflict': [
    'Combine the two price changes. Git will pause because both branches edited the same line.',
    'Mark the edited price as resolved.',
    'Save the combined result. The new commit links back to both branches.',
  ],
  'm5-remote-push': ['Send your branch to the shared repository. The -u option remembers where to push next time.'],
  'm5-fetch-vs-pull': [
    'Download the latest shared history without changing your files.',
    'Compare the latest commits on all branches.',
    'Bring the downloaded changes into your local main branch.',
  ],
  'm6-reset-modes': [
    'Find the latest commit, “WIP typo”.',
    'Move the branch back one commit. The edits stay selected for a new commit.',
    'Check that the edits appear under changes to be committed.',
  ],
  'm6-reflog-recovery': [
    'Find “Important feature” in the list of recent branch positions.',
    'Restore the previous position in this exercise. A hard reset discards unsaved changes to tracked files.',
  ],
  'm6-revert': [
    'Inspect recent commits to verify the broken commit at HEAD.',
    'Create a new inverse commit that undoes HEAD safely without rewriting history.',
  ],
  'm7-rebase': ['Replay your search commits on top of the latest main commit. Look for the new commit IDs.'],
  'm7-cherry-pick': [
    'Find “Fix null pointer” and read the short ID beside it.',
    'Copy only that fix onto main. The command uses the ID from the previous step.',
  ],
  'm8-tags-release': ['Give this commit a permanent release name and an explanatory message.'],
  'm8-squash-merge': [
    'Stage all changes from feature/ui as a single squashed diff.',
    'Commit the squashed changes on main with one clean message.',
  ],
  'm9-stash': [
    'Put your unfinished edits aside without making a commit.',
    'Switch to the branch where you want to use the edits.',
    'Restore the saved edits and remove them from the stash.',
  ],
  'm9-bisect': [
    'Start binary search between HEAD (bad) and v1.0 (good).',
    'Inspect status.txt at the midpoint (Refactor math has BUG=true) and mark it bad.',
    'Tag the culprit commit HEAD as culprit.',
    'Exit bisect mode cleanly back to main.',
  ],
  'm9-worktree': [
    'List your active working trees attached to this repository.',
    'Create a second virtual working tree checked out to hotfix.',
  ],
  'm10-internals': [
    'Inspect the current commit. HEAD identifies the snapshot you are working from.',
    'Create a small text file to experiment with.',
    'Store the file contents as a Git object. The output is its unique ID.',
  ],
  'm10-merge-base-fsck': [
    'Find the lowest common ancestor commit shared by main and feature.',
    'Write a branch pointer directly using low-level Git plumbing.',
    'Verify object connectivity and list any dangling objects.',
  ],
};
