import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { expectAnswer, isSqliteBusy } from './bench.mjs';
import { createWalNotes } from './logs.mjs';
import { createNotes, expectNotes, OLD_TEXT } from './notes.mjs';

// Two parties over one file with notes, one of them sqlite3, and what each lock of the one lets the other do.
//
// Every party answers the same calls with BUSY, with DONE, or with the version they read, a number that stands for the
// content of the database and is 0 at first. hold opens a transaction with that lock, read and write are transactions
// of their own, and readOn, change, commit, and leave work in the one that hold opened.

export const BUSY = 'busy';
export const DONE = 'done';

const WAL_PAGE_SIZE = 1024;

const begins = {
  // BEGIN alone takes no lock before the first read.
  shared: 'BEGIN; SELECT id FROM note WHERE id = 0;',
  reserved: 'BEGIN IMMEDIATE;',
  exclusive: 'BEGIN EXCLUSIVE;',
};

// A party that works by SQL. ask runs statements and gives BUSY, DONE, or their one value. The version is what the
// query versionQuery gives and what the statement of writeVersion(version) changes.
export const createSqlParty = ({ name, ask, finish, versionQuery, writeVersion }) =>
{
  const read = () => ask(versionQuery);
  const change = (version) => ask(writeVersion(version));

  return {
    name: name,
    hold: (lock) => ask(begins[lock]),
    readOn: read,
    change: change,
    commit: () => ask('COMMIT;'),
    leave: () => ask('ROLLBACK;'),
    read: read,
    write: change,
    finish: finish,
  };
};

const createSqliteParty = async (bench, versionSql) =>
{
  const sqlite = bench.startSqlite();
  // sqlite3 reads the file as it starts, under a shared lock that would refuse the other party an exclusive one.
  await expectAnswer(sqlite, '', '');

  const ask = async (sql) =>
  {
    const answer = await sqlite.ask(sql);

    if (isSqliteBusy(answer))
    {
      return BUSY;
    }

    if (/\berror\b/iu.test(answer))
    {
      throw new Error(`sqlite3 failed at "${sql}": ${answer}`);
    }

    return answer === '' ? DONE : answer;
  };

  return createSqlParty({ ...versionSql, name: 'sqlite3', ask: ask, finish: () => sqlite.finish() });
};

const expectOutcome = async (outcome, expected, what) =>
{
  assert.equal(await outcome, expected, what);
};

const commitHeldChange = async (holder, other) =>
{
  await expectOutcome(holder.commit(), DONE, `the commit of ${holder.name}`);
  await expectOutcome(other.read(), '1', `what ${other.name} reads after the commit`);
};

// What section 3 of lockingv3.html says each lock lets another program do.
const lockChecks = {
  shared: async (holder, other) =>
  {
    await expectOutcome(holder.hold('shared'), DONE, `the shared lock of ${holder.name}`);
    await expectOutcome(other.read(), '0', `a read of ${other.name}`);
    await expectOutcome(other.write(1), BUSY, `a write of ${other.name}`);
    await expectOutcome(holder.readOn(), '0', `what ${holder.name} reads on`);
    await expectOutcome(holder.leave(), DONE, `the release of ${holder.name}`);
  },

  reserved: async (holder, other) =>
  {
    await expectOutcome(holder.hold('reserved'), DONE, `the reserved lock of ${holder.name}`);
    await expectOutcome(holder.change(1), DONE, `the change of ${holder.name}`);
    await expectOutcome(other.read(), '0', `a read of ${other.name}`);
    await expectOutcome(other.write(2), BUSY, `a write of ${other.name}`);
    await commitHeldChange(holder, other);
  },

  // A writer whose commit meets a reader keeps the pending lock, which lets that reader end and no new one begin.
  pending: async (holder, other) =>
  {
    await expectOutcome(other.hold('shared'), DONE, `the shared lock of ${other.name}`);
    await expectOutcome(holder.hold('reserved'), DONE, `the reserved lock of ${holder.name}`);
    await expectOutcome(holder.change(1), DONE, `the change of ${holder.name}`);
    await expectOutcome(holder.commit(), BUSY, `the commit of ${holder.name} beside a reader`);
    await expectOutcome(other.readOn(), '0', `what ${other.name} reads on`);
    await expectOutcome(other.leave(), DONE, `the release of ${other.name}`);
    await expectOutcome(other.read(), BUSY, `a new read of ${other.name}`);
    await expectOutcome(other.write(2), BUSY, `a write of ${other.name}`);
    await commitHeldChange(holder, other);
  },

  exclusive: async (holder, other) =>
  {
    await expectOutcome(holder.hold('exclusive'), DONE, `the exclusive lock of ${holder.name}`);
    await expectOutcome(holder.change(1), DONE, `the change of ${holder.name}`);
    await expectOutcome(other.read(), BUSY, `a read of ${other.name}`);
    await expectOutcome(other.write(2), BUSY, `a write of ${other.name}`);
    await commitHeldChange(holder, other);
  },
};

const checkLock = async (lock, holder, other) =>
{
  await lockChecks[lock](holder, other);

  await expectOutcome(other.write(3), DONE, `a write of ${other.name} after the release`);
  await expectOutcome(holder.read(), '3', `what ${holder.name} reads after that`);
  await expectOutcome(holder.write(4), DONE, `a write of ${holder.name} after the release`);
  await expectOutcome(other.read(), '4', `what ${other.name} reads after that`);
};

const expectKeptOut = async (holder, other, when) =>
{
  await expectOutcome(other.read(), BUSY, `a read of ${other.name} ${when} of ${holder.name}`);
  await expectOutcome(other.write(9), BUSY, `a write of ${other.name} ${when} of ${holder.name}`);
};

// In WAL mode the package needs the database for itself, and sqlite3 a shared lock, each from its first transaction
// until its end.
const checkWalLock = async (bench, holder, other) =>
{
  await expectOutcome(holder.read(), '0', `a read of ${holder.name}`);
  await expectKeptOut(holder, other, 'behind a read');
  await expectOutcome(holder.hold('shared'), DONE, `a transaction of ${holder.name} that reads`);
  await expectKeptOut(holder, other, 'beside a read');
  await expectOutcome(holder.leave(), DONE, `the end of the read of ${holder.name}`);
  await expectOutcome(holder.hold('reserved'), DONE, `a transaction of ${holder.name} that writes`);
  await expectOutcome(holder.change(1), DONE, `the change of ${holder.name}`);
  await expectKeptOut(holder, other, 'beside a write');
  await expectOutcome(holder.commit(), DONE, `the commit of ${holder.name}`);
  await expectKeptOut(holder, other, 'behind a commit');

  // sqlite3 leaves the log where another program still holds a lock, so a refused package has none.
  await holder.finish();
  assert.ok(!existsSync(bench.walPath), `the log is gone behind ${holder.name}`);
  await expectOutcome(other.read(), '1', `what ${other.name} reads after the end`);
  await expectOutcome(other.write(2), DONE, `a write of ${other.name} after the end`);
  await other.finish();
  assert.ok(!existsSync(bench.walPath), `the log is gone behind ${other.name}`);
  await expectNotes(bench.startSqlite(), OLD_TEXT);
};

// A case for each lock that either party holds, over notes. packageParty is how the names of the cases call the party
// of the package, which createPackageParty(bench) starts once the notes are there. versionSql has the versionQuery and
// the writeVersion of createSqlParty for sqlite3.
export const createLockCases = ({ subject, packageParty, createPackageParty, versionSql }) =>
{
  const startParties = async (bench) => [
    await createPackageParty(bench),
    await createSqliteParty(bench, versionSql),
  ];
  const sides = [
    { holder: packageParty, other: 'sqlite3', toHolderFirst: (parties) => parties },
    { holder: 'sqlite3', other: packageParty, toHolderFirst: (parties) => parties.toReversed() },
  ];

  return [
    ...Object.keys(lockChecks).flatMap((lock) => sides.map(({ holder, other, toHolderFirst }) => ({
      name: `${subject}: ${holder} holds ${lock} beside ${other}`,
      run: async (bench) =>
      {
        await createNotes(bench.startSqlite());
        await checkLock(lock, ...toHolderFirst(await startParties(bench)));
      },
    }))),
    ...sides.map(({ holder, other, toHolderFirst }) => ({
      name: `${subject}: ${holder} keeps ${other} out in WAL mode`,
      run: async (bench) =>
      {
        await createWalNotes(bench, WAL_PAGE_SIZE);
        await checkWalLock(bench, ...toHolderFirst(await startParties(bench)));
      },
    })),
  ];
};
