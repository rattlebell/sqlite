import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { buildBatch, createModel, formatModelRows } from '../batches.mjs';
import { expectAnswer, expectText } from '../bench.mjs';
import { applyLayout, autoVacuumModes, encodings, MOST_RESERVED, pageSizes } from '../layouts.mjs';
import { expectWholeFile } from '../logs.mjs';
import { createRandom } from '../random.mjs';
import { createSqliteStore, createTreesStore, loadSchema } from '../stores.mjs';
import { keyedTable, lastingTrees, schemaTree, toEntriesSql } from '../trees.mjs';

// The entries sqlite3 gives for each tree. The rows are those of the model, and sqlite3 finds the database sound.
const loadSqliteEntries = async (sqlite, model) =>
{
  await expectAnswer(sqlite, 'PRAGMA integrity_check;', 'ok');
  const entriesByTree = new Map();

  for (const tree of [schemaTree, ...lastingTrees, ...model.extraTables])
  {
    const entries = (await sqlite.ask(toEntriesSql(tree))).replaceAll('\n', ';');
    entriesByTree.set(tree, entries);

    if (model.rows.has(tree.name))
    {
      expectText(entries, formatModelRows(model, tree), `the rows of ${tree.name} against those that were written`);
    }

    if (tree === keyedTable)
    {
      const written = Array.from(model.keyed, (entry) => entry.join(',')).toSorted().join(';');
      const found = entries.split(';').toSorted().join(';');
      expectText(found, written, `the rows of ${tree.name} against those that were written`);
    }
  }

  return entriesByTree;
};

// trees, which is either set of commands, gives the entries that sqlite3 gave, in the same order, and finds the
// database sound.
const expectTreesEntries = async (trees, encoding, entriesByTree) =>
{
  await expectAnswer(trees, 'begin read', 'ok');
  const schema = await loadSchema(trees, encoding);

  for (const [tree, entries] of entriesByTree)
  {
    const root = tree === schemaTree ? 1 : schema.get(tree.name).root;
    await expectAnswer(trees, `rows ${tree.kind} ${root}`, `ok ${entries}`.trimEnd());
  }

  const roots = [1, ...Array.from(schema.values(), (entry) => entry.root)];
  await expectAnswer(trees, `check 100 ${roots.join(',')}`, 'ok');
  await expectAnswer(trees, 'end', 'ok');
};

// The batches of a case, with the model they leave. applyNext applies the next batch to a store and counts the
// round itself.
const startBatches = (bench, layout, seed) =>
{
  bench.steps.push(`seed ${seed}`);
  const random = createRandom(seed);
  const model = createModel();
  let round = 0;

  const applyNext = async (store) =>
  {
    const batch = buildBatch(random, model, layout, round);
    // sqlite3 counts the cookie up by one for each change of the schema, so a thousand more is always new.
    await store.applyBatch(batch, 1000 * (round + 1));
    round += 1;
  };

  return { model: model, applyNext: applyNext };
};

// Applies one batch by each writer in turn, 'sqlite3', 'trees', or 'programs', and compares after each round of
// checkedRounds.
const checkBatches = async (bench, params) =>
{
  const { layout, seed, writers, checkedRounds } = params;
  const { model, applyNext } = startBatches(bench, layout, seed);
  const sqlite = bench.startSqlite();
  const readers = [await bench.startTrees('trees', layout), await bench.startTrees('programs', layout)];
  const [trees, programs] = readers;
  const stores = {
    sqlite3: createSqliteStore(sqlite),
    trees: createTreesStore(trees, layout.encoding),
    programs: createTreesStore(programs, layout.encoding),
  };

  if (writers[0] === 'sqlite3')
  {
    await applyLayout(sqlite, layout);
  }

  for (const [round, writer] of writers.entries())
  {
    await applyNext(stores[writer]);

    if (checkedRounds.includes(round))
    {
      const entriesByTree = await loadSqliteEntries(sqlite, model);

      for (const reader of readers)
      {
        await expectTreesEntries(reader, layout.encoding, entriesByTree);
      }
    }
  }
};

const KILL_ROUND_COUNT = 5;

// In WAL mode each program goes on with what a kill of the other left. The commit of a kill stays in the log, unless a
// checkpoint of SQLite's own rule, from 1000 frames on, came before.
const checkBatchesBetweenKills = async (bench, layout, seed) =>
{
  const { model, applyNext } = startBatches(bench, layout, seed);
  let sqlite = bench.startSqlite();
  await applyLayout(sqlite, layout);
  await expectAnswer(sqlite, 'PRAGMA journal_mode = wal;', 'wal');

  for (let i = 0; i < KILL_ROUND_COUNT; i += 1)
  {
    await applyNext(createSqliteStore(sqlite));
    const entriesByTree = await loadSqliteEntries(sqlite, model);
    await sqlite.kill();

    const [checkingSet, writingSet] = i % 2 === 0 ? ['trees', 'programs'] : ['programs', 'trees'];
    const treesToCheck = await bench.startTrees(checkingSet, layout);
    await expectTreesEntries(treesToCheck, layout.encoding, entriesByTree);
    await treesToCheck.kill();
    assert.ok(existsSync(bench.walPath), 'a kill leaves the log');

    const treesToWrite = await bench.startTrees(writingSet, layout);
    await applyNext(createTreesStore(treesToWrite, layout.encoding));
    await treesToWrite.kill();
    assert.ok(existsSync(bench.walPath), 'a kill leaves the log');

    sqlite = bench.startSqlite();
    await loadSqliteEntries(sqlite, model);
  }

  await expectWholeFile(bench, sqlite, layout.pageSize);
};

// Every layout, where half have reserved bytes.
const layouts = pageSizes
  .flatMap((pageSize) =>
    encodings.flatMap((encoding) =>
      autoVacuumModes.map((autoVacuum) => ({ pageSize: pageSize, encoding: encoding, autoVacuum: autoVacuum })),
    ),
  )
  .map((layout, i) => ({ ...layout, reserved: i % 2 === 0 ? 0 : MOST_RESERVED }));

const formatLayout = (layout) =>
{
  const { pageSize, reserved, encoding, autoVacuum } = layout;

  return `${pageSize} bytes, ${reserved} reserved, ${encoding}, auto-vacuum ${autoVacuum}`;
};

const writerNames = ['sqlite3', 'trees', 'programs'];

// Each writer writes one round, and the first one makes the file. The two cases of a layout begin with different
// writers and go round in opposite ways. The first writer moves on with the encoding as well as with the auto-vacuum
// mode, so that each one makes files of every mode.
const createLayoutCases = (layout, seed) =>
{
  const first = seed + Math.floor(seed / autoVacuumModes.length);

  return [
    [0, 1, 2],
    [1, 0, 2],
  ].map((places) =>
  {
    const writers = places.map((place) => writerNames[(first + place) % writerNames.length]);
    const params = { layout: layout, seed: seed, writers: writers, checkedRounds: [2] };

    return {
      name: `rows: written by ${writers.join(', ')}, ${formatLayout(layout)}`,
      run: (bench) => checkBatches(bench, params),
    };
  });
};

// Each writer follows each other one once in six rounds.
const turnOrder = ['sqlite3', 'trees', 'programs', 'sqlite3', 'programs', 'trees'];
const TURN_COUNT = 2 * turnOrder.length;

const createTurnsCase = (autoVacuum, seed) =>
{
  const layout = { pageSize: 512, reserved: 0, encoding: encodings[seed % encodings.length], autoVacuum: autoVacuum };
  const rounds = Array.from({ length: TURN_COUNT }, (_, round) => round);
  const params = {
    layout: layout,
    seed: seed,
    writers: rounds.map((round) => turnOrder[round % turnOrder.length]),
    checkedRounds: rounds,
  };

  return { name: `rows: written in turns, ${formatLayout(layout)}`, run: (bench) => checkBatches(bench, params) };
};

const createKillsCase = (pageSize, seed) =>
{
  const autoVacuum = autoVacuumModes[seed % autoVacuumModes.length];
  const layout = { pageSize: pageSize, reserved: 0, encoding: 'UTF-8', autoVacuum: autoVacuum };

  return {
    name: `rows: written in turns between kills in WAL mode, ${formatLayout(layout)}`,
    run: (bench) => checkBatchesBetweenKills(bench, layout, seed),
  };
};

export const rowCases = [
  ...layouts.flatMap(createLayoutCases),
  ...autoVacuumModes.map(createTurnsCase),
  ...[65536, 4096, 512].map(createKillsCase),
];
