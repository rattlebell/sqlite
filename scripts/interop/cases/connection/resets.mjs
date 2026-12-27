import { DATABASE_NAME, expectAnswer } from '../../bench.mjs';
import { createWalNotes } from '../../logs.mjs';
import { createNotes, expectNotes, OLD_TEXT } from '../../notes.mjs';
import { BUSY, createConnectionParty, createSqliteParty, DONE, expectOutcome } from '../../parties.mjs';

// A connection of the package that a user left with a lock, and sqlite3 as another process, which writes right behind
// the reset of that connection.

const PAGE_SIZE = 4096;

const createDatabases = {
  'a rollback journal': (bench) => createNotes(bench.startSqlite()),
  'WAL mode': (bench) => createWalNotes(bench, PAGE_SIZE),
};

// Each takes the lock. Behind the reset the version of the database is again the 1 of the write before it.
const locksLeftOpen = {
  'a transaction': async (party) =>
  {
    await expectOutcome(party.hold('exclusive'), DONE, 'the transaction');
    await expectOutcome(party.change(5), DONE, 'the change within it');
  },

  'a savepoint': async (party) =>
  {
    await expectOutcome(party.ask('SAVEPOINT one;'), DONE, 'the savepoint');
    await expectOutcome(party.change(5), DONE, 'the change within it');
  },

  'locking_mode = exclusive': async (party) =>
  {
    await expectOutcome(party.ask('PRAGMA locking_mode = EXCLUSIVE;'), 'exclusive', 'the locking mode');
    await expectOutcome(party.write(1), DONE, 'the write that takes the lock');
  },
};

const checkReset = async (bench, { createDatabase, leaveLock }) =>
{
  await createDatabase(bench);
  const party = await createConnectionParty(bench, DATABASE_NAME);
  await expectOutcome(party.write(1), DONE, 'the first write of the package');
  await leaveLock(party);

  // It starts only here, because an open log of its own would refuse the package the exclusive lock.
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, '.timeout 0', '');
  const other = await createSqliteParty(bench, DATABASE_NAME);
  await expectOutcome(other.write(2), BUSY, 'a write of sqlite3 before the reset');

  await party.reset();
  await expectOutcome(other.read(), '1', 'what sqlite3 reads right behind the reset');
  await expectOutcome(other.write(2), DONE, 'a write of sqlite3 right behind the reset');
  await expectOutcome(party.read(), '2', 'what the package reads then');
  await expectOutcome(party.write(3), DONE, 'a write of the package');
  await expectOutcome(other.read(), '3', 'what sqlite3 reads at the end');
  await expectNotes(sqlite, OLD_TEXT);
};

export const connectionResetCases = Object.entries(createDatabases).flatMap(([mode, createDatabase]) =>
  Object.entries(locksLeftOpen).map(([lock, leaveLock]) => ({
    name: `connection: a reset gives up ${lock} that was left open, with ${mode}`,
    run: (bench) => checkReset(bench, { createDatabase: createDatabase, leaveLock: leaveLock }),
  })));
