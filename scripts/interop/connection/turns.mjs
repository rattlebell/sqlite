import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';

import { expectAnswer } from '../bench.mjs';
import { buildTakenStatement } from '../cases/planner/schema-changes.mjs';
import { expectNoDifferences } from '../differences.mjs';
import {
  compareDatabases, compareSchemaStatement, findDatabaseDifferences, findFileDifferences, loadDatabaseQueries,
  loadObjects, openInspectedSession,
} from '../planner/databases.mjs';
import { buildSessionStatement } from '../planner/schema-statements.mjs';
import {
  askSqlite, compareStatement, findAnswerDifferences, isInTransaction, openSqliteFile, PACKAGE_DATABASE,
  SQLITE_DATABASE, startDatabase, startSessionSqlite, toSessionPath,
} from '../planner/sessions.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { reopenSession } from './sessions.mjs';

// One file on which the package and a sqlite3 work in turns, each going on with what the other one left. That sqlite3
// is called the guest here.
//
// Beside the file stands a second one, on which two other sqlite3 take the same turns with the same statements, so it
// shows what each turn has to leave:
//
//                 a turn of the package    a turn of the guest
//   package.db    the package              the guest
//   test.db       its partner              its partner
//
// The session of the package is one of openInspectedSession, and that of the guest { bench, sqlite, guest }, where
// sqlite is the partner in both.

const SHOWN_LENGTH = 200;

const setForeignKeys = (isOn) => `PRAGMA foreign_keys = ${isOn};`;

const enterPackage = async (session, { enforcesKeys }) =>
{
  await reopenSession(session);
  const { differences } = await compareStatement(session, setForeignKeys(enforcesKeys));
  expectNoDifferences(differences);
};

const startGuestSqlite = async (bench, databaseName, { enforcesKeys }) =>
{
  const sqlite = await startSessionSqlite(bench, databaseName);
  await openSqliteFile(sqlite, databaseName);
  await expectAnswer(sqlite, setForeignKeys(enforcesKeys), '');

  return sqlite;
};

const openGuestSession = async (bench, settings) =>
{
  return {
    bench: bench,
    sqlite: await startGuestSqlite(bench, SQLITE_DATABASE, settings),
    guest: await startGuestSqlite(bench, PACKAGE_DATABASE, settings),
  };
};

const findGuestDifferences = async ({ bench, sqlite, guest }, statement) =>
{
  const answer = await askSqlite({ bench: bench, sqlite: sqlite }, statement);
  const guestAnswer = await askSqlite({ bench: bench, sqlite: guest }, statement);

  return findAnswerDifferences(answer, guestAnswer).map((text) =>
    `${statement.slice(0, SHOWN_LENGTH)}, where the package is sqlite3 on the file of the package\n${text}`);
};

// What the guest finds in the file that the package left, with its log if there is one.
const findGuestDatabaseDifferences = async (session) =>
{
  const differences = [];

  for (const query of ['PRAGMA integrity_check', ...(await loadDatabaseQueries(session, 'main'))])
  {
    differences.push(...(await findGuestDifferences(session, query)));
  }

  return differences;
};

// Runs statementCount statements of one turn on both files, and ends its transaction. buildStatement(state) gives the
// next one, and compare(statement) the differences of one that both ran. The last one makes the table tableName, so
// that the turn leaves a change also where everything before it was undone.
const takeTurn = async (session, { tableName, statementCount, buildStatement, compare }) =>
{
  const run = [];

  const runStatement = async (statement) =>
  {
    run.push(statement.slice(0, SHOWN_LENGTH));
    const differences = await compare(encodeStatement(statement));
    // Behind a difference the two files are not the same any more.
    expectNoDifferences(differences.length === 0 ? [] : [[...run, ...differences].join('\n')]);
  };

  for (let i = 0; i < statementCount; i += 1)
  {
    const state = { objects: await loadObjects(session), isInTransaction: await isInTransaction(session) };
    await runStatement(await buildStatement(state));
  }

  // Foreign keys that are still broken refuse the COMMIT.
  for (const ending of ['COMMIT', 'ROLLBACK'])
  {
    if (await isInTransaction(session))
    {
      await runStatement(ending);
    }
  }

  await runStatement(`CREATE TABLE ${tableName}(a)`);
};

const takePackageTurn = (session, { random, statementCount }, turn) =>
{
  return takeTurn(session, {
    tableName: `of_package_${turn}`,
    statementCount: statementCount,
    buildStatement: (state) => buildTakenStatement(session, random, state),
    compare: async (statement) => (await compareSchemaStatement(session, statement)).differences,
  });
};

// The statements can hold what the package does not do yet, such as VACUUM, since it only has to read what they leave.
const takeGuestTurn = (session, { random, statementCount }, turn) =>
{
  return takeTurn(session, {
    tableName: `of_guest_${turn}`,
    statementCount: statementCount,
    buildStatement: (state) => buildSessionStatement(random, state),
    compare: (statement) => findGuestDifferences(session, statement),
  });
};

// Every program has its file open over all turns, so it has to see that another one changed the pages and the schema
// that it keeps in memory. settings are { layout, random, turnCount, statementCount, enforcesKeys }.
export const takeTurnsWhileOpen = async (bench, settings) =>
{
  const packageSession = await openInspectedSession(bench, 'connection');
  await startDatabase(packageSession, settings.layout);
  await enterPackage(packageSession, settings);
  const guestSession = await openGuestSession(bench, settings);

  for (let i = 0; i < settings.turnCount; i += 1)
  {
    bench.restartSteps(`turn ${i}`);
    await takePackageTurn(packageSession, settings, i);
    expectNoDifferences(await findGuestDatabaseDifferences(guestSession));
    await takeGuestTurn(guestSession, settings, i);
    expectNoDifferences((await compareDatabases(packageSession)).differences);
  }
};

const killWithLogs = async (bench, programs) =>
{
  await Promise.all(programs.map((program) => program.kill()));

  for (const path of [bench.walPath, `${toSessionPath(bench, PACKAGE_DATABASE)}-wal`])
  {
    assert.ok(existsSync(path) && (await stat(path)).size > 0, `the turn leaves a log with frames at ${path}`);
  }
};

// The same over a file in WAL mode, which has one program at a time here, since the package keeps it for itself. Each
// turn ends with a kill, so that the next one begins with the log of the other side.
export const takeTurnsOverLogs = async (bench, settings) =>
{
  let packageSession = await openInspectedSession(bench, 'connection');
  await startDatabase(packageSession, { ...settings.layout, isWalMode: true });
  await enterPackage(packageSession, settings);

  for (let i = 0; i < settings.turnCount; i += 1)
  {
    bench.restartSteps(`turn ${i}`);
    await takePackageTurn(packageSession, settings, i);
    await killWithLogs(bench, [packageSession.sqlite, packageSession.packageProgram]);

    const guestSession = await openGuestSession(bench, settings);
    expectNoDifferences(await findGuestDatabaseDifferences(guestSession));
    await takeGuestTurn(guestSession, settings, i);
    await killWithLogs(bench, [guestSession.sqlite, guestSession.guest]);

    packageSession = await openInspectedSession(bench, 'connection');
    await enterPackage(packageSession, settings);
    expectNoDifferences(await findDatabaseDifferences(packageSession, 'main'));
  }

  // The end of the last program brings the log into the file.
  await Promise.all([packageSession.sqlite.finish(), packageSession.packageProgram.finish()]);
  expectNoDifferences(await findFileDifferences(packageSession));
};
