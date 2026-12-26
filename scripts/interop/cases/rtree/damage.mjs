import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareReadBehind, compareStatement } from '../../planner/sessions.mjs';
import { isPicked, repeatByWeight } from '../../random.mjs';
import { buildBoxTable } from '../../rtree/box-tables.mjs';
import { withArgumentFirst, withExtendedCode, withoutMessageOfOtherRow } from '../../rtree/failures.mjs';
import { buildPolygonTable } from '../../rtree/polygon-tables.mjs';
import { buildFilledTable, TABLE_READS, writeChange, writeQuery } from '../../rtree/table-statements.mjs';
import { encodeStatement } from '../../syntax/questions.mjs';

// R-trees whose shadow tables sqlite3 has damaged before both sides open them. The functions that look at a tree, the
// queries, and the changes have to find the same rows and the same faults.

const MOST_ROWS = 120;
// The small nodes of this page size give a tree of some levels.
const PAGE_SIZE = 512;

const writeByte = (random) =>
{
  return random.pickBelow(256).toString(16).padStart(2, '0');
};

const overwrite = (start, hex) =>
{
  const end = start + hex.length / 2 + 1;

  return `CAST(substr(data, 1, ${start}) || x'${hex}' || substr(data, ${end}) AS BLOB)`;
};

// The nodes and the rows are numbered from 1 on without a gap, so that a small number mostly names one.
const treeDamages = repeatByWeight([
  // A byte of a coordinate, or of one behind the cells.
  [6, (random, { cellSize }) =>
  {
    const start = 4 + cellSize * random.pickBelow(10) + 8 + random.pickBelow(cellSize - 8);

    return `UPDATE r_node SET data = ${overwrite(start, writeByte(random))} WHERE nodeno = ${1 + random.pickBelow(9)}`;
  }],
  // The number of cells.
  [2, (random) =>
    `UPDATE r_node SET data = ${overwrite(2, `00${writeByte(random)}`)} WHERE nodeno = ${1 + random.pickBelow(6)}`],
  // The depth, which counts in the first node alone. Left out: one that is a little too high, since the ids of rows
  // then name nodes, and the package takes a node that two cells name for damage.
  [1, (random) =>
    `UPDATE r_node SET data = ${overwrite(0, random.pickFrom(['0000', '0029', 'ffff']))} ` +
    `WHERE nodeno = ${1 + random.pickBelow(2)}`],
  // The id of a cell, which then names nothing.
  [2, (random, { cellSize }) =>
    `UPDATE r_node SET data = ${overwrite(4 + cellSize * random.pickBelow(5) + 5, writeByte(random))} ` +
    `WHERE nodeno = ${1 + random.pickBelow(6)}`],
  // Left out: a node without a byte, of which rtreecheck of sqlite3 says that it is out of memory.
  [1, (random) => `UPDATE r_node SET data = ${random.pickFrom(["x'0001'", '12345', "'text'", 'zeroblob(4)'])} ` +
    `WHERE nodeno = ${2 + random.pickBelow(5)}`],
  // The next node gets the number behind the highest one. If that were gone, two cells would lead to the new node,
  // which the package takes for damage.
  [2, (random) => `DELETE FROM r_node WHERE nodeno = ${2 + random.pickBelow(6)} ` +
    'AND nodeno < (SELECT max(nodeno) FROM r_node)'],
  [2, (random) => `DELETE FROM r_rowid WHERE rowid = ${1 + random.pickBelow(20)}`],
  [2, (random) => `DELETE FROM r_parent WHERE nodeno = ${2 + random.pickBelow(6)}`],
  [2, (random) => `UPDATE r_rowid SET nodeno = ${random.pickFrom(['NULL', '1', '2', '3', '999', "'x'"])} ` +
    `WHERE rowid = ${1 + random.pickBelow(20)}`],
  [2, (random) => `UPDATE r_parent SET parentnode = ${random.pickFrom(['NULL', '1', '2', '3', '999'])} ` +
    `WHERE nodeno = ${2 + random.pickBelow(6)}`],
  [1, () => 'INSERT OR IGNORE INTO r_rowid(rowid, nodeno) VALUES (1000, 1)'],
  [1, () => 'INSERT OR IGNORE INTO r_parent VALUES (1000, 1)'],
]);

// Beside these the polygon of a row, which stands with its leaf.
const polygonDamages = [...treeDamages, ...repeatByWeight([
  [6, (random) => `UPDATE r_rowid SET a0 = ${random.pickFrom(["x'0100'", 'NULL', "'junk'", "x'010000030000'"])} ` +
    `WHERE rowid % 7 = ${random.pickBelow(7)}`],
])];

const buildDatabase = (random, buildTable, damageKinds) =>
{
  const table = buildTable(random);
  const damaged = { cellSize: 8 + 8 * table.dimensionCount };
  const damages = Array.from({ length: 1 + random.pickBelow(3) }, () => random.pickFrom(damageKinds)(random, damaged));

  return {
    table: table,
    options: { pageSize: PAGE_SIZE, writesShadowTables: true },
    setup: [...buildFilledTable(random, table, MOST_ROWS), ...damages].map(encodeStatement),
  };
};

const buildChecks = ({ dimensionCount }) =>
{
  return [
    "SELECT rtreecheck('r')",
    `SELECT nodeno, rtreenode(${dimensionCount}, data) FROM r_node`,
    'SELECT rtreedepth(data) FROM r_node WHERE nodeno = 1',
    'SELECT * FROM r',
  ];
};

const adaptFailure = (sqliteFailure, packageFailure) =>
{
  return [withExtendedCode, withoutMessageOfOtherRow, withArgumentFirst].reduce((failure, adapt) =>
    adapt(failure, packageFailure), sqliteFailure);
};

const isOfCounters = (difference) => /^changes\(\), total_changes\(\)/mu.test(difference);

const openDatabase = async (session, { random, database: { table } }) =>
{
  const waiting = buildChecks(table);

  return async () =>
  {
    const isChange = waiting.length === 0 && !isPicked(random, 3);
    const text = waiting.shift() ?? (isChange ? writeChange(random, table) : writeQuery(random, table));
    const statement = encodeStatement(text);
    const compared = await compareStatement(session, statement, { adaptFailure: adaptFailure });

    if (!isChange)
    {
      return { ...compared, isLast: compared.differences.length > 0 };
    }

    const changed = await compareReadBehind(session, {
      statement: statement,
      compared: compared,
      read: TABLE_READS,
      isPlanLeftOut: true,
    });

    if (changed.isTaken)
    {
      return changed;
    }

    // Where a change fails, sqlite3 still writes the nodes that it holds, and the package none of them. The statement
    // is undone on either side, but total_changes() and last_insert_rowid() tell of it from then on.
    const differences = changed.differences.filter((difference) => !isOfCounters(difference));

    return { isTaken: false, differences: differences, isLast: true };
  };
};

const createKind = (name, buildTable, damageKinds) => ({
  name: name,
  unit: 'tree',
  databaseCount: 100,
  statementCount: 12,
  fewestTaken: 0.4,
  buildDatabase: (random) => buildDatabase(random, buildTable, damageKinds),
  openDatabase: openDatabase,
});

export const rtreeDamageCases = createSessionCases({
  commandSet: 'rtree',
  firstSeed: 0,
  kinds: [
    createKind('statements over damaged trees', buildBoxTable, treeDamages),
    createKind('statements over damaged trees of polygons', buildPolygonTable, polygonDamages),
  ],
});
