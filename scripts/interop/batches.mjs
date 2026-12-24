import { createExtraTable, itemTable, lastingTrees } from './trees.mjs';
import { pickText, pickValue } from './values.mjs';

// Enough on small pages for trees of three levels.
const countBatchRows = (layout) =>
{
  return layout.pageSize <= 1024 ? 300 : 70;
};

const extremeRowids = [-(2n ** 63n), -(2n ** 63n) + 1n, -1n, 0n, 127n, 128n, 2n ** 32n, 2n ** 63n - 2n, 2n ** 63n - 1n];

// What a database has to hold after the batches: rows maps the name of a table to its rows by rowid, and keyed the keys
// of the table without rowid to their values.
export const createModel = () =>
{
  return { rows: new Map(), keyed: new Map(), extraTables: [], extraTableCount: 0 };
};

const putRow = (model, table, rowid, values) =>
{
  const rows = model.rows.get(table.name);
  const previousValues = rows.get(rowid) ?? null;
  rows.set(rowid, values);

  return { type: 'putRow', table: table, rowid: rowid, values: values, previousValues: previousValues };
};

const takeRow = (model, table, rowid) =>
{
  const rows = model.rows.get(table.name);
  const previousValues = rows.get(rowid);
  rows.delete(rowid);

  return { type: 'takeRow', table: table, rowid: rowid, previousValues: previousValues };
};

const createTree = (model, tree) =>
{
  if (tree.kind === 'table')
  {
    model.rows.set(tree.name, new Map());
  }

  return { type: 'createTree', tree: tree };
};

const mixRowids = (random, rowids) =>
{
  return rowids
    .map((rowid) => ({ rowid: rowid, place: random.pickBelow(2 ** 30) }))
    .toSorted((left, right) => left.place - right.place)
    .map((entry) => entry.rowid);
};

// The batches insert in ascending, in descending, and in mixed order in turn.
const orderRowids = (random, rowids, round) =>
{
  const ascending = rowids.toSorted((left, right) => (left < right ? -1 : 1));
  const orders = [() => ascending, () => ascending.toReversed(), () => mixRowids(random, ascending)];

  return orders[round % orders.length]();
};

const pickRowids = (random, layout, round) =>
{
  const start = BigInt(random.pickBelow(200) - 100);
  const rowids = Array.from({ length: countBatchRows(layout) }, (_, i) =>
    start + BigInt(i * (1 + random.pickBelow(3))),
  );

  return [...new Set([...rowids, ...(round === 0 ? extremeRowids : [])])];
};

const changeExtraTables = (random, model, layout) =>
{
  const created = Array.from({ length: 3 }, (_, i) => createExtraTable(model.extraTableCount + i));
  model.extraTableCount += created.length;
  const fills = created.flatMap((table) => [
    createTree(model, table),
    ...Array.from({ length: 12 }, (_, i) => putRow(model, table, BigInt(i), [pickValue(random, layout)])),
  ]);
  model.extraTables.push(...created);
  // The one dropped was made before the others, so that a vacuum has roots to move.
  const dropped = model.extraTables.shift();
  model.rows.delete(dropped.name);
  const cleared = random.pickFrom(model.extraTables);
  model.rows.get(cleared.name).clear();

  return [...fills, { type: 'dropTree', tree: dropped }, { type: 'clearTable', table: cleared }];
};

const changeKeyed = (random, model, layout) =>
{
  const removedKeys = [...model.keyed.keys()].filter(() => random.pickBelow(3) === 0);
  removedKeys.forEach((key) => model.keyed.delete(key));
  const puts = Array.from({ length: 40 }, () =>
  {
    // Texts and integers alone, where two keys are equal only if their words are.
    const key =
      random.pickBelow(2) === 0
        ? pickText(random, layout.encoding, random.pickBelow(40))
        : `i:${random.pickBelow(1000) - 500}`;
    const value = pickValue(random, layout);
    model.keyed.set(key, value);

    return { type: 'putKeyed', key: key, value: value };
  });

  return [...removedKeys.map((key) => ({ type: 'takeKeyed', key: key })), ...puts];
};

// The operations of one transaction, which model follows. The first batch makes the trees that stay.
export const buildBatch = (random, model, layout, round) =>
{
  const created = round === 0 ? lastingTrees.map((tree) => createTree(model, tree)) : [];
  const items = model.rows.get(itemTable.name);
  const takes = [...items.keys()]
    .filter(() => random.pickBelow(2) === 0)
    .map((rowid) => takeRow(model, itemTable, rowid));
  const puts = orderRowids(random, pickRowids(random, layout, round), round).map((rowid) =>
    putRow(model, itemTable, rowid, itemTable.columns.map(() => pickValue(random, layout))),
  );

  return [
    ...created,
    ...takes,
    ...puts,
    ...changeKeyed(random, model, layout),
    ...changeExtraTables(random, model, layout),
    { type: 'vacuum', pageCount: 3 },
  ];
};

// The batches of the first roundCount rounds, with the model they leave.
export const buildBatches = (random, layout, roundCount) =>
{
  const model = createModel();
  const batches = Array.from({ length: roundCount }, (_, round) => buildBatch(random, model, layout, round));

  return { model: model, batches: batches };
};

// The rows of a table as the command rows of the test program describes them.
export const formatModelRows = (model, table) =>
{
  return [...model.rows.get(table.name)]
    .toSorted(([left], [right]) => (left < right ? -1 : 1))
    .map(([rowid, values]) => `${rowid}=${values.join(',')}`)
    .join(';');
};
