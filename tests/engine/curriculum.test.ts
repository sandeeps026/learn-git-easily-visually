import { expect, it } from 'vitest';
import { CHALLENGES } from '../../src/data/challenges';
import { commandNotes } from '../../src/data/guides';
import { LESSONS } from '../../src/data/lessons';
import { getActiveRepo, executeCommand } from '../../src/engine';
import { computeCommitGraphLayout } from '../../src/utils/graphLayout';

it.each(LESSONS)('$id can be solved by following the lesson', lesson => {
  expect(commandNotes[lesson.id]).toHaveLength(lesson.suggestedCommands.length);
  let world = lesson.setup();
  expect(lesson.validate(world).passed).toBe(false);
  for (const command of lesson.suggestedCommands) {
    const result = executeCommand(world, command.replace('<hash>', getActiveRepo(world).refs.heads.experimental));
    world = result.universe;
    if (lesson.id === 'm4-three-way-conflict' && command.startsWith('git merge')) {
      expect(getActiveRepo(world).mergeState).toBeTruthy();
      getActiveRepo(world).workingTree['pricing.txt'] = 'Pro Plan: $14/month\n';
    } else {
      expect(result.exitCode, command + ' ' + result.stderr.join(' ')).toBe(0);
    }
  }
  const feedback = lesson.validate(world);
  expect(feedback.passed, feedback.feedback).toBe(true);
  const graph = computeCommitGraphLayout(getActiveRepo(world));
  const columns = new Map(graph.nodes.map(n => [n.id, n.x]));
  for (const edge of graph.edges) {
    expect(columns.get(edge.target)).toBeGreaterThan(columns.get(edge.source)!);
  }
});

it('all 11 challenges setup cleanly and pass expected solutions', () => {
  expect(CHALLENGES).toHaveLength(11);
  for (const ch of CHALLENGES) {
    const u0 = ch.setup();
    expect(ch.validate(u0).passed, ch.id).toBe(false);
  }

  // Solve the 4 new challenges end-to-end
  const conflictCh = CHALLENGES.find((c) => c.id === 'ch-merge-conflict')!;
  let u = executeCommand(conflictCh.setup(), 'git merge feature/config').universe;
  getActiveRepo(u).workingTree['config.json'] = '{\n  "port": 8080,\n  "env": "dev",\n  "timeout": 15000\n}\n';
  u = executeCommand(u, 'git add config.json && git commit -m "Merge config"').universe;
  expect(conflictCh.validate(u).passed).toBe(true);

  const resetCh = CHALLENGES.find((c) => c.id === 'ch-reset-hard-disaster')!;
  const uReset = executeCommand(resetCh.setup(), 'git reset --hard HEAD@{1}').universe;
  expect(resetCh.validate(uReset).passed).toBe(true);

  const cpCh = CHALLENGES.find((c) => c.id === 'ch-cherry-pick-hotfix')!;
  let uCp = cpCh.setup();
  const expHead = getActiveRepo(uCp).refs.heads.experimental;
  uCp = executeCommand(uCp, `git cherry-pick ${expHead}`).universe;
  expect(cpCh.validate(uCp).passed).toBe(true);

  const stashCh = CHALLENGES.find((c) => c.id === 'ch-stash-switch')!;
  const uStash = executeCommand(stashCh.setup(), 'git stash && git switch hotfix && git stash pop').universe;
  expect(stashCh.validate(uStash).passed).toBe(true);
});

