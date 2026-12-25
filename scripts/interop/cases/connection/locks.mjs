import assert from 'node:assert/strict';

import { expectAnswer } from '../../bench.mjs';
import { BUSY, createLockCases, createSqlParty, DONE } from '../../locks.mjs';
import { compareBehindLocks } from '../../planner/locks.mjs';
import { askPackage, SQLITE_DATABASE } from '../../planner/sessions.mjs';

// Two connections over one file, one of sqlite3 and one of the package, which refuse each other with the same code and
// the same message.

const SQLITE_BUSY = '5';

// The version of the parties is the one row of a table, since the package has no PRAGMA user_version yet.
const versionSql = {
  versionQuery: 'SELECT value FROM version;',
  writeVersion: (version) => `UPDATE version SET value = ${version};`,
};

const createConnectionParty = async (bench) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, 'CREATE TABLE version(value); INSERT INTO version VALUES (0);', '');
  await sqlite.finish();
  const connection = bench.startTestProgram('connection');
  await expectAnswer(connection, `open ${SQLITE_DATABASE}`, 'ok');

  const ask = async (sql) =>
  {
    const { rows, failure } = await askPackage({ packageProgram: connection }, sql);

    if (failure !== null)
    {
      const { code, message } = failure;
      assert.deepEqual([code, message], [SQLITE_BUSY, 'database is locked'], `the failure of "${sql}"`);

      return BUSY;
    }

    return rows.length === 0 ? DONE : rows[0].slice('i:'.length);
  };

  return createSqlParty({ ...versionSql, name: 'the package', ask: ask, finish: () => connection.finish() });
};

export const connectionLockCases = [
  ...createLockCases({
    subject: 'connection',
    packageParty: 'the package',
    createPackageParty: createConnectionParty,
    versionSql: versionSql,
  }),
  {
    name: 'connection: a lock of sqlite3 is busy until it is gone',
    run: (bench) => compareBehindLocks(bench, 'connection'),
  },
];
