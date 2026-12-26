import { writeAlternative } from '../planner/sql-parts.mjs';
import { isPicked, repeatByWeight } from '../random.mjs';

// The statements that fill, change, and read a table over a tree, whatever stands in its rows. The table is r, and
// box-tables.mjs and polygon-tables.mjs build one from the numbers of a seed:
// - creation: the statement that makes it.
// - dimensionCount: how many dimensions a box of its tree has.
// - idColumn, shapeColumns, and auxiliary: the names of its columns, where shapeColumns are those of what a row covers.
// - writeShape(): the values of shapeColumns for a row, as a list.
// - writeShapeChange(): some of these columns with new values, each as [name, value].
// - writeShapeTerm(): a term of a WHERE clause over them, { column, operator, value }, or { call } with the text of a
//   call of a function.
//
// A statement has the forms that tests/sqlite_planner/src/support/virtual_tables.rt runs over a virtual table: a WHERE of
// terms joined by AND, results that are columns, and constants to assign.

const MOST_ROWS = 20;
// The ids from 1 on that statements ask for.
const ID_LIMIT = 150;

// The smaller a page is, the earlier a node is full.
export const treePageSizes = repeatByWeight([[6, 512], [2, 1024], [1, 4096]]);

const auxiliaryValues = [
  'NULL', '7', "'7'", '-1.5', "'some text'", "'Some Text'", "'é€😀'", "''", "x'0102'", '9223372036854775807',
];

const writePlainId = (random) => `${1 + random.pickBelow(ID_LIMIT)}`;

const writeId = (random) =>
{
  return isPicked(random, 20) ? random.pickFrom(["'abc'", '3.7', "'12x'", '-5', '0']) : writePlainId(random);
};

const pickAuxiliaryValue = (random) => random.pickFrom(auxiliaryValues);

const writeInsertOfRows = (random, table, { clause, count, writeNamedId }) =>
{
  const columns = [table.idColumn, ...table.shapeColumns, ...table.auxiliary];
  const writeRowId = isPicked(random, 3) ? writeNamedId : () => 'NULL';
  const rows = Array.from({ length: count }, () =>
  {
    const auxiliaryValuesOfRow = table.auxiliary.map(() => pickAuxiliaryValue(random));

    return `(${[writeRowId(random), ...table.writeShape(), ...auxiliaryValuesOfRow].join(', ')})`;
  });

  return `INSERT${clause} INTO r(${columns.join(', ')}) VALUES ${rows.join(', ')}`;
};

// The statements that make the table and give it up to mostRows rows. One that breaks a constraint is left out. Every
// id is plain, since one that is no integer fails the whole statement where it is the rowid.
export const buildFilledTable = (random, table, mostRows) =>
{
  const count = 1 + random.pickBelow(mostRows);
  const rows = { clause: ' OR IGNORE', count: count, writeNamedId: writePlainId };

  return [table.creation, writeInsertOfRows(random, table, rows)];
};

const writeTerm = (random, table) =>
{
  const pick = random.pickBelow(12);

  if (pick === 0 && table.auxiliary.length > 0)
  {
    const operator = random.pickFrom(['=', '>', 'IS']);

    return { column: random.pickFrom(table.auxiliary), operator: operator, value: pickAuxiliaryValue(random) };
  }

  if (pick < 4)
  {
    return { column: table.idColumn, operator: random.pickFrom(['=', '=', '<', '>=']), value: writeId(random) };
  }

  return table.writeShapeTerm();
};

// SQLite puts the constant that a column equals into the other terms of that column, which the support does not. So no
// column has a term beside its equality.
const writeWhere = (random, table) =>
{
  const terms = Array.from({ length: 1 + random.pickBelow(3) }, () => writeTerm(random, table));
  // A call has neither a column nor an operator, so it always stays.
  const isAlone = ({ column, operator }, place) => !terms.some((other, i) =>
    i < place && other.column === column && [other.operator, operator].includes('='));
  const writeText = ({ call, column, operator, value }) => call ?? `${column} ${operator} ${value}`;

  return ` WHERE ${terms.filter(isAlone).map(writeText).join(' AND ')}`;
};

const writeInsert = (random, table) =>
{
  return writeInsertOfRows(random, table, {
    clause: writeAlternative(random, 2),
    count: random.pickFrom([1, 1, 1, 2, MOST_ROWS]),
    writeNamedId: writeId,
  });
};

// The id is left out, or the rowid stands for it, and not every other column has a value.
const writeShortInsert = (random, table) =>
{
  const shape = table.writeShape();
  const row = [
    ...(isPicked(random, 2) ? [['rowid', writeId(random)]] : []),
    ...table.shapeColumns.map((name, i) => [name, shape[i]]),
    ...table.auxiliary.filter(() => isPicked(random, 2)).map((name) => [name, pickAuxiliaryValue(random)]),
  ];
  const [names, values] = [0, 1].map((i) => row.map((entry) => entry[i]).join(', '));

  return `INSERT${writeAlternative(random, 2)} INTO r(${names}) VALUES (${values})`;
};

// Rows of the table once more, with new ids.
const writeCopy = (random, { idColumn, shapeColumns, auxiliary }) =>
{
  const columns = [...shapeColumns, ...auxiliary].join(', ');

  return `INSERT INTO r(${columns}) SELECT ${columns} FROM r WHERE ${idColumn} < ${random.pickBelow(20)}`;
};

const writeUpdate = (random, table) =>
{
  const { idColumn, auxiliary } = table;
  const assignments = random.pickFrom([
    ...Array.from({ length: 3 }, () => () => table.writeShapeChange()),
    () => [[idColumn, writeId(random)]],
    () => [['rowid', random.pickFrom(['NULL', writeId(random)])], ...table.writeShapeChange()],
    () => (auxiliary.length > 0 ? [[random.pickFrom(auxiliary), pickAuxiliaryValue(random)]] : [[idColumn, '3']]),
  ])().map(([name, value]) => `${name} = ${value}`);
  const where = isPicked(random, 2) ? ` WHERE ${idColumn} = ${writeId(random)}` : writeWhere(random, table);

  return `UPDATE${writeAlternative(random, 2)} r SET ${assignments.join(', ')}${where}`;
};

const writeDelete = (random, table) =>
{
  return isPicked(random, 30) ? 'DELETE FROM r' : `DELETE FROM r${writeWhere(random, table)}`;
};

const changeKinds = repeatByWeight([
  [6, writeInsert], [2, writeShortInsert], [1, writeCopy], [5, writeUpdate], [5, writeDelete],
]);

export const writeChange = (random, table) => random.pickFrom(changeKinds)(random, table);

export const writeQuery = (random, table) =>
{
  const { idColumn, shapeColumns, auxiliary } = table;
  const columns = random.pickFrom([
    () => '*',
    () => idColumn,
    () => [...auxiliary, 'rowid', random.pickFrom(shapeColumns)].join(', '),
  ])();

  return `SELECT ${columns} FROM r${isPicked(random, 8) ? '' : writeWhere(random, table)}`;
};

// Every row of the table in the order of a scan, and those of its shadow tables, whose bytes are the same as well.
export const TABLE_READS =
  'SELECT * FROM r; SELECT * FROM r_node; SELECT * FROM r_parent; SELECT * FROM r_rowid';
