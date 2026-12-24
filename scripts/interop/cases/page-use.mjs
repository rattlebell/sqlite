import { buildBatch, createModel } from '../batches.mjs';
import { expectText } from '../bench.mjs';
import { applyLayout, autoVacuumModes } from '../layouts.mjs';
import { createSqliteStore, createTreesStore } from '../stores.mjs';
import { createSeedCases } from '../topics.mjs';
import { createExtraTable, createIndex, keyedTable } from '../trees.mjs';
import { encodeText } from '../values.mjs';

// The same batches go into two databases, through the trees into the one of the bench and through sqlite3 into a
// reference beside it. After each batch both have as many pages, as many free ones, and the same roots.

const REFERENCE_NAME = 'reference.db';
const PAGE_USE_SQL =
  'PRAGMA page_count; PRAGMA freelist_count; PRAGMA integrity_check; ' +
  'SELECT name, rootpage FROM sqlite_schema ORDER BY rowid;';

const checkBatches = async (bench, layout, batches) =>
{
  const reference = bench.startSqlite({ databaseName: REFERENCE_NAME });
  await applyLayout(reference, layout);
  const trees = await bench.startTrees('trees', layout);
  const observer = bench.startSqlite();
  const stores = [createSqliteStore(reference), createTreesStore(trees, layout.encoding)];

  for (const [i, batch] of batches.entries())
  {
    for (const store of stores)
    {
      await store.applyBatch(batch, 1000 * (i + 1));
    }

    const expected = await reference.ask(PAGE_USE_SQL);
    expectText(await observer.ask(PAGE_USE_SQL), expected, `the pages after batch ${i + 1}`);
  }
};

const extraTable = createExtraTable(0);

const createText = (length) => encodeText('x'.repeat(length), 'UTF-8');

const putRow = (rowid, text) =>
{
  return { type: 'putRow', table: extraTable, rowid: rowid, values: [text], previousValues: null };
};

const putKeyed = (length) => ({ type: 'putKeyed', key: 'i:1', value: createText(length) });

// Entries that get longer, shorter, and other ones of their length, on the page and on up to 40 overflow pages.
const replacedLengths = [12_000, 12_001, 12_001, 20_000, 100, 100, 3000, 0, 12_000, 400, 401];

const replacements = [
  [{ type: 'createTree', tree: extraTable }, { type: 'createTree', tree: keyedTable }],
  ...replacedLengths.map((length) => [putRow(1, createText(length)), putRow(2, createText(300)), putKeyed(length)]),
  // A page that a shorter entry leaves nearly empty stays beside its neighbours.
  Array.from({ length: 60 }, (_, i) => putRow(i, createText(200))),
  ...[0, 1, 2].map((shift) => Array.from({ length: 20 }, (_, i) => putRow(3 * i + shift, createText(5)))),
];

const createSchemaIndexes = (prefix, count) =>
{
  return Array.from({ length: count }, (_, i) =>
    createIndex(`${prefix}${i}`, extraTable.name, ['a'], 'binary:asc'),
  );
};

// Each has a page of 512 bytes for its row alone, so that the tree of the schema gets three levels there.
const longNamedIndexes = createSchemaIndexes('x'.repeat(100), 60);
const shortNamedIndexes = createSchemaIndexes('short_', 60);

// With auto-vacuum the root of the last index moves into the gap of the one before, so its row is replaced. In a tree
// of three levels that row can stand alone on its page, and stays so.
const schemaChanges = [
  [extraTable, ...longNamedIndexes].map((tree) => ({ type: 'createTree', tree: tree })),
  ...shortNamedIndexes.map((index, i) => [
    { type: 'createTree', tree: index },
    ...(i % 3 === 2 ? [{ type: 'dropTree', tree: shortNamedIndexes[i - 1] }] : []),
  ]),
];

const FILLED_ROW_COUNT = 1000;

// The numbers order the texts, whose lengths leave some of them on the page alone and some on overflow pages.
const filledRows = Array.from({ length: FILLED_ROW_COUNT }, (_, i) => ({
  rowid: i,
  text: encodeText(String(i).padStart(5, '0') + 'x'.repeat((i * 37) % (i % 50 === 0 ? 5000 : 90)), 'UTF-8'),
}));

const filledIndex = createIndex('filled', extraTable.name, ['a'], 'binary:asc');

const fillIndex = {
  type: 'createFilledIndex',
  index: filledIndex,
  keys: filledRows.map(({ rowid, text }) => `${text},i:${rowid}`),
};

// The index comes into new pages first, and into the free ones it left after that.
const filling = [
  [{ type: 'createTree', tree: extraTable }, ...filledRows.map(({ rowid, text }) => putRow(rowid, text))],
  [fillIndex],
  [{ type: 'dropTree', tree: filledIndex }],
  [fillIndex],
];

const namedCases = [
  { name: 'entries that are replaced', batches: replacements },
  { name: 'indexes that are dropped from a schema of several pages', batches: schemaChanges },
  { name: 'an index that is filled in its order', batches: filling },
];

const ROUND_COUNT = 5;

const buildBatches = (random, layout) =>
{
  const model = createModel();

  return Array.from({ length: ROUND_COUNT }, (_, round) => buildBatch(random, model, layout, round));
};

const layouts = [512, 4096].flatMap((pageSize) =>
  autoVacuumModes.map((autoVacuum) => ({
    pageSize: pageSize,
    reserved: 0,
    encoding: 'UTF-8',
    autoVacuum: autoVacuum,
  })),
);

export const pageUseCases = layouts.flatMap((layout) =>
{
  const layoutName = `${layout.pageSize} bytes, auto-vacuum ${layout.autoVacuum}`;

  return [
    ...namedCases.map(({ name, batches }) => ({
      name: `page use: ${name}, ${layoutName}`,
      run: (bench) => checkBatches(bench, layout, batches),
    })),
    ...createSeedCases(`page use: random changes, ${layoutName}`, [1, 2, 3], (bench, { random }) =>
      checkBatches(bench, layout, buildBatches(random, layout)),
    ),
  ];
});
