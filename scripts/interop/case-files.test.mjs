import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

import { loadCases, takeShare } from './case-files.mjs';

// Calls check with the URL of a folder that holds files, the text of each by its path.
const withCasesFolder = async (files, check) =>
{
  const folder = await mkdtemp(join(tmpdir(), 'interop-cases-'));

  try
  {
    await mkdir(join(folder, 'json'));

    for (const [path, text] of Object.entries(files))
    {
      await writeFile(join(folder, path), text);
    }

    await check(pathToFileURL(`${folder}/`));
  }
  finally
  {
    await rm(folder, { recursive: true });
  }
};

describe('loadCases', () =>
{
  it('finds the cases in every folder in the order of the paths, and leaves out the tests', async () =>
  {
    const files = {
      'rows.mjs': "export const rowCases = ['rows'];",
      'json/tables.mjs': "export const jsonTableCases = ['tables']; export const pickWord = 1;",
      'json/tables.test.mjs': "throw new Error('a test');",
      'damage.mjs': "export const damageCases = ['damage 1', 'damage 2'];",
    };

    await withCasesFolder(files, async (casesFolder) =>
    {
      assert.deepEqual(await loadCases(casesFolder), ['damage 1', 'damage 2', 'tables', 'rows']);
    });
  });

  it('names a file without cases', async () =>
  {
    await withCasesFolder({ 'json/words.mjs': 'export const pickWord = 1;' }, async (casesFolder) =>
    {
      await assert.rejects(loadCases(casesFolder), /^Error: json\/words\.mjs has no export/u);
    });
  });
});

describe('takeShare', () =>
{
  it('gives each case to one process, and neighbours to different ones', () =>
  {
    const cases = ['a', 'b', 'c', 'd', 'e'];

    assert.deepEqual(takeShare(cases, '1/1'), cases);
    assert.deepEqual(['1/3', '2/3', '3/3'].map((share) => takeShare(cases, share)), [['a', 'd'], ['b', 'e'], ['c']]);
  });
});
