import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { expectAnswer, expectPagerPages, loadFilePages } from '../bench.mjs';
import { createWalNotes } from '../logs.mjs';
import { createNotes, expectNotes, NEW_TEXT, OLD_TEXT, replaceText } from '../notes.mjs';

const PAGE_SIZE = 1024;
const BUSY = 'busy';
const DONE = 'done';

// Both parties below answer the same calls with BUSY, with DONE, or with the user_version they read, which stands for
// the content of the database. hold opens a transaction with that lock, read and write are transactions of their own,
// and readOn, change, commit, and leave work in the one that hold opened.

const createPagerParty = async (bench) =>
{
  const pager = await bench.startPager();
  const ask = async (command) =>
  {
    const answer = await pager.ask(command);

    if (answer === 'error the database is locked')
    {
      return BUSY;
    }

    assert.match(answer, /^ok\b/u, `the answer of the pager to "${command}"`);

    return DONE;
  };
  const readOn = async () =>
  {
    return /user_version=(-?\d+)/u.exec(await pager.ask('header'))?.[1];
  };
  const change = (version) => ask(`set user_version ${version}`);
  const leave = () => ask('end');
  // The pager goes on reading after a commit, where sqlite3 has no transaction left.
  const commit = async () => ((await ask('commit')) === BUSY ? BUSY : await leave());
  const begins = { shared: 'begin read', reserved: 'begin reserved', exclusive: 'begin exclusive' };

  return {
    name: 'the pager',
    hold: (lock) => ask(begins[lock]),
    readOn: readOn,
    change: change,
    commit: commit,
    leave: leave,

    read: async () =>
    {
      if ((await ask('begin read')) === BUSY)
      {
        return BUSY;
      }

      const version = await readOn();
      await leave();

      return version;
    },

    write: async (version) =>
    {
      if ((await ask('begin reserved')) === BUSY)
      {
        return BUSY;
      }

      await change(version);
      const outcome = await commit();
      await leave();

      return outcome;
    },

    finish: () => pager.finish(),
  };
};

const createSqliteParty = (bench) =>
{
  const sqlite = bench.startSqlite();
  const ask = async (sql) =>
  {
    const answer = await sqlite.ask(sql);

    if (/\berror near line \d+: database is locked(?: \(5\))?$/iu.test(answer))
    {
      return BUSY;
    }

    if (/\berror\b/iu.test(answer))
    {
      throw new Error(`sqlite3 failed at "${sql}": ${answer}`);
    }

    return answer === '' ? DONE : answer;
  };
  const read = () => ask('PRAGMA user_version;');
  const change = (version) => ask(`PRAGMA user_version = ${version};`);
  const begins = {
    // BEGIN alone takes no lock before the first read.
    shared: 'BEGIN; SELECT id FROM note WHERE id = 0;',
    reserved: 'BEGIN IMMEDIATE;',
    exclusive: 'BEGIN EXCLUSIVE;',
  };

  return {
    name: 'sqlite3',
    hold: (lock) => ask(begins[lock]),
    readOn: read,
    change: change,
    commit: () => ask('COMMIT;'),
    leave: () => ask('ROLLBACK;'),
    read: read,
    write: change,
    finish: () => sqlite.finish(),
  };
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

const checkLock = async (bench, lock, isHeldByPager) =>
{
  await createNotes(bench.startSqlite());
  const pager = await createPagerParty(bench);
  const sqlite = createSqliteParty(bench);
  const [holder, other] = isHeldByPager ? [pager, sqlite] : [sqlite, pager];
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

// In WAL mode the pager needs the database for itself, and sqlite3 a shared lock, each from its first transaction until
// its end.
const checkWalLock = async (bench, isHeldByPager) =>
{
  await createWalNotes(bench, PAGE_SIZE);
  const pager = await createPagerParty(bench);
  const sqlite = createSqliteParty(bench);
  const [holder, other] = isHeldByPager ? [pager, sqlite] : [sqlite, pager];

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

  // sqlite3 leaves the log where another program still holds a lock, so this also shows that a refused pager has none.
  await holder.finish();
  assert.ok(!existsSync(bench.walPath), `the log is gone behind ${holder.name}`);
  await expectOutcome(other.read(), '1', `what ${other.name} reads after the end`);
  await expectOutcome(other.write(2), DONE, `a write of ${other.name} after the end`);
  await other.finish();
  assert.ok(!existsSync(bench.walPath), `the log is gone behind ${other.name}`);
  await expectNotes(bench.startSqlite(), OLD_TEXT);
};

// Both programs keep pages in memory between their transactions, and have to see that these are old.
const checkSeenCommits = async (bench) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, `PRAGMA page_size = ${PAGE_SIZE};`, '');
  await createNotes(sqlite);
  const pager = await bench.startPager();
  await expectAnswer(pager, 'begin read', 'ok');
  await expectPagerPages(pager, await loadFilePages(bench, PAGE_SIZE));
  await expectAnswer(pager, 'end', 'ok');

  await expectAnswer(sqlite, `UPDATE note SET body = '${NEW_TEXT}' || substr(body, 5);`, '');
  await expectAnswer(pager, 'begin reserved', 'ok');
  await expectPagerPages(pager, await loadFilePages(bench, PAGE_SIZE));

  await expectNotes(sqlite, NEW_TEXT);
  await replaceText({ bench: bench, pager: pager, pageSize: PAGE_SIZE, oldText: NEW_TEXT, newText: OLD_TEXT });
  await expectAnswer(pager, 'commit', 'ok');
  await expectAnswer(pager, 'end', 'ok');
  await expectNotes(sqlite, OLD_TEXT);
};

export const lockCases = [
  ...Object.keys(lockChecks).flatMap((lock) => [
    { name: `locks: the pager holds ${lock} beside sqlite3`, run: (bench) => checkLock(bench, lock, true) },
    { name: `locks: sqlite3 holds ${lock} beside the pager`, run: (bench) => checkLock(bench, lock, false) },
  ]),
  { name: 'locks: the pager keeps sqlite3 out in WAL mode', run: (bench) => checkWalLock(bench, true) },
  { name: 'locks: sqlite3 keeps the pager out in WAL mode', run: (bench) => checkWalLock(bench, false) },
  { name: 'locks: each program sees the pages the other committed', run: checkSeenCommits },
];
