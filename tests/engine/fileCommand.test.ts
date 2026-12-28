import { expect, it } from 'vitest';
import { createUniverse, executeCommand, getActiveRepo } from '../../src/engine';
import { fileCommand } from '../../src/utils/fileCommand';

it.each(['notes for today.md', '-A', 'a"; touch extra; echo "b', "it's here", 'src/deep/hello.txt'])(
  'file controls target only %s from a subdirectory', path => {
    const world = createUniverse();
    world.cwd = '/src/deep';
    const repo = getActiveRepo(world);
    repo.workingTree[path] = 'intended';
    repo.workingTree['other.txt'] = 'unrelated';
    const added = executeCommand(world, fileCommand('add', path, world.cwd));
    expect(added.exitCode).toBe(0);
    expect(Object.keys(getActiveRepo(added.universe).index)).toEqual([path]);
    const removed = executeCommand(added.universe, fileCommand('rm --cached', path, world.cwd));
    expect(getActiveRepo(removed.universe).workingTree).toEqual(repo.workingTree);
    expect(getActiveRepo(removed.universe).index).toEqual({});
  }
);
