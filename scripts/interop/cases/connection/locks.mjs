import assert from 'node:assert/strict';

import { expectAnswer } from '../../bench.mjs';
import { BUSY, createLockCases, createSqlParty, DONE } from '../../locks.mjs';
import { compareBehindLocks } from '../../planner/locks.mjs';
import { askPackage, SQLITE_DATABASE } from '../../planner/sessions.mjs';

// Two connections over one file, one of sqlite3 and one of the package, which refuse each other with the same code and
// the same message.

const SQLITE_BUSY = '5';

const createConnectionParty = async (bench) =>
{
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

  return createSqlParty({ name: 'the package', ask: ask, finish: () => connection.finish() });
};

export const connectionLockCases = [
  ...createLockCases({
    subject: 'connection',
    packageParty: 'the package',
    createPackageParty: createConnectionParty,
  }),
  {
    name: 'connection: a lock of sqlite3 is busy until it is gone',
    run: (bench) => compareBehindLocks(bench, 'connection'),
  },
];
