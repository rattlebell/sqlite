import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { findPackageNames, loadSourcePaths } from './source-paths.mjs';

const saveFiles = async (folder, paths) =>
{
  for (const path of paths)
  {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), '');
  }
};

describe('loadSourcePaths', () =>
{
  let repositoryFolder;

  beforeEach(async () =>
  {
    repositoryFolder = await mkdtemp(join(tmpdir(), 'sqlite-source-paths-'));
    execFileSync('git', ['init', '--quiet'], { cwd: repositoryFolder });
    await writeFile(join(repositoryFolder, '.gitignore'), '.rattlebell/\ncopy/\n');
  });

  afterEach(async () =>
  {
    await rm(repositoryFolder, { recursive: true, force: true });
  });

  it('gives the tracked files and the new ones, but none that is deleted or ignored', async () =>
  {
    await saveFiles(repositoryFolder, [
      'packages/hex/src/lib.rt',
      'packages/hex/src/gone.rt',
      'packages/left_behind/.rattlebell/build.json',
      'scripts/check.sh',
    ]);
    execFileSync('git', ['add', '.'], { cwd: repositoryFolder });
    await rm(join(repositoryFolder, 'packages/hex/src/gone.rt'));
    await saveFiles(repositoryFolder, ['tests/hex/src/lib.rt']);

    assert.deepEqual(loadSourcePaths(repositoryFolder).toSorted(), [
      'packages/hex/src/lib.rt',
      'tests/hex/src/lib.rt',
    ]);
  });

  it('fails in a copy that lies in an ignored folder of another repository', async () =>
  {
    const copyFolder = join(repositoryFolder, 'copy');
    await saveFiles(copyFolder, ['packages/hex/src/lib.rt', 'tests/hex/src/lib.rt']);

    assert.throws(() => loadSourcePaths(copyFolder), /git lists no file below packages\//u);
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
