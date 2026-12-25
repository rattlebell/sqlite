import assert from 'node:assert/strict';

import { askForValue, expectAnswer } from '../../bench.mjs';
import { BUSY, createLockCases, createSqliteParty, createSqlParty, DONE } from '../../locks.mjs';
import { createWalNotes } from '../../logs.mjs';
import { createNotes } from '../../notes.mjs';
import { decodeHex, statementToHex } from '../../syntax/questions.mjs';
import { compareBehindLocks } from '../planner/locks.mjs';

// Two connections over one file, one of sqlite3 and one of the package, which refuse each other with the same code and
// the same message.

const PAGE_SIZE = 1024;
const SQLITE_BUSY = '5';

// The version of the parties is the one row of a table, since the package has no PRAGMA user_version yet.
const versionSql = {
  readsVersion: 'SELECT value FROM version;',
  writeVersion: (version) => `UPDATE version SET value = ${version};`,
};

const createConnectionParty = async (bench) =>
{
  const connection = bench.startTestProgram('connection');
  await expectAnswer(connection, 'open test.db', 'ok');

  const ask = async (sql) =>
  {
    const answer = await askForValue(connection, `run ${statementToHex(sql)}`);
    const [, rows, ...failure] = answer.split(' ');

    if (failure.length > 0)
    {
      const [, , , code, message] = failure;
      assert.deepEqual([code, decodeHex(message)], [SQLITE_BUSY, 'database is locked'], `the failure of "${sql}"`);

      return BUSY;
    }

    return rows === '' ? DONE : rows.slice('i:'.length);
  };

  return createSqlParty({ ...versionSql, name: 'the package', ask: ask, finish: () => connection.finish() });
};

const createParties = async (bench, isWalMode) =>
{
  await (isWalMode ? createWalNotes(bench, PAGE_SIZE) : createNotes(bench.startSqlite()));
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, 'CREATE TABLE version(value); INSERT INTO version VALUES (0);', '');
  await sqlite.finish();

  return [await createConnectionParty(bench), createSqliteParty(bench, versionSql)];
};

export const connectionLockCases = [
  ...createLockCases({ subject: 'connection', packageParty: 'the package', createParties: createParties }),
  {
    name: 'connection: a lock of sqlite3 is busy until it is gone',
    run: (bench) => compareBehindLocks(bench, 'connection'),
  },
];
