import { expect, it } from 'vitest';
import { getActiveRepo } from '../../src/engine';
import { openWorkspace, useRepoStore } from '../../src/store/useRepoStore';
import { parseProgress, validateUniverseImport } from '../../src/utils/persistence';

const state = useRepoStore.getState;

it('keeps undo and redo through status checks and navigation', () => {
  openWorkspace('sandbox');
  state().loadTemplate('python-cli');
  state().runCommand('touch scratch.md');
  state().runCommand('git status');
  state().undo();
  expect(getActiveRepo(state().universe).workingTree['scratch.md']).toBeUndefined();
  state().runCommand('git status');
  openWorkspace('learn');
  openWorkspace('sandbox');
  state().redo();
  expect(getActiveRepo(state().universe).workingTree['scratch.md']).toBe('');
  state().resetActiveScenario();
  expect(getActiveRepo(state().universe).name).toBe('py-cli');
});

it('only merges the team PR once the branch exists on origin', () => {
  openWorkspace('team');
  state().mergePullRequest('pr-1');
  expect(state().pullRequests[0].status).toBe('open');
  state().switchDeveloperRepo('alice');
  expect(state().runCommand('git push -u origin feature/header').exitCode).toBe(0);
  state().mergePullRequest('pr-1');
  const heads = state().universe.repos.origin.refs.heads;
  expect(heads.main).toEqual(heads['feature/header']);
  expect(state().pullRequests[0].status).toBe('merged');
});

it('rejects incomplete imports and protects existing files from rename collisions', () => {
  state().loadLesson('m1-init');
  const world = state().universe;
  expect(validateUniverseImport(world)).toBe(true);
  expect(validateUniverseImport({ ...world, repos: { local: { ...getActiveRepo(world), index: null } } })).toBe(false);
  expect(parseProgress({ xp: 20, completedLessons: [] })).toBeNull();
  state().renameWorkingFile('README.md', 'index.html');
  expect(state().universe).toBe(world);
});

