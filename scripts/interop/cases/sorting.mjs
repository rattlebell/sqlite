import assert from 'node:assert/strict';

import { askForValue, expectAnswer, expectText } from '../bench.mjs';
import { applyLayout, encodings } from '../layouts.mjs';
import { createRandom } from '../random.mjs';
import { pickValue, toOrderSql, toSqlLiteral, toWordsSql } from '../values.mjs';

const ROW_COUNT = 3000;

const keyColumns = ['first', 'second', 'third'];

// Each collation in each direction, alone and before others.
const orders = [
  ...['binary:asc', 'binary:desc', 'nocase:asc', 'nocase:desc', 'rtrim:asc', 'rtrim:desc'],
  ...['nocase:desc,binary:asc', 'rtrim:asc,nocase:desc', 'binary:desc,rtrim:asc,nocase:asc'],
];

// The sorter counts at least 48 bytes for each record beside the record itself, so 3000 records are more than 144,000
// bytes, and those of these rows less than a million.
const memoryLimits = [
  { name: 'in memory', memoryLimit: 100_000_000 },
  { name: 'in a few runs', memoryLimit: 100_000 },
  { name: 'in more than 16 runs', memoryLimit: 8000 },
];

// Fills a table with rows whose keys often are equal. Each row is the words of its keys and its rowid, which shows
// whether equal keys keep the order they came in.
const openRows = async (bench, encoding, seed) =>
{
  bench.steps.push(`seed ${seed}`);
  const random = createRandom(seed);
  // sqlite3 keeps at least 250 pages in memory before it spills a sort, so the pages are small.
  const layout = { pageSize: 512, reserved: 0, encoding: encoding, autoVacuum: 'none' };
  const rows = Array.from({ length: ROW_COUNT }, (_, i) => [
    ...keyColumns.map(() => pickValue(random, layout)),
    `i:${i + 1}`,
  ]);
  const sqlite = bench.startSqlite();
  await applyLayout(sqlite, layout);
  const literals = rows.map((row) => `(${row.map(toSqlLiteral).join(', ')})`);
  const statements = [
    `CREATE TABLE rows(${keyColumns.join(', ')}, id INTEGER PRIMARY KEY);`,
    `INSERT INTO rows VALUES ${literals.join(', ')};`,
  ];
  await expectAnswer(sqlite, statements.join(' '), '');

  return { sqlite: sqlite, encoding: encoding, records: rows.map((row) => row.join(',')) };
};

const expectSameOrder = async (rows, values, order, memoryLimit) =>
{
  const words = toWordsSql([...keyColumns, 'id']);
  const orderSql = `${toOrderSql(order, keyColumns)}, id`;
  const expected = (await rows.sqlite.ask(`SELECT ${words} FROM rows ORDER BY ${orderSql};`)).split('\n');
  await expectAnswer(values, `open_sorter ${rows.encoding} ${order} ${memoryLimit}`, 'ok');
  await expectAnswer(values, `insert ${rows.records.join(';')}`, 'ok');
  const actual = (await askForValue(values, 'sort')).split(';');
  const place = expected.findIndex((record, i) => record !== actual[i]);

  if (place !== -1)
  {
    const before = place === 0 ? 'the start' : expected[place - 1];
    expectText(actual[place] ?? 'none', expected[place], `the record behind ${before} by ${orderSql}`);
  }

  assert.equal(actual.length, expected.length, `the number of records by ${orderSql}`);
};

const createSortingCase = (encoding, limit, seed) =>
{
  return {
    name: `sorting: ${limit.name}, ${encoding}`,
    run: async (bench) =>
    {
      const rows = await openRows(bench, encoding, seed);
      const values = bench.startTestProgram('values');

      for (const order of orders)
      {
        await expectSameOrder(rows, values, order, limit.memoryLimit);
      }
    },
  };
};

const spillingCase = {
  name: 'sorting: both programs spill',
  run: async (bench) =>
  {
    const rows = await openRows(bench, 'UTF-8', 100);
    const values = bench.startTestProgram('values');
    await expectAnswer(rows.sqlite, 'PRAGMA cache_size = 10;', '');

    for (const order of orders)
    {
      await expectSameOrder(rows, values, order, 8000);
    }

    const statistics = await rows.sqlite.ask('.stats on\nSELECT 1;');
    assert.match(statistics, /^Temporary data spilled to disk: +[1-9]/mu, 'the statistics of sqlite3');
  },
};

export const sortingCases = [
  ...encodings.flatMap((encoding, i) =>
    memoryLimits.map((limit, j) => createSortingCase(encoding, limit, 10 * i + j)),
  ),
  spillingCase,
];
