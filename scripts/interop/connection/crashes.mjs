import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';

import { askForValue, expectAnswer, expectText, loadFile } from '../bench.mjs';
import { expectNoDifferences } from '../differences.mjs';
import {
  findDatabaseDifferences, findFileDifferences, loadDatabaseQueries, openInspectedSession,
} from '../planner/databases.mjs';
import {
  askSqlite, compareStatement, openSqliteFile, PACKAGE_DATABASE, SQLITE_DATABASE, startDatabase,
} from '../planner/sessions.mjs';
import { statementToHex } from '../syntax/questions.mjs';
import { reopenSession } from './sessions.mjs';

// A program that is killed within a transaction, and what sqlite3 and the package find behind it, each in a copy of the
// files as they were left.

// Small enough that a transaction writes pages before its commit.
const CACHED_PAGES = 4;

const ROWS = 'WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < 400)';

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
  'CREATE INDEX i ON t(b)',
  'CREATE TABLE keyed(a PRIMARY KEY, b) WITHOUT ROWID',
  `${ROWS} INSERT INTO t SELECT i, i * 7919 % 401, 'text ' || i || hex(zeroblob(400)) FROM n`,
  `${ROWS} INSERT INTO keyed SELECT 'key ' || i, i FROM n`,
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
      assert.equal(await askForValue(program, `run ${statementToHex(statement)}`), 'rows ', statement);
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

const measureFile = async (path) => (existsSync(path) ? (await stat(path)).size : 0);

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

// The kill has to hit a transaction that has written already, else there is nothing to undo.
const expectHalfWritten = async (bench, { isWalMode, databaseBefore, logSizeBefore }) =>
{
  if (isWalMode)
  {
    assert.ok((await measureFile(bench.walPath)) > logSizeBefore, 'the log grew within the transaction');

    return;
  }

  assert.notEqual(await loadFile(bench.databasePath), databaseBefore, 'the pages of the file after the kill');
  assert.notEqual(await measureFile(bench.journalPath), 0, 'the bytes of the journal after the kill');
};

export const checkCrash = async (bench, { victim, isWalMode, layout }) =>
{
  const session = await openInspectedSession(bench, 'connection');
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
  const before = {
    isWalMode: isWalMode,
    databaseBefore: await loadFile(bench.databasePath),
    logSizeBefore: await measureFile(bench.walPath),
  };

  for (const statement of lost)
  {
    await run(statement);
  }

  await program.kill();
  await expectHalfWritten(bench, before);

  await expectAnswer(session.packageProgram, 'open -', 'ok');
  await bench.copyDatabase(PACKAGE_DATABASE);
  await reopenSession(session);
  expectText(await loadRows(session), rowsBefore, 'the rows behind the kill');
  expectNoDifferences(await findDatabaseDifferences(session, 'main'));

  // Both go on with what they recovered, and leave whole files.
  const { differences } = await compareStatement(session, 'DELETE FROM t WHERE a > 100');
  expectNoDifferences([...differences, ...(await findDatabaseDifferences(session, 'main'))]);
  await openSqliteFile(session.sqlite, ':memory:');
  await expectAnswer(session.packageProgram, 'open -', 'ok');
  expectNoDifferences(await findFileDifferences(session));
};
