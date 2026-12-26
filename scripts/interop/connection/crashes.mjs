import assert from 'node:assert/strict';

import { expectAnswer, expectHalfWritten, expectText, loadFile, loadFileSize } from '../bench.mjs';
import { expectNoDifferences } from '../differences.mjs';
import { findDatabaseDifferences, findFileDifferences, loadDatabaseQueries } from '../planner/databases.mjs';
import {
  askPackage, askSqlite, compareStatement, openSession, openSessionFiles, openSqliteFile, PACKAGE_DATABASE,
  SQLITE_DATABASE, startDatabase,
} from '../planner/sessions.mjs';
import { buildNumbers } from '../planner/sql-parts.mjs';

// A program that is killed within a transaction, and what sqlite3 and the package find behind it, each in a copy of the
// files as they were left.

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

// The rows of every table, one line for each query, as sqlite3 reads them.
const loadRows = async (session) =>
{
  const lines = [];

  for (const query of await loadDatabaseQueries(session, 'main'))
  {
    const { rows, failure } = await askSqlite(session, query);
    assert.equal(failure, null, query);
    lines.push([query, ...rows].join(';'));
  }

  return lines.join('\n');
};

export const checkCrash = async (bench, { victim, isWalMode, layout }) =>
{
  const session = await openSession(bench, 'connection');
  await startDatabase(session, { ...layout, isWalMode: isWalMode, setup: setup });
  // A file in WAL mode has to be free for the package.
  await openSqliteFile(session.sqlite, ':memory:');

  const { program, run } = await victim.start(bench, layout);

  for (const statement of committed)
  {
    await run(statement);
  }

  // The bystander reads what was committed before the transaction that will be lost. It needs a copy of the files,
  // because the victim may keep them to itself.
  await bench.copyDatabase('committed.db');
  await openSqliteFile(session.sqlite, 'committed.db');
  const rowsBefore = await loadRows(session);
  await openSqliteFile(session.sqlite, ':memory:');
  const fileBefore = await loadFile(bench.databasePath);
  const logSizeBefore = await loadFileSize(bench.walPath);

  for (const statement of lost)
  {
    await run(statement);
  }

  await program.kill();

  if (isWalMode)
  {
    // The file stays as it was here, so the log has to show that the transaction wrote.
    assert.ok((await loadFileSize(bench.walPath)) > logSizeBefore, 'the log grew within the transaction');
  }
  else
  {
    await expectHalfWritten(bench, fileBefore);
  }

  await expectAnswer(session.packageProgram, 'open -', 'ok');
  await bench.copyDatabase(PACKAGE_DATABASE);
  await openSessionFiles(session);
  expectText(await loadRows(session), rowsBefore, 'the rows behind the kill');
  expectNoDifferences(await findDatabaseDifferences(session, 'main'));

  // Both go on with what they recovered, and leave whole files.
  const { differences } = await compareStatement(session, 'DELETE FROM t WHERE a > 100');
  expectNoDifferences([...differences, ...(await findDatabaseDifferences(session, 'main'))]);
  await openSessionFiles(session, { sqliteFile: ':memory:', packageFile: '-' });
  expectNoDifferences(await findFileDifferences(session));
};
