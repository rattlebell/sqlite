import { buildBatch, createModel, formatModelRows } from '../batches.mjs';
import { expectAnswer, expectText } from '../bench.mjs';
import { applyLayout, autoVacuumModes, encodings, MOST_RESERVED, pageSizes } from '../layouts.mjs';
import { createRandom } from '../random.mjs';
import { createSqliteStore, createTreesStore, loadSchema } from '../stores.mjs';
import { keyedTable, lastingTrees, schemaTree, toEntriesSql } from '../trees.mjs';

// sqlite3 and trees, which is either set of commands, give the same entries for each tree, in the same order, the rows
// are those of the model, and both find the database sound.
const expectSameTrees = async (params) =>
{
  const { sqlite, trees, model, layout } = params;
  await expectAnswer(trees, 'begin read', 'ok');
  const schema = await loadSchema(trees, layout.encoding);

  for (const tree of [schemaTree, ...lastingTrees, ...model.extraTables])
  {
    const root = tree === schemaTree ? 1 : schema.get(tree.name).root;
    const entries = (await sqlite.ask(toEntriesSql(tree))).replaceAll('\n', ';');
    await expectAnswer(trees, `rows ${tree.kind} ${root}`, `ok ${entries}`.trimEnd());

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

  const roots = [1, ...Array.from(schema.values(), (entry) => entry.root)];
  await expectAnswer(trees, `check 100 ${roots.join(',')}`, 'ok');
  await expectAnswer(trees, 'end', 'ok');
  await expectAnswer(sqlite, 'PRAGMA integrity_check;', 'ok');
};

// Applies one batch by each writer in turn, 'sqlite3', 'trees', or 'programs', and compares after each round of
// checkedRounds.
const checkBatches = async (bench, params) =>
{
  const { layout, seed, writers, checkedRounds } = params;
  bench.steps.push(`seed ${seed}`);
  const random = createRandom(seed);
  const model = createModel();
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
    // sqlite3 counts the cookie up by one for each change of the schema, so a thousand more is always new.
    await stores[writer].applyBatch(buildBatch(random, model, layout, round), 1000 * (round + 1));

    for (const reader of checkedRounds.includes(round) ? readers : [])
    {
      await expectSameTrees({ sqlite: sqlite, trees: reader, model: model, layout: layout });
    }
  }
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

const writerOrder = ['sqlite3', 'trees', 'programs'];

// Each writer writes one round, and which one begins changes with firstWriter.
const createLayoutCase = (layout, seed, order, firstWriter) =>
{
  const writers = order.map((_, i) => order[(firstWriter + i) % order.length]);
  const params = { layout: layout, seed: seed, writers: writers, checkedRounds: [2] };

  return {
    name: `rows: written by ${writers.join(', ')}, ${formatLayout(layout)}`,
    run: (bench) => checkBatches(bench, params),
  };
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

export const rowCases = [
  // The two cases of a layout begin with different writers, since the first one makes the file.
  ...layouts.map((layout, seed) => createLayoutCase(layout, seed, writerOrder, seed)),
  ...layouts.map((layout, seed) => createLayoutCase(layout, seed, writerOrder.toReversed(), seed)),
  ...autoVacuumModes.map(createTurnsCase),
];
