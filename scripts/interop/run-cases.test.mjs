import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { describe, it } from 'node:test';

import { loadFilePages } from './bench.mjs';
import { runCases, shortenAroundDifference } from './run-cases.mjs';

const runQuietly = async (cases) =>
{
  const printed = [];
  const failureCount = await runCases(cases, {}, (text) => printed.push(text));

  return { failureCount: failureCount, printed: printed };
};

describe('runCases', () =>
{
  it('prints a failure with what was expected, what came, and the steps, and goes on', async () =>
  {
    const outcome = await runQuietly([
      {
        name: 'first',
        run: async (bench) =>
        {
          bench.steps.push('pager> read 1');
          assert.equal('ok 00', 'ok\n01', 'the first page');
        },
      },
      { name: 'second', run: async () =>
      {} },
    ]);

    assert.equal(outcome.failureCount, 1);
    assert.deepEqual(outcome.printed, [
      [
        'FAILED first',
        '  the first page',
        '  expected: ok\\n01',
        '  came:     ok 00',
        '  the steps that lead there:',
        '    pager> read 1',
      ].join('\n'),
      'ok second',
    ]);
  });

  it('prints the message alone of a fault that compares nothing', async () =>
  {
    const outcome = await runQuietly([
      {
        name: 'silent',
        run: async () =>
        {
          throw new Error('pager gave no answer in 10 seconds');
        },
      },
    ]);

    assert.deepEqual(outcome.printed, [
      'FAILED silent\n  pager gave no answer in 10 seconds\n  the steps that lead there:',
    ]);
  });

  it('gives each case a folder of its own and deletes it, also after a failure', async () =>
  {
    const folders = [];
    const run = async (bench) =>
    {
      folders.push(dirname(bench.databasePath));
      await writeFile(bench.databasePath, '');
      throw new Error('a fault');
    };
    await runQuietly([
      { name: 'first', run: run },
      { name: 'second', run: run },
    ]);

    assert.notEqual(folders[0], folders[1]);
    assert.deepEqual(folders.map((folder) => existsSync(folder)), [false, false]);
  });
});

describe('loadFilePages', () =>
{
  it('gives each page in hex and refuses a file that ends inside a page', async () =>
  {
    const outcome = await runQuietly([
      {
        name: 'whole pages',
        run: async (bench) =>
        {
          await writeFile(bench.databasePath, Buffer.from([1, 2, 3, 255]));
          assert.deepEqual(await loadFilePages(bench, 2), ['0102', '03ff']);
          await assert.rejects(loadFilePages(bench, 3));
        },
      },
    ]);

    assert.deepEqual(outcome.printed, ['ok whole pages']);
  });
});

describe('shortenAroundDifference', () =>
{
  it('keeps a short text whole', () =>
  {
    assert.equal(shortenAroundDifference('ok 00', 'ok 01'), 'ok 00');
  });

  it('shows the first difference of a long text', () =>
  {
    const text = `${'0'.repeat(500)}1${'0'.repeat(500)}`;
    const shown = shortenAroundDifference(text, '0'.repeat(1001));

    assert.equal(shown, `${'0'.repeat(40)}1${'0'.repeat(119)} (from character 460 of 1001)`);
  });

  it('shows the start of a long text without a difference', () =>
  {
    const text = '0'.repeat(200);

    assert.equal(shortenAroundDifference(text, text), `${'0'.repeat(160)} (from character 0 of 200)`);
  });
});
