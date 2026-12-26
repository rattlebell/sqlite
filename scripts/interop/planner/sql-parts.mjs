import { maybe } from '../random.mjs';

// Pieces of SQL that the statements of several files hold, those of the cases and those made from a seed.

// A call that fails as it runs, with an integer overflow.
export const FAILING = 'abs(-9223372036854775808)';

// Begins a statement that reads the numbers from 1 to 3000 from n.
export const MANY_ROWS = 'WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < 3000)';

// A literal of length characters, a multiple of 5.
export const buildLongText = (length) => `'${'long '.repeat(length / 5)}'`;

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
