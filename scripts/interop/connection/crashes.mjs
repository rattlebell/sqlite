import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';

import { expectAnswer, expectHalfWritten, expectText, loadFile, loadFileSize } from '../bench.mjs';
import { expectNoDifferences } from '../differences.mjs';
import { findDatabaseDifferences, findFileDifferences, loadDatabaseQueries } from '../planner/databases.mjs';
import {
  askPackage, askSqlite, compareStatement, openSession, openSessionFiles, openSqliteFile, PACKAGE_DATABASE,
  SQLITE_DATABASE, startDatabase,
} from '../planner/sessions.mjs';
import { buildNumbers } from '../planner/sql-parts.mjs';

// A program that is killed within a transaction or a VACUUM, and what sqlite3 and the package find behind it, each in a
// copy of the files as they were left.

// Small enough that a transaction writes pages before its commit.
const CACHED_PAGES = 4;

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
  'CREATE INDEX i ON t(b)',
  'CREATE TABLE keyed(a PRIMARY KEY, b) WITHOUT ROWID',
  `${buildNumbers(400)} INSERT INTO t SELECT i, i * 7919 % 401, 'text ' || i || hex(zeroblob(400)) FROM n`,
  `${buildNumbers(400)} INSERT INTO keyed SELECT 'key ' || i, i FROM n`,
];

// These stay, and each of the ones behind them goes with the program. They free pages, take new ones, and change the
// schema.
const committed = [
  'BEGIN',
  'UPDATE t SET b = b + 1000 WHERE a <= 200',
  "INSERT INTO keyed VALUES ('committed', 1)",
  'CREATE TABLE new(a UNIQUE)',
  "INSERT INTO new VALUES ('committed')",
  'COMMIT',
];

const lost = [
  'BEGIN',
  "UPDATE t SET b = -b, c = 'lost'",
  'DELETE FROM t WHERE a % 3 = 0',
  "INSERT INTO t(b, c) SELECT b, c || a FROM t",
  'DROP TABLE new',
  'ALTER TABLE keyed ADD COLUMN lost DEFAULT 5',
  'CREATE TABLE copy AS SELECT * FROM t',
  'SAVEPOINT s',
  'DELETE FROM keyed',
];

const startPackageVictim = async (bench, { pageSize }) =>
{
  const program = bench.startTestProgram('connection');
  await expectAnswer(program, `open ${SQLITE_DATABASE} ${CACHED_PAGES * pageSize}`, 'ok');

  return {
    program: program,
    run: async (statement) =>
    {
      const answer = await askPackage({ packageProgram: program }, statement);
      assert.deepEqual(answer, { rows: [], failure: null }, statement);
    },
  };
};

const startSqliteVictim = async (bench) =>
{
  const program = bench.startSqlite();
  await expectAnswer(program, `PRAGMA cache_size = ${CACHED_PAGES};`, '');

  return { program: program, run: (statement) => expectAnswer(program, `${statement};`, '') };
};

export const victims = [
  { name: 'the package', start: startPackageVictim },
  { name: 'sqlite3', start: startSqliteVictim },
];

// The rows of every query, one line for each, as sqlite3 reads them.
const askForRows = async (session, queries) =>
{
  const lines = [];

  for (const query of queries)
  {
    const { rows, failure } = await askSqlite(session, query);
    assert.equal(failure, null, query);
    lines.push([query, ...rows].join(';'));
  }

  return lines.join('\n');
};

const loadRows = async (session) => askForRows(session, await loadDatabaseQueries(session, 'main'));

// The rows of the tables without those of the schema, whose places and roots a VACUUM changes, and so their order.
const loadTableRows = async (session) =>
{
  const [, ...queries] = await loadDatabaseQueries(session, 'main');

  return askForRows(session, queries.toSorted());
};

// What load finds in the database as sqlite3 reads it now, also beside a victim, and leaves again.
const loadCommitted = async (session, load) =>
{
  await openSqliteFile(session.sqlite, SQLITE_DATABASE);
  const rows = await load(session);
  await openSqliteFile(session.sqlite, ':memory:');

  return rows;
};

// Has both programs read and write what the victim left, each in a copy of the files. rowsBefore is what load found
// before.
const expectRecovery = async (session, load, rowsBefore) =>
{
  await expectAnswer(session.packageProgram, 'open -', 'ok');
  await session.bench.copyDatabase(PACKAGE_DATABASE);
  await openSessionFiles(session);
  expectText(await load(session), rowsBefore, 'the rows behind the kill');
  expectNoDifferences(await findDatabaseDifferences(session, 'main'));

  // Both go on with what they recovered, and leave whole files.
  const { differences } = await compareStatement(session, 'DELETE FROM t WHERE a > 100');
  expectNoDifferences([...differences, ...(await findDatabaseDifferences(session, 'main'))]);
  await openSessionFiles(session, { sqliteFile: ':memory:', packageFile: '-' });
  expectNoDifferences(await findFileDifferences(session));
};

// With isWatched, which needs WAL mode, a sqlite3 has the database open all along and reads on. Else the victim is the
// only one, so that the next one finds what the kill left and has to recover it.
export const checkCrash = async (bench, { victim, isWalMode, isWatched, layout }) =>
{
  const session = await openSession(bench, 'connection');
  await startDatabase(session, { ...layout, isWalMode: isWalMode, setup: setup });
  await openSqliteFile(session.sqlite, ':memory:');

  const { program, run } = await victim.start(bench, layout);

  for (const statement of committed)
  {
    await run(statement);
  }

  const rowsBefore = await loadCommitted(session, loadRows);
  const fileBefore = await loadFile(bench.databasePath);
  const logSizeBefore = await loadFileSize(bench.walPath);

  if (isWatched)
  {
    await openSqliteFile(session.sqlite, SQLITE_DATABASE);
  }

  for (const statement of lost)
  {
    await run(statement);
  }

  if (isWatched)
  {
    expectText(await loadRows(session), rowsBefore, 'the rows beside the transaction');
  }

  await program.kill();

  if (isWatched)
  {
    expectText(await loadRows(session), rowsBefore, 'the rows that the one beside the victim reads on');
  }

  if (isWalMode)
  {
    // The file stays as it was here, so the log has to show that the transaction wrote.
    assert.ok((await loadFileSize(bench.walPath)) > logSizeBefore, 'the log grew within the transaction');
  }
  else
  {
    await expectHalfWritten(bench, fileBefore);
  }

  await expectRecovery(session, loadRows, rowsBefore);
};

// Enough pages that a VACUUM takes much longer than a look at the size of a file.
const vacuumSetup = [
  ...setup,
  `${buildNumbers(3000)} INSERT INTO t(b, c) SELECT i, hex(zeroblob(400)) || i FROM n`,
  'DELETE FROM t WHERE a % 7 = 0',
];

const MOST_ATTEMPTS = 20;

// Runs a VACUUM and kills its program once the file at path has more than size bytes: whether the VACUUM was still
// going on then.
const killWithinVacuum = async ({ program, run }, { path, size }) =>
{
  let ending = null;
  const ended = run('VACUUM').then(
    () =>
    {
      ending = { failure: null };
    },
    (error) =>
    {
      ending = { failure: error };
    },
  );

  while (ending === null && (await loadFileSize(path)) <= size)
  {
    await setImmediate();
  }

  // The program that is killed gives no answer, and only a failure from before is one of the VACUUM.
  const endingBeforeKill = ending;
  await program.kill();
  await ended;

  if (endingBeforeKill !== null && endingBeforeKill.failure !== null)
  {
    throw endingBeforeKill.failure;
  }

  return endingBeforeKill === null;
};

// The victim is killed within a VACUUM, once its journal or its log grew by writtenShare of the pages of the file.
// pragmas are statements that ask for another form of the file before.
export const checkVacuumCrash = async (bench, { victim, isWalMode, layout, writtenShare, pragmas }) =>
{
  const session = await openSession(bench, 'connection');
  await startDatabase(session, { ...layout, isWalMode: isWalMode, setup: vacuumSetup });
  await openSqliteFile(session.sqlite, ':memory:');
  const rowsBefore = await loadCommitted(session, loadTableRows);
  const path = isWalMode ? bench.walPath : bench.journalPath;
  const writtenSize = Math.floor((await loadFileSize(bench.databasePath)) * writtenShare);
  let isKilledWithin = false;

  // One that was over before the kill left the same rows, so the next one begins as this one did.
  for (let i = 0; i < MOST_ATTEMPTS && !isKilledWithin; i += 1)
  {
    const started = await victim.start(bench, layout);

    for (const pragma of pragmas)
    {
      await started.run(pragma);
    }

    const sizeBefore = isWalMode ? await loadFileSize(path) : 0;
    isKilledWithin = await killWithinVacuum(started, { path: path, size: sizeBefore + writtenSize });
  }

  assert.ok(isKilledWithin, `a VACUUM was killed before its end in ${MOST_ATTEMPTS} attempts`);
  await expectRecovery(session, loadTableRows, rowsBefore);
};
