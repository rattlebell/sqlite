import { isPicked, repeatByWeight } from '../random.mjs';

// An R-tree made from a seed, { module, coordinates, auxiliary, creation }, whose table is r and whose id is the column
// id, and the statements that fill, change, and read it. coordinates holds the names of the columns, two for each
// dimension, and creation the statement that makes the table.
//
// A statement has the forms that tests/sqlite_rtree/src/support.rt runs over a virtual table: a WHERE of columns beside
// constants, joined by AND, results that are columns, and constants to assign.

const axes = ['x', 'y', 'z', 't', 'w'];
const auxiliaryNames = ['name', 'n', '"the rest"'];
const dimensionCounts = repeatByWeight([[3, 1], [6, 2], [2, 3], [1, 4], [2, 5]]);

// The smaller a page is, the earlier a node is full.
export const treePageSizes = repeatByWeight([[6, 512], [2, 1024], [1, 4096]]);

const MOST_ROWS = 20;
// The ids from 1 on that statements ask for.
const ID_LIMIT = 150;

const ends = [
  ["'5x'", '9.75'],
  ['NULL', 'NULL'],
  ["x'31'", '20'],
  ["'abc'", '3'],
  ['-1e300', '1e300'],
  ['-1e39', '0'],
  ['16777217', '16777219'],
  ['2147483647', '2147483649'],
  ['-9223372036854775808', '9223372036854775807'],
  ['0.1', '0.1'],
  // Refused, whatever the clause says.
  ['1', '0'],
];

const operators = repeatByWeight([[3, '<'], [3, '<='], [3, '>'], [3, '>='], [1, '='], [1, 'IS'], [1, '<>']]);
const otherValues = ['NULL', "'x'", "x'00'", "'12'", '1e300', '-1e300', '9223372036854775807', '16777217', '0.1'];
const auxiliaryValues = ['NULL', '7', '-1.5', "'some text'", "'é€😀'", "''", "x'0102'", '9223372036854775807'];
const clauses = repeatByWeight([
  [12, ''], [2, ' OR ABORT'], [2, ' OR FAIL'], [1, ' OR ROLLBACK'], [4, ' OR IGNORE'], [6, ' OR REPLACE'],
]);

export const buildTree = (random) =>
{
  const module = random.pickFrom(['rtree', 'rtree', 'rtree_i32']);
  const coordinates = axes.slice(0, random.pickFrom(dimensionCounts)).flatMap((axis) => [`${axis}0`, `${axis}1`]);
  const auxiliary = isPicked(random, 2) ? auxiliaryNames.slice(0, 1 + random.pickBelow(3)) : [];
  const columns = ['id', ...coordinates, ...auxiliary.map((name) => `+${name}`)];

  return {
    module: module,
    coordinates: coordinates,
    auxiliary: auxiliary,
    creation: `CREATE VIRTUAL TABLE r USING ${module}(${columns.join(', ')})`,
  };
};

const writeNumber = (random) => `${random.pickBelow(2000) - 1000 + random.pickBelow(8) / 8}`;

// The two ends of a box in one dimension. Most are near each other, so that the boxes of a full tree part well.
const buildEnds = (random) =>
{
  if (isPicked(random, 40))
  {
    return random.pickFrom(ends);
  }

  const start = random.pickBelow(2000) - 1000;

  return [`${start}`, `${start + random.pickBelow(400) / 8}`];
};

const writeId = (random) =>
{
  return isPicked(random, 20)
    ? random.pickFrom(["'abc'", '3.7', "'12x'", '-5', '0'])
    : `${1 + random.pickBelow(ID_LIMIT)}`;
};

const writeRow = (random, { coordinates, auxiliary }, writeRowId) =>
{
  const boxes = Array.from({ length: coordinates.length / 2 }, () => buildEnds(random));
  const others = auxiliary.map(() => random.pickFrom(auxiliaryValues));

  return `(${[writeRowId(random), ...boxes.flat(), ...others].join(', ')})`;
};

const writeRows = (random, tree, count) =>
{
  const writeRowId = isPicked(random, 3) ? writeId : () => 'NULL';

  return Array.from({ length: count }, () => writeRow(random, tree, writeRowId)).join(', ');
};

// The statements that make the table and give it up to mostRows rows. One that the table refuses is left out.
export const buildFilledTree = (random, tree, mostRows) =>
{
  const count = 1 + random.pickBelow(mostRows);

  return [tree.creation, `INSERT OR IGNORE INTO r VALUES ${writeRows(random, tree, count)}`];
};

const writeComparison = (random, { coordinates, auxiliary }) =>
{
  const pick = random.pickBelow(12);

  if (pick === 0 && auxiliary.length > 0)
  {
    const operator = random.pickFrom(['=', '>', 'IS']);

    return { column: auxiliary[0], operator: operator, value: random.pickFrom(auxiliaryValues) };
  }

  if (pick < 4)
  {
    return { column: 'id', operator: random.pickFrom(['=', '=', '<', '>=']), value: writeId(random) };
  }

  return {
    column: random.pickFrom(coordinates),
    operator: random.pickFrom(operators),
    value: isPicked(random, 8) ? random.pickFrom(otherValues) : writeNumber(random),
  };
};

// SQLite puts the constant that a column equals into the other terms of that column, which the support does not. So no
// column has a term beside its equality.
const writeFilter = (random, tree) =>
{
  const comparisons = Array.from({ length: 1 + random.pickBelow(3) }, () => writeComparison(random, tree));
  const isAlone = ({ column }, place) => !comparisons.some((other, i) =>
    i < place && other.column === column && [other.operator, comparisons[place].operator].includes('='));

  return comparisons
    .filter(isAlone)
    .map(({ column, operator, value }) => `${column} ${operator} ${value}`)
    .join(' AND ');
};

const writeWhere = (random, tree) => ` WHERE ${writeFilter(random, tree)}`;

const writeInsert = (random, tree) =>
{
  const clause = random.pickFrom(clauses);
  const count = random.pickFrom([1, 1, 1, 2, MOST_ROWS]);

  return `INSERT${clause} INTO r VALUES ${writeRows(random, tree, count)}`;
};

// The id is left out, or the rowid stands for it, and not every other column has a value.
const writeNamedInsert = (random, { coordinates, auxiliary }) =>
{
  const row = [
    ...(isPicked(random, 2) ? [['rowid', writeId(random)]] : []),
    ...coordinates.map((name, i) => [name, i % 2 === 0 ? '-1' : `${random.pickBelow(1000)}`]),
    ...auxiliary.filter(() => isPicked(random, 2)).map((name) => [name, random.pickFrom(auxiliaryValues)]),
  ];
  const [names, values] = [0, 1].map((i) => row.map((entry) => entry[i]).join(', '));

  return `INSERT${random.pickFrom(clauses)} INTO r(${names}) VALUES (${values})`;
};

// Rows of the table once more, with new ids.
const writeCopy = (random, { coordinates, auxiliary }) =>
{
  const columns = [...coordinates, ...auxiliary].join(', ');

  return `INSERT INTO r(${columns}) SELECT ${columns} FROM r WHERE id < ${random.pickBelow(20)}`;
};

const writeUpdate = (random, tree) =>
{
  const { coordinates, auxiliary } = tree;
  const place = 2 * random.pickBelow(coordinates.length / 2);
  const [low, high] = buildEnds(random);
  const assignments = random.pickFrom([
    () => `${coordinates[place]} = ${low}, ${coordinates[place + 1]} = ${high}`,
    () => `${coordinates[place]} = ${low}, ${coordinates[place + 1]} = ${high}`,
    () => `${coordinates[place]} = -1000`,
    () => `id = ${writeId(random)}`,
    () => `rowid = ${random.pickFrom(['NULL', writeId(random)])}, ${coordinates[place + 1]} = 2000`,
    () => (auxiliary.length > 0 ? `${random.pickFrom(auxiliary)} = ${random.pickFrom(auxiliaryValues)}` : 'id = 3'),
  ])();
  const where = isPicked(random, 2) ? ` WHERE id = ${writeId(random)}` : writeWhere(random, tree);

  return `UPDATE${random.pickFrom(clauses)} r SET ${assignments}${where}`;
};

const writeDelete = (random, tree) =>
{
  return isPicked(random, 30) ? 'DELETE FROM r' : `DELETE FROM r${writeWhere(random, tree)}`;
};

const changeKinds = repeatByWeight([
  [6, writeInsert], [2, writeNamedInsert], [1, writeCopy], [5, writeUpdate], [5, writeDelete],
]);

export const writeChange = (random, tree) => random.pickFrom(changeKinds)(random, tree);

export const writeQuery = (random, tree) =>
{
  const { coordinates, auxiliary } = tree;
  const columns = random.pickFrom([
    () => '*',
    () => 'id',
    () => [...auxiliary, 'rowid', random.pickFrom(coordinates)].join(', '),
  ])();

  return `SELECT ${columns} FROM r${isPicked(random, 8) ? '' : writeWhere(random, tree)}`;
};

// Every row of the table in the order of a scan, and those of its shadow tables, whose bytes are the same as well.
export const TREE_READS =
  'SELECT * FROM r; SELECT * FROM r_node; SELECT * FROM r_parent; SELECT * FROM r_rowid';
