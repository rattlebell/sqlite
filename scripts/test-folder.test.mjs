import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { withTestFolder } from './test-folder.mjs';

describe('withTestFolder', () =>
{
  it('gives a folder with the files, of which each may be run, and removes it', async () =>
  {
    const [folder, answer] = await withTestFolder({ 'a/b/program': '#!/bin/sh\necho "$1"\n' }, (testFolder) =>
    {
      return [testFolder, execFileSync(join(testFolder, 'a/b/program'), ['c'], { encoding: 'utf8' })];
    });

    assert.equal(answer, 'c\n');
    assert.equal(existsSync(folder), false);
  });

  it('removes the folder of work that fails', async () =>
  {
    const folders = [];
    const work = async (folder) =>
    {
      folders.push(folder);
      throw new Error('the work');
    };

    await assert.rejects(withTestFolder({}, work), /^Error: the work$/u);
    assert.deepEqual(folders.map((folder) => existsSync(folder)), [false]);
  });
});
