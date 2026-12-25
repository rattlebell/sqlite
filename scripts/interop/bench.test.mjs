import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';

import {
  askForValue, expectHalfWritten, expectText, loadFile, loadFilePages, loadFileSize, openBench,
  shortenAroundDifference,
} from './bench.mjs';

describe('askForValue', () =>
{
  const createProgram = (answer) => ({ name: 'values', ask: async () => answer });

  it('gives the value behind ok, which may be empty', async () =>
  {
    assert.equal(await askForValue(createProgram('ok i:1,null'), 'sort'), 'i:1,null');
    assert.equal(await askForValue(createProgram('ok'), 'sort'), '');
  });

  it('refuses each other answer and shows the start of a long command', async () =>
  {
    const command = `cast ${'i:1,'.repeat(1000)}`;

    for (const answer of ['error', 'okay', ''])
    {
      await assert.rejects(askForValue(createProgram(answer), command), (error) =>
      {
        return error.message.startsWith('the answer of values to "cast i:1,') && error.message.length < 300;
      });
    }
  });
});

describe('openBench', () =>
{
  it('gives each case a folder of its own and deletes it with what stands in it', async () =>
  {
    const benches = [await openBench({}), await openBench({})];
    const folders = benches.map((bench) => dirname(bench.databasePath));
    await writeFile(benches[0].databasePath, '');
    await Promise.all(benches.map((bench) => bench.close()));

    assert.notEqual(folders[0], folders[1]);
    assert.deepEqual(folders.map((folder) => existsSync(folder)), [false, false]);
  });

  it('drops the steps before a restart and keeps the first ones it names', async (context) =>
  {
    const bench = await openBench({});
    context.after(() => bench.close());
    const { steps } = bench;
    bench.restartSteps('seed 0', 'statement 1');
    bench.restartSteps('seed 0', 'statement 2');

    assert.deepEqual(steps, ['seed 0', 'statement 2']);
    bench.restartSteps();
    assert.deepEqual(steps, []);
  });
});

describe('startSqlite', () =>
{
  it('gives the zone to a program whose path holds an equals sign', async (context) =>
  {
    const folder = await mkdtemp(join(tmpdir(), 'sqlite=3-'));
    context.after(() => rm(folder, { recursive: true }));
    const standInPath = join(folder, 'sqlite3');
    // Each command comes with a second line, which asks for the end of the answer.
    const answerLine = 'while read -r command && read -r _; do echo "$TZ"; echo "-- end of the answer"; done';
    await writeFile(standInPath, `#!/bin/sh\n${answerLine}\n`, { mode: 0o755 });
    const bench = await openBench({ sqlite3: standInPath });
    context.after(() => bench.close());

    assert.equal(await bench.startSqlite({ timeZone: 'CET-1' }).ask('SELECT 1;'), 'CET-1');
    assert.equal(await bench.startSqlite().ask('SELECT 1;'), 'UTC0');
  });
});

describe('copyDatabase', () =>
{
  it('copies the journal and the log where there is one, and no index of the log', async (context) =>
  {
    const bench = await openBench({});
    context.after(() => bench.close());
    await writeFile(bench.databasePath, 'pages');
    const copyOfOneFile = await bench.copyDatabase('first.db');
    await writeFile(bench.journalPath, 'old pages');
    await writeFile(bench.walPath, 'frames');
    await writeFile(bench.shmPath, 'index');
    const copyOfAll = await bench.copyDatabase('second.db');

    assert.equal(await readFile(copyOfOneFile.databasePath, 'utf8'), 'pages');
    assert.equal(existsSync(copyOfOneFile.journalPath), false);
    assert.equal(existsSync(copyOfOneFile.walPath), false);
    assert.equal(await readFile(copyOfAll.journalPath, 'utf8'), 'old pages');
    assert.equal(await readFile(copyOfAll.walPath, 'utf8'), 'frames');
    assert.equal(existsSync(copyOfAll.shmPath), false);
  });
});

describe('loadFileSize', () =>
{
  it('gives the bytes of a file, and 0 where there is none', async (context) =>
  {
    const bench = await openBench({});
    context.after(() => bench.close());
    await writeFile(bench.walPath, 'frames');

    assert.equal(await loadFileSize(bench.walPath), 6);
    assert.equal(await loadFileSize(bench.journalPath), 0);
  });
});

describe('expectHalfWritten', () =>
{
  it('takes a file that changed beside a journal alone', async (context) =>
  {
    const bench = await openBench({});
    context.after(() => bench.close());
    await writeFile(bench.databasePath, 'pages');
    const fileBefore = await loadFile(bench.databasePath);
    await writeFile(bench.journalPath, 'old pages');
    await assert.rejects(expectHalfWritten(bench, fileBefore), /the pages of the file after the kill/u);

    await writeFile(bench.databasePath, 'other');
    await expectHalfWritten(bench, fileBefore);

    await writeFile(bench.journalPath, '');
    await assert.rejects(expectHalfWritten(bench, fileBefore), /the bytes of the journal after the kill/u);
  });
});

describe('loadFilePages', () =>
{
  it('gives each page in hex and refuses a file that ends inside a page', async (context) =>
  {
    const bench = await openBench({});
    context.after(() => bench.close());
    await writeFile(bench.databasePath, Buffer.from([1, 2, 3, 255]));

    assert.deepEqual(await loadFilePages(bench, 2), ['0102', '03ff']);
    await assert.rejects(loadFilePages(bench, 3));
  });
});

describe('expectText', () =>
{
  it('refuses two long texts that differ in one place or in their length alone', () =>
  {
    const text = '0'.repeat(1000);
    expectText(text, text, 'the page');

    for (const other of [`${'0'.repeat(999)}1`, '0'.repeat(1001), '0'.repeat(100)])
    {
      assert.throws(() => expectText(text, other, 'the page'), { message: /^the page/u });
      assert.throws(() => expectText(other, text, 'the page'), { message: /^the page/u });
    }
  });

  it('shows the difference behind a character of two code units', () =>
  {
    const start = `${String.fromCodePoint(0x1f600)}${'0'.repeat(300)}`;

    assert.throws(() => expectText(`${start}1`, `${start}2`, 'the row'), {
      actual: `${'0'.repeat(40)}1 (from character 262 of 303)`,
      expected: `${'0'.repeat(40)}2 (from character 262 of 303)`,
    });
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
