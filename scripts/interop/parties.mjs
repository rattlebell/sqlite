import assert from 'node:assert/strict';

import { expectAnswer, isSqliteBusy } from './bench.mjs';
import { askPackage } from './planner/sessions.mjs';
import { formatRow } from './values.mjs';

// A party is a program with one connection to a database, whatever its commands are. Every party answers the same calls
// with one of the outcomes below, with a value, or with the version it reads, a number that stands for the content of
// the database and is 0 at first: the user_version of the header.
//
// - hold opens a transaction with a lock of begins, and readOn, change, commit, and leave work in the one that is open.
// - read and write are transactions of their own.
// - checkpoint gives the row of PRAGMA wal_checkpoint, and changeMode the journal mode that the database has then.
// - finish ends the program.
// - run takes any statements, of a party that works by SQL.
// - reset makes the connection as new, of the party of the package alone.
// - staleOutcome is what a change answers in a transaction that is behind a commit.

export const BUSY = 'busy';
export const DONE = 'done';

// Another one committed since the transaction began, so that it can read on and never write.
export const STALE = 'stale';

const begins = {
  // BEGIN alone takes no lock before the first read.
  shared: 'BEGIN; SELECT id FROM note WHERE id = 0;',
  reserved: 'BEGIN IMMEDIATE;',
  exclusive: 'BEGIN EXCLUSIVE;',
};

// A party that works by SQL. ask runs statements and gives BUSY, STALE, DONE, or their one row.
const createSqlParty = ({ name, staleOutcome, ask, finish }) =>
{
  const read = () => ask('PRAGMA user_version;');
  const change = (version) => ask(`PRAGMA user_version = ${version};`);

  return {
    name: name,
    staleOutcome: staleOutcome,
    hold: (lock) => ask(begins[lock]),
    readOn: read,
    change: change,
    commit: () => ask('COMMIT;'),
    leave: () => ask('ROLLBACK;'),
    read: read,
    write: change,
    checkpoint: (mode) => ask(`PRAGMA wal_checkpoint(${mode});`),
    changeMode: (mode) => ask(`PRAGMA journal_mode = ${mode};`),
    run: ask,
    finish: finish,
  };
};

export const createSqliteParty = async (bench, databaseName) =>
{
  const sqlite = bench.startSqlite({ databaseName: databaseName });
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

  // The shell shows the primary code alone, and that of SQLITE_BUSY_SNAPSHOT is SQLITE_BUSY.
  return createSqlParty({ name: 'sqlite3', staleOutcome: BUSY, ask: ask, finish: () => sqlite.finish() });
};

const busyCodes = { 5: BUSY, 517: STALE };

export const createConnectionParty = async (bench, databaseName) =>
{
  const connection = bench.startTestProgram('connection');
  await expectAnswer(connection, `open ${databaseName}`, 'ok');

  const ask = async (sql) =>
  {
    const { rows, failure } = await askPackage({ packageProgram: connection }, sql);

    if (failure !== null)
    {
      const { code, message } = failure;
      assert.equal(message, 'database is locked', `the failure of "${sql}"`);
      assert.ok(code in busyCodes, `the code ${code} of the failure of "${sql}"`);

      return busyCodes[code];
    }

    return rows.length === 0 ? DONE : formatRow(rows[0], 'UTF-8');
  };

  const party = createSqlParty({
    name: 'the package',
    staleOutcome: STALE,
    ask: ask,
    finish: () => connection.finish(),
  });

  return { ...party, reset: () => expectAnswer(connection, 'reset', 'ok') };
};

const pagerRefusals = {
  'error the database is locked': BUSY,
  'error another program has committed since the transaction began': STALE,
};

const pagerBegins = { shared: 'begin read', reserved: 'begin reserved', exclusive: 'begin exclusive' };
const formatVersions = { delete: 'rollbackJournal', wal: 'writeAheadLog' };

export const createPagerParty = async (bench, databaseName) =>
{
  const pager = await bench.startPager({ databaseName: databaseName });

  const ask = async (command) =>
  {
    const answer = await pager.ask(command);

    if (answer in pagerRefusals)
    {
      return pagerRefusals[answer];
    }

    assert.match(answer, /^ok\b/u, `the answer of the pager to "${command}"`);

    return answer === 'ok' ? DONE : answer.slice('ok '.length);
  };
  const readOn = async () => /user_version=(-?\d+)/u.exec(await pager.ask('header'))?.[1];
  const leave = () => ask('end');

  // Also in a transaction that only reads so far, as SQL has it.
  const change = async (version) =>
  {
    const begun = await ask('begin reserved');

    return begun === DONE ? ask(`set user_version ${version}`) : begun;
  };

  // The pager goes on reading after a commit, where sqlite3 has no transaction left.
  const commit = async () =>
  {
    const committed = await ask('commit');

    return committed === DONE ? leave() : committed;
  };

  return {
    name: 'the pager',
    staleOutcome: STALE,
    hold: (lock) => ask(pagerBegins[lock]),
    readOn: readOn,
    change: change,
    commit: commit,
    leave: leave,

    read: async () =>
    {
      const begun = await ask('begin read');

      if (begun !== DONE)
      {
        return begun;
      }

      const version = await readOn();
      await leave();

      return version;
    },

    write: async (version) =>
    {
      const changed = await change(version);

      if (changed !== DONE)
      {
        return changed;
      }

      const outcome = await commit();
      await leave();

      return outcome;
    },

    checkpoint: (mode) => ask(`checkpoint ${mode}`),

    changeMode: async (mode) =>
    {
      const converted = await ask(`convert_to ${formatVersions[mode]}`);

      return converted === DONE ? mode : converted;
    },

    finish: () => pager.finish(),
  };
};

// A party that does each call of itself also with partner, a party of sqlite3 on a file of its own, and holds the first
// to the second in what it answers. expectSameFiles does so behind each call for what both left.
export const createHeldParty = (party, partner, expectSameFiles) =>
{
  const { name, staleOutcome, ...calls } = party;

  const callBoth = (call) => async (...operands) =>
  {
    const outcome = await party[call](...operands);
    const partnerOutcome = await partner[call](...operands);
    const what = `${name} against sqlite3 in ${call}(${operands.join(', ')})`;
    assert.equal(outcome === staleOutcome ? partner.staleOutcome : outcome, partnerOutcome, what);
    await expectSameFiles(`behind ${what}`);

    return outcome;
  };

  return {
    name: name,
    staleOutcome: staleOutcome,
    ...Object.fromEntries(Object.keys(calls).map((call) => [call, callBoth(call)])),
  };
};

export const expectOutcome = async (outcome, expected, what) =>
{
  assert.equal(await outcome, expected, what);
};

// The two ways in which a party of the package and one of sqlite3 meet: the names of the one that holds something and
// of the other one, and the parties in that order, out of a list with that of the package first.
const buildSides = (packageParty) =>
{
  return [
    { holder: packageParty, other: 'sqlite3', toHolderFirst: (parties) => parties },
    { holder: 'sqlite3', other: packageParty, toHolderFirst: (parties) => parties.toReversed() },
  ];
};

// A case for each check and for each side that is the holder. checks has them by the words that the name of a case has
// for what the holder does, and packageParty is how the names call the party of the package. run(bench, check,
// toHolderFirst) starts the parties and hands them to the check, the holder first.
export const createSideCases = ({ subject, packageParty, mode = '', checks, run }) =>
{
  const sides = buildSides(packageParty);

  return Object.entries(checks).flatMap(([what, check]) => sides.map(({ holder, other, toHolderFirst }) => ({
    name: `${subject}: ${holder} ${what} beside ${other}${mode}`,
    run: (bench) => run(bench, check, toHolderFirst),
  })));
};
