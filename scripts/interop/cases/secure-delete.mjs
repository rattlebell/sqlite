import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { expectAnswer, expectPages, loadFilePages } from '../bench.mjs';
import { applyLayout, buildLayouts, formatLayout } from '../layouts.mjs';
import { startSqliteOnCopy } from '../logs.mjs';
import { createSqliteStore, createTreesStore } from '../stores.mjs';
import { computeLeastLocalLength, PAGE_NUMBER_LENGTH } from '../tree-pages.mjs';
import { createExtraTable, keyedTable } from '../trees.mjs';
import { encodeText } from '../values.mjs';

// sqlite3 fills a database, and the same deletions go into it through the trees and into a copy of it through sqlite3,
// both with one setting of secure_delete. Both files then hold the same bytes, also where no cell stands and on the
// free pages. With the setting on, nothing of what was deleted is left there.

// What PRAGMA secure_delete answers for each setting.
const settings = [
  { name: 'off', answer: '0' },
  { name: 'on', answer: '1' },
  { name: 'fast', answer: '2' },
];

// The bytes of the header that say who committed and how often: the change counter, the schema cookie, which the trees
// count in their own way, and the version of SQLite with the commit it wrote at.
const countedRanges = [[24, 28], [40, 44], [92, 100]];

const DELETED_TEXT = 'gone';
const KEPT_TEXT = 'kept';

// The last leaf of each tree is more than a third full too, so that it stays without what is deleted: where pages join,
// sqlite3 leaves an old cell pointer behind those of the page above, and the trees leave none.
const ROW_COUNT = 120;

const extraTable = createExtraTable(0);

const isDeleted = (number) => number % 5 === 1;

const CHAIN_LENGTH = 4;

// Some entries have a chain of pages, among those that go and among those that stay. Of these too, little stands in
// the cell, so that a page is not nearly empty without one of them. No layout here reserves bytes, so a page is usable
// as a whole.
const createText = (number, pageSize) =>
{
  const word = isDeleted(number) ? DELETED_TEXT : KEPT_TEXT;
  const length = number % 9 === 0
    ? computeLeastLocalLength(pageSize) + CHAIN_LENGTH * (pageSize - PAGE_NUMBER_LENGTH)
    : 48 + (number % 3);

  return word.repeat(Math.ceil(length / word.length)).slice(0, length);
};

const numbers = Array.from({ length: ROW_COUNT }, (_, i) => i);

const createFillingSql = ({ pageSize }) =>
{
  const insertions = numbers.flatMap((number) =>
  {
    const text = createText(number, pageSize);

    return [
      `INSERT INTO ${extraTable.name}(rowid, a) VALUES (${number}, '${text}');`,
      `INSERT INTO ${keyedTable.name} VALUES (${number}, '${text}');`,
    ];
  });

  return [`${extraTable.sql};`, `${keyedTable.sql};`, 'BEGIN;', ...insertions, 'COMMIT;'].join(' ');
};

// So few entries of a page go that it keeps the others where they are.
const deletedNumbers = numbers.filter(isDeleted);

const takenRows = deletedNumbers.map((rowid) => ({
  type: 'takeRow',
  table: extraTable,
  rowid: rowid,
  previousValues: null,
}));

const takenKeys = deletedNumbers.map((number) => ({ type: 'takeKeyed', key: `i:${number}` }));

// Every batch of a topic together takes what holds the deleted text. Where a tree loses all its entries its root is
// written anew, and the trees fill that with zeros under each setting, while sqlite3 leaves the old bytes there where
// the setting is off.
const topics = [
  { name: 'rows and keys', emptiesRoot: false, batches: [takenRows, takenKeys] },
  {
    name: 'a table that is cleared',
    emptiesRoot: true,
    batches: [[{ type: 'clearTable', table: extraTable }], takenKeys],
  },
  {
    name: 'a table that is dropped',
    emptiesRoot: true,
    // Its root is the last one, so with auto-vacuum no other moves into its place.
    batches: [[{ type: 'dropTree', tree: keyedTable }], takenRows],
  },
];

const withoutCounts = (firstPage) =>
{
  const bytes = Buffer.from(firstPage, 'hex');
  countedRanges.forEach(([start, end]) => bytes.fill(0, start, end));

  return bytes.toString('hex');
};

const loadComparedPages = async (databasePath, pageSize) =>
{
  const [firstPage, ...others] = await loadFilePages({ databasePath: databasePath }, pageSize);

  return [withoutCounts(firstPage), ...others];
};

const checkDeletions = async (bench, layout, setting, { batches, emptiesRoot }) =>
{
  const writer = bench.startSqlite();
  await applyLayout(writer, layout);
  // Pages that split as they fill would leave copies of the text behind their cells.
  await expectAnswer(writer, 'PRAGMA secure_delete = on;', '1');
  await expectAnswer(writer, createFillingSql(layout), '');
  const { copy, sqlite: reference } = await startSqliteOnCopy(bench);
  await expectAnswer(reference, `PRAGMA secure_delete = ${setting.name};`, setting.answer);
  const trees = await bench.startTrees('trees', layout);
  await expectAnswer(trees, `secure_delete ${setting.name}`, 'ok');
  const stores = [createSqliteStore(reference), createTreesStore(trees, layout.encoding)];

  for (const [i, batch] of batches.entries())
  {
    for (const store of stores)
    {
      await store.applyBatch(batch, i);
    }

    const expected = await loadComparedPages(copy.databasePath, layout.pageSize);
    const pages = await loadComparedPages(bench.databasePath, layout.pageSize);
    const source = `the file after batch ${i + 1}`;

    if (setting.name === 'off' && emptiesRoot)
    {
      assert.equal(pages.length, expected.length, `the number of pages in ${source}`);
    }
    else
    {
      expectPages(pages, expected, source);
    }
  }

  const file = await readFile(bench.databasePath);
  const isLeft = file.includes(encodeText(DELETED_TEXT, layout.encoding).slice(2), 0, 'hex');
  assert.equal(isLeft, setting.name !== 'on', `whether deleted text is left with secure_delete ${setting.name}`);
  await expectAnswer(writer, 'PRAGMA integrity_check;', 'ok');
};

// A full auto-vacuum moves pages at the commit, which sqlite3 may do in another way.
const layouts = buildLayouts({ pageSizes: [512, 4096] }).filter(({ autoVacuum }) => autoVacuum !== 'full');

export const secureDeleteCases = layouts.flatMap((layout) =>
  settings.flatMap((setting) =>
    topics.map((topic) => ({
      name: `secure_delete ${setting.name}: ${topic.name}, ${formatLayout(layout)}`,
      run: (bench) => checkDeletions(bench, layout, setting, topic),
    })),
  ),
);
