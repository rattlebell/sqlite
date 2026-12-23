import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

import { buildBatch, createModel } from '../batches.mjs';
import { expectAnswer, expectText, openSqlite, openTrees } from '../bench.mjs';
import { damageDatabase, isDifferenceStated } from '../damage.mjs';
import { applyLayout } from '../layouts.mjs';
import { createRandom } from '../random.mjs';
import { createSqliteStore } from '../stores.mjs';
import { decodeText } from '../values.mjs';

const DAMAGE_COUNT = 1000;

// leftOutCount is how many of the files of a layout differ in a way the README of sqlite_btree states. The seed fixes
// it, so another number is a change of what the check finds.
const layouts = [
  { pageSize: 512, reserved: 0, encoding: 'UTF-8', autoVacuum: 'none', leftOutCount: 3 },
  { pageSize: 512, reserved: 0, encoding: 'UTF-16le', autoVacuum: 'incremental', leftOutCount: 4 },
  { pageSize: 1024, reserved: 32, encoding: 'UTF-8', autoVacuum: 'full', leftOutCount: 9 },
  { pageSize: 4096, reserved: 0, encoding: 'UTF-8', autoVacuum: 'incremental', leftOutCount: 4 },
  { pageSize: 65536, reserved: 0, encoding: 'UTF-8', autoVacuum: 'none', leftOutCount: 3 },
];

const writeDatabase = async (bench, sqlite, layout, random) =>
{
  await applyLayout(sqlite, layout);
  const store = createSqliteStore(sqlite);
  const model = createModel();

  for (const round of [0, 1, 2])
  {
    await store.applyBatch(buildBatch(random, model, layout, round));
  }

  const schemaPages = await sqlite.ask("SELECT pageno FROM dbstat WHERE name = 'sqlite_schema';");

  return {
    file: await readFile(bench.databasePath),
    pageSize: layout.pageSize,
    schemaPages: schemaPages.split('\n').map(Number),
  };
};

// The roots in the order in which sqlite3 checks them, or null where it cannot read the schema.
const findCheckedRoots = async (sqlite) =>
{
  const program = await sqlite.ask('EXPLAIN PRAGMA integrity_check;');

  return /\|IntegrityCk\|.*\[([\d,]+)\]/u.exec(program)?.[1] ?? null;
};

// What sqlite3 says of the storage. It checks that first and puts all of it into the first row; a sound storage leaves
// that row to the check of the records, which may also end in an error.
const findSqliteLines = async (sqlite, encoding, limit) =>
{
  const row = await sqlite.ask(`SELECT hex(integrity_check) FROM pragma_integrity_check(${limit}) LIMIT 1;`);
  const [title, ...lines] = decodeText(`t:${row}`, encoding).split('\n');

  return title === '*** in database main ***' ? lines : [];
};

const askTreesForCheck = async (trees, roots, limit) =>
{
  const answer = await trees.ask('begin read');

  return answer === 'ok' ? await trees.ask(`check ${limit} ${roots}`) : answer;
};

// A file that sqlite3 does not read gives an error or a fault here too. Neither check minds a page of an index in the
// tree of the schema, which then cannot be read.
const expectRefusal = async (trees, answer) =>
{
  if (answer === 'ok')
  {
    assert.match(await trees.ask('rows table 1'), /^error /u, 'the schema of a file that sqlite3 does not read');
  }
};

const checkDamages = async (bench, layout, seed) =>
{
  bench.steps.push(`seed ${seed}`);
  const random = createRandom(seed);
  const sqlite = bench.startSqlite();
  const database = await writeDatabase(bench, sqlite, layout, random);
  await expectAnswer(sqlite, '.explain off', '');
  const soundRoots = await findCheckedRoots(sqlite);
  const trees = await bench.startTrees('trees', layout);
  let leftOutCount = 0;

  for (let i = 1; i <= DAMAGE_COUNT; i += 1)
  {
    const { step, file } = damageDatabase(random, database);
    const limit = random.pickFrom([100, 100, 100, 1, 3]);
    // The steps before belong to another file.
    bench.steps.splice(0, bench.steps.length, `seed ${seed}, damage ${i}: ${step}`);
    await writeFile(bench.databasePath, file);
    await openSqlite(sqlite);
    await openTrees(trees, layout);
    const roots = await findCheckedRoots(sqlite);
    const sqliteLines = roots === null ? [] : await findSqliteLines(sqlite, layout.encoding, limit);
    const answer = await askTreesForCheck(trees, roots ?? soundRoots, limit);

    if (roots === null)
    {
      await expectRefusal(trees, answer);
    }
    else if (answer.startsWith('ok ') && isDifferenceStated(file, sqliteLines, answer.slice('ok '.length).split('|')))
    {
      leftOutCount += 1;
    }
    else
    {
      const expected = ['ok', ...(sqliteLines.length === 0 ? [] : [sqliteLines.join('|')])].join(' ');
      expectText(answer, expected, 'the lines of the check against those of sqlite3');
    }
  }

  assert.equal(leftOutCount, layout.leftOutCount, 'the number of files left out');
};

export const damageCases = layouts.map((layout, seed) => ({
  name:
    `damage: ${DAMAGE_COUNT} files of ${layout.pageSize} byte pages, auto-vacuum ${layout.autoVacuum}, ` +
    `${layout.leftOutCount} of them left out`,
  run: (bench) => checkDamages(bench, layout, seed),
}));
