import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { withTestFolder, writeTestFiles } from '../test-folder.mjs';
import { findPackageNames, loadSourcePaths } from './source-paths.mjs';

const buildEmptyFiles = (paths) =>
{
  return Object.fromEntries(paths.map((path) => [path, '']));
};

const withRepository = (paths, work) =>
{
  const files = { '.gitignore': '.rattlebell/\ncopy/\n', ...buildEmptyFiles(paths) };

  return withTestFolder(files, (repositoryFolder) =>
  {
    execFileSync('git', ['init', '--quiet'], { cwd: repositoryFolder });

    return work(repositoryFolder);
  });
};

describe('loadSourcePaths', () =>
{
  it('gives the tracked files and the new ones, but none that is deleted or ignored', async () =>
  {
    const paths = [
      'packages/hex/src/lib.rt',
      'packages/hex/src/gone.rt',
      'packages/left_behind/.rattlebell/build.json',
      'scripts/check.sh',
    ];

    await withRepository(paths, async (repositoryFolder) =>
    {
      execFileSync('git', ['add', '.'], { cwd: repositoryFolder });
      await rm(join(repositoryFolder, 'packages/hex/src/gone.rt'));
      await writeTestFiles(repositoryFolder, buildEmptyFiles(['tests/hex/src/lib.rt']));

      assert.deepEqual(loadSourcePaths(repositoryFolder).toSorted(), [
        'packages/hex/src/lib.rt',
        'tests/hex/src/lib.rt',
      ]);
    });
  });

  it('fails in a copy that lies in an ignored folder of another repository', async () =>
  {
    await withRepository(['copy/packages/hex/src/lib.rt', 'copy/tests/hex/src/lib.rt'], (repositoryFolder) =>
    {
      assert.throws(
        () => loadSourcePaths(join(repositoryFolder, 'copy')),
        /git lists no file below packages\//u,
      );
    });
  });
});

describe('findPackageNames', () =>
{
  it('gives each folder below packages once', () =>
  {
    const paths = [
      'packages/README.md',
      'packages/base64/src/lib.rt',
      'packages/hex/rattlebell.json',
      'packages/hex/src/lib.rt',
      'tests/hex/src/lib.rt',
    ];

    assert.deepEqual(findPackageNames(paths), ['base64', 'hex']);
  });
});
