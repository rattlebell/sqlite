import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { askForValue, expectAnswer, openBench } from '../interop/bench.mjs';
import { startLiveProgram } from '../interop/live-program.mjs';
import { askSqlite, startSessionSqlite } from '../interop/planner/sessions.mjs';
import { decodeHex, encodeStatement, statementToHex } from '../interop/syntax/questions.mjs';
import { joinSqlLines } from './sql-text.mjs';

// The two programs a record can run on, each behind the same calls: open begins an empty database, in a file unless
// isInMemory says otherwise, reopen takes the same file by a new connection, run answers { rows, failure }, and close
// ends the program, also one that hangs. The rows are lists of words as tests/src/interop/words.rt has them. A failure
// is { isUnsupported, isRunning, message, rest }, where isRunning is false for a statement that was refused before it
// ran, and rest is the part of the text that did not run whole. A call that throws leaves a program that can only be
// closed.

export const RECORD_TIMEOUT_MS = 20_000;

const splitRow = (row) => row.split(',');

const parseFailure = (statement, [stage, start, , , message]) =>
{
  return {
    isUnsupported: stage === 'unsupported',
    isRunning: stage === 'running',
    message: decodeHex(message),
    rest: Buffer.from(statement, 'latin1').subarray(Number(start)).toString(),
  };
};

// testProgram is the path of the test program of this repository, whose set of commands connection runs the package.
export const startPackage = async (testProgram) =>
{
  const folder = await mkdtemp(join(tmpdir(), 'sqlite-public-tests-'));
  let fileCount = 0;
  const program = startLiveProgram({
    name: 'the package',
    file: testProgram,
    arguments: ['interop'],
    folder: folder,
    timeoutMs: RECORD_TIMEOUT_MS,
    formatCommand: (command) => `connection ${command}`,
    readAnswer: (readLine) => readLine(),
    note: () =>
    {},
  });

  const run = async (sql) =>
  {
    const statement = encodeStatement(sql);
    const [, rows, ...failure] = (await askForValue(program, `run ${statementToHex(statement)}`)).split(' ');

    return {
      // A row of no values does not exist, so an empty text is none.
      rows: rows === '' ? [] : rows.split(';').map(splitRow),
      failure: failure.length === 0 ? null : parseFailure(statement, failure),
    };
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
      const lastFiles = ['', '-journal', '-wal', '-shm'].map((end) => join(folder, `${last}${end}`));
      await Promise.all(lastFiles.map((path) => rm(path, { force: true })));
    },

    close: async () =>
    {
      await program.kill();
      await rm(folder, { recursive: true, force: true });
    },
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
      const { rows, failure } = await askSqlite({ bench: bench, sqlite: sqlite }, encodeStatement(joinSqlLines(sql)));

      return {
        rows: rows.map(splitRow),
        failure: failure === null ? null : {
          isUnsupported: false,
          isRunning: failure.stage === 'running',
          message: failure.message,
          rest: sql,
        },
      };
    },

    close: bench.close,
  };
};
