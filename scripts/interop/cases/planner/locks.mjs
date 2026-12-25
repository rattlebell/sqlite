import { expectAnswer } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { findDamage, findDifferences, openSession, startDatabase } from '../../planner/sessions.mjs';
import { statisticsOf } from '../../planner/sql-parts.mjs';

// Statements that meet the lock of another connection, and once more behind it. The other one is a sqlite3 that has
// both databases open and holds the same lock on each.

const setup = ['CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE)', 'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3)'];

// The cases of the commands connection run it too.
export const compareBehindLocks = async (bench, commandSet) =>
{
  const session = await openSession(bench, commandSet);
  await startDatabase(session, { setup: setup });
  const holder = bench.startSqlite();
  await expectAnswer(holder, ".open test.db\nATTACH 'package.db' AS package;", '');
  const differences = [];

  const compareAll = async (statements) =>
  {
    differences.push(...(await findDifferences(session, statements)));
  };

  // BEGIN IMMEDIATE takes the lock of every database that is attached.
  await expectAnswer(holder, 'BEGIN IMMEDIATE;', '');
  const changes = ['INSERT INTO t VALUES (4, 4)', 'UPDATE t SET b = b + 10', 'DELETE FROM t', 'ANALYZE'];
  await compareAll([...changes, 'BEGIN IMMEDIATE', 'SELECT * FROM t', ...changes]);
  await expectAnswer(holder, 'COMMIT;', '');
  await compareAll(['INSERT INTO t VALUES (4, 4)', 'SELECT * FROM t']);

  // A reader lets the others change pages in memory, but not commit them.
  await compareAll(['BEGIN IMMEDIATE', 'DELETE FROM t WHERE b > 2']);
  await expectAnswer(holder, 'BEGIN; SELECT count(*) FROM main.t; SELECT count(*) FROM package.t;', '4\n4');
  await compareAll(['COMMIT', 'COMMIT', 'INSERT INTO t VALUES (5, 5)', 'SELECT * FROM t']);
  await expectAnswer(holder, 'COMMIT;', '');
  await compareAll(['COMMIT', 'SELECT * FROM t']);

  // Behind a reader ANALYZE writes its rows, but cannot commit them.
  await expectAnswer(holder, 'BEGIN; SELECT count(*) FROM main.t; SELECT count(*) FROM package.t;', '3\n3');
  await compareAll(['ANALYZE', statisticsOf()]);
  await expectAnswer(holder, 'COMMIT;', '');
  await compareAll(['ANALYZE', statisticsOf()]);

  expectNoDifferences([...differences, ...(await findDamage(session))]);
};

export const plannerLockCases = [
  {
    name: 'planner: a lock of sqlite3 is busy until it is gone',
    run: (bench) => compareBehindLocks(bench, 'planner'),
  },
];
