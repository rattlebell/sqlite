import { maybe } from '../random.mjs';

// Pieces of SQL that the statements of several files hold, those of the cases and those made from a seed.

// A call that fails as it runs, with an integer overflow.
export const FAILING = 'abs(-9223372036854775808)';

export const COUNTERS = 'SELECT changes(), total_changes(), last_insert_rowid()';

// Begins a statement that reads the numbers from 1 to count from the column i of n.
export const buildNumbers = (count) =>
{
  return `WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < ${count})`;
};

export const MANY_ROWS = buildNumbers(3000);

// A literal of length characters, a multiple of 5.
export const buildLongText = (length) => `'${'long '.repeat(length / 5)}'`;

// The conditions that writeSide gives for the places from 0, joined by AND or OR.
export const createChain = (count, writeSide, operator) =>
  Array.from({ length: count }, (_, i) => writeSide(i)).join(` ${operator} `);

// An INSERT of rowCount rows. buildRow gives the values of the row at a place, which counts from 0.
export const fillByPlace = (table, rowCount, buildRow) =>
  `INSERT INTO ${table} VALUES ${Array.from({ length: rowCount }, (_, i) => `(${buildRow(i).join(', ')})`).join(', ')}`;

// Literals of each type, many of which equal another one only by an affinity or a collation.
export const typedValues = [
  'NULL', '1', '2', '2.0', '3', "'1'", "'2'", "'a'", "'A'", "'a '", "x'61'", "'10'", '10', "''", '-1',
  '9007199254740993',
];

// An INSERT of as many rows as there are values. Each column goes through the values by a step of its own.
export const fillFrom = (values, table, steps) =>
  fillByPlace(table, values.length, (i) => steps.map((step) => values[(i * step + step) % values.length]));

// Reads the figures of ANALYZE with their rowids.
export const statisticsOf = (database = 'main') => `SELECT rowid, * FROM ${database}.sqlite_stat1`;

// The statements that put these figures in the place of those of ANALYZE, and none for no rows. A row is
// [table, index, stat], whose index is null for the figures of a table alone.
export const writeStatistics = (rows) =>
{
  const inserts = rows.map(([table, index, stat]) =>
    `INSERT INTO sqlite_stat1 VALUES ('${table}', ${index === null ? 'NULL' : `'${index}'`}, '${stat}')`);

  return rows.length === 0 ? [] : ['ANALYZE', 'DELETE FROM sqlite_stat1', ...inserts];
};

// What a statement or a constraint does where a row breaks a constraint.
export const conflictActions = ['ABORT', 'ROLLBACK', 'FAIL', 'IGNORE', 'REPLACE'];

// The statements go on behind the actions that are here more than once.
const pickedActions = [...conflictActions, 'IGNORE', 'REPLACE', 'REPLACE'];

// The conflict clause of a constraint, once in outOf times.
export const writeConflictClause = (random, outOf) =>
{
  return maybe(random, outOf, () => ` ON CONFLICT ${random.pickFrom(pickedActions)}`);
};

// The conflict clause of an INSERT or an UPDATE, once in outOf times.
export const writeAlternative = (random, outOf) =>
{
  return maybe(random, outOf, () => ` OR ${random.pickFrom(pickedActions)}`);
};
