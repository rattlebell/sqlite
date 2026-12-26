import { rm } from 'node:fs/promises';

import { expectAnswer, openBench, toDatabasePaths } from '../interop/bench.mjs';
import {
  askPackageForRawAnswer, askSqlite, startSessionSqlite, toSessionPath,
} from '../interop/planner/sessions.mjs';
import { decodeStatement, encodeStatement, joinLinesBehindSemicolon } from '../interop/syntax/questions.mjs';

// The two programs a record can run on, each behind the same calls: open begins an empty database, in a file unless
// isInMemory says otherwise, reopen takes the same file by a new connection, run answers { rows, failure }, and close
// ends the program, also one that hangs. The rows are lists of words as tests/src/interop/words.rt has them. A failure
// is { stage, message, rest }, where stage is preparing for a statement that was refused before it ran, running, or
// unsupported, which the package alone knows, and rest is the part of the text that did not run whole, which is all of
// it where the program does not say. A call that throws leaves a program that can only be closed.

const RECORD_TIMEOUT_MS = 20_000;

const toFailure = (statement, { stage, message, start = 0 }) =>
{
  return { stage: stage, message: message, rest: decodeStatement(statement.slice(start)) };
};

const toAnswer = (statement, { rows, failure }) =>
{
  return {
    rows: rows.map((row) => row.split(',')),
    failure: failure === null ? null : toFailure(statement, failure),
  };
};

// testProgram is the path of the test program of this repository, whose set of commands connection runs the package.
export const startPackage = async (testProgram) =>
{
  const bench = await openBench({ testProgram: testProgram }, { timeoutMs: RECORD_TIMEOUT_MS });
  const program = bench.startTestProgram('connection');
  let fileCount = 0;

  const run = async (sql) =>
  {
    const statement = encodeStatement(sql);
    const answer = await askPackageForRawAnswer({ packageProgram: program }, statement);
    bench.restartSteps();

    return toAnswer(statement, answer);
  };

  const openPath = async (path) =>
  {
    await expectAnswer(program, `open ${path}`, 'ok');
    // The commands open a database as the shell of SQLite does, and the tests run over the library.
    await run('PRAGMA trusted_schema = ON');
  };

  return {
    run: run,
    reopen: () => openPath(`${fileCount}.db`),

    open: async ({ isInMemory = false } = {}) =>
    {
      const last = `${fileCount}.db`;
      fileCount += 1;
      await openPath(isInMemory ? '-' : `${fileCount}.db`);
      const lastPaths = Object.values(toDatabasePaths(toSessionPath(bench, last)));
      await Promise.all(lastPaths.map((path) => rm(path, { force: true })));
    },

    close: bench.close,
  };
};

// What the shell sets in another way than the library.
const librarySettings = ['.dbconfig dqs_ddl on', '.dbconfig dqs_dml on', '.dbconfig trusted_schema on'].join('\n');

export const startSqlite = async (sqlite3) =>
{
  const bench = await openBench({ sqlite3: sqlite3 });
  const sqlite = await startSessionSqlite(bench, ':memory:');

  const openFile = (command) => sqlite.ask(`${command}\n${librarySettings}\nPRAGMA synchronous = OFF;`);

  return {
    open: ({ isInMemory = false } = {}) => openFile(isInMemory ? '.open :memory:' : '.open --new test.db'),
    reopen: () => openFile('.open test.db'),

    run: async (sql) =>
    {
      const statement = joinLinesBehindSemicolon(encodeStatement(sql));
      const answer = await askSqlite({ bench: bench, sqlite: sqlite }, statement);
      bench.restartSteps();

      return toAnswer(statement, answer);
    },

    close: bench.close,
  };
};
