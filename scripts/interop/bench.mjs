import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startLiveProgram } from './live-program.mjs';

export const NO_FILE = 'no such file';

// The pages the pager keeps in memory unless a case names a limit: enough to hold every change until its commit.
export const LARGE_CACHE = 500;

export const DATABASE_NAME = 'test.db';

const SQLITE_ANSWER_END = '-- end of the answer';
const SHOWN_LENGTH = 160;
const SHOWN_BEFORE_DIFFERENCE = 40;

const readSqliteAnswer = async (readLine) =>
{
  const lines = [];

  for (let line = await readLine(); line !== SQLITE_ANSWER_END; line = await readLine())
  {
    lines.push(line);
  }

  return lines.join('\n');
};

// Whether sqlite3 answered that another connection holds the lock it needs.
export const isSqliteBusy = (answer) => /\berror near line \d+: database is locked(?: \(5\))?$/iu.test(answer);

// The files that SQLite keeps for a database, by the names that the bench has for those of its own.
export const toDatabasePaths = (databasePath) =>
{
  return {
    databasePath: databasePath,
    journalPath: `${databasePath}-journal`,
    walPath: `${databasePath}-wal`,
    shmPath: `${databasePath}-shm`,
  };
};

// What one case works with: a folder of its own with one database, the programs it starts on that, and the steps it
// took. programs holds the paths sqlite3, samplingSqlite3, which scripts/sampling-sqlite.sh builds, and testProgram.
// timeoutMs is how long each program may take for an answer, where the time of startLiveProgram is not meant.
export const openBench = async (programs, { timeoutMs } = {}) =>
{
  const folder = await mkdtemp(join(tmpdir(), 'sqlite-interop-'));
  const paths = toDatabasePaths(join(folder, DATABASE_NAME));
  const steps = [];
  const started = [];
  let commandPrefix = [];

  const startProgram = (params) =>
  {
    const [file, ...words] = [...commandPrefix, params.file, ...params.arguments];
    const program = startLiveProgram({
      ...params,
      file: file,
      arguments: words,
      folder: folder,
      timeoutMs: timeoutMs,
      note: (step) => steps.push(step),
    });
    started.push(program);

    return program;
  };

  // -init keeps the settings of the user of the machine out, and timeZone, as TZ names it, the zone of the machine.
  const startShell = (file, { databaseName = DATABASE_NAME, timeZone = 'UTC0' } = {}) =>
  {
    return startProgram({
      name: 'sqlite3',
      file: file,
      arguments: ['-batch', '-init', '/dev/null', databaseName],
      environment: { TZ: timeZone },
      formatCommand: (sql) => `${sql}\n.print ${SQLITE_ANSWER_END}`,
      readAnswer: readSqliteAnswer,
    });
  };

  // commandSet is the first word of each command the program takes, as tests/src/interop.rt names it.
  const startTestProgram = (commandSet) =>
  {
    return startProgram({
      name: commandSet,
      file: programs.testProgram,
      arguments: ['interop'],
      formatCommand: (command) => `${commandSet} ${command}`,
      readAnswer: (readLine) => readLine(),
    });
  };

  return {
    steps: steps,

    // For work the steps before did not lead to, such as that on another file, and for a caller that shows no steps,
    // which would keep each command and each answer until the bench closes.
    restartSteps: (...firstSteps) =>
    {
      steps.splice(0, steps.length, ...firstSteps);
    },

    ...paths,

    // The permissions of a file hold for every program that starts behind this, also where root runs the cases.
    obeyPermissions: () =>
    {
      commandPrefix = process.getuid() === 0 ? ['setpriv', '--bounding-set=-dac_override,-dac_read_search'] : [];
    },

    // Copies the database, and its journal and its log where there is one, and gives the paths of the copy. A copy has
    // no index of the log, so that sqlite3 reads the log itself.
    copyDatabase: async (name) =>
    {
      const copy = toDatabasePaths(join(folder, name));
      await copyFile(paths.databasePath, copy.databasePath);

      for (const companion of ['journalPath', 'walPath'].filter((path) => existsSync(paths[path])))
      {
        await copyFile(paths[companion], copy[companion]);
      }

      steps.push(`the database is copied to ${name}`);

      return copy;
    },

    // options are { databaseName, timeZone }, each of which can be left out.
    startSqlite: (options) => startShell(programs.sqlite3, options),

    // The sqlite3 that writes the samples of sqlite_stat4 and plans by them.
    startSamplingSqlite: (options) => startShell(programs.samplingSqlite3, options),

    startTestProgram: startTestProgram,

    // cacheLimit is the number of pages the pager keeps in memory; past it, changed pages go into the file.
    startPager: async (settings = {}) =>
    {
      const pager = startTestProgram('pager');
      const { databaseName = DATABASE_NAME, journalMode = 'delete', cacheLimit = LARGE_CACHE } = settings;
      await expectAnswer(pager, `open ${databaseName} ${journalMode} ${cacheLimit}`, 'ok');

      return pager;
    },

    // commandSet is trees or programs, which share the commands that work on trees. An empty database takes layout, and
    // one with pages keeps its own.
    startTrees: async (commandSet, layout) =>
    {
      const trees = startTestProgram(commandSet);
      await openTrees(trees, layout);

      return trees;
    },

    close: async () =>
    {
      await Promise.all(started.map((program) => program.kill()));
      await rm(folder, { recursive: true, force: true });
    },
  };
};

// A long text is cut to the part around the first place where it differs from other.
export const shortenAroundDifference = (text, other) =>
{
  if (text.length <= SHOWN_LENGTH)
  {
    return text;
  }

  const difference = text.split('').findIndex((codeUnit, i) => codeUnit !== other[i]);
  const start = Math.max(0, difference - SHOWN_BEFORE_DIFFERENCE);
  const shown = text.slice(start, start + SHOWN_LENGTH);

  return `${shown} (from character ${start} of ${text.length})`;
};

// Compares two texts that may be a page in hex, of which a failure shows the part that differs.
export const expectText = (actual, expected, subject) =>
{
  if (actual === expected)
  {
    return;
  }

  throw new assert.AssertionError({
    message: subject,
    actual: shortenAroundDifference(actual, expected),
    expected: shortenAroundDifference(expected, actual),
    operator: 'strictEqual',
  });
};

export const expectAnswer = async (program, command, expected) =>
{
  expectText(await program.ask(command), expected, `the answer of ${program.name} to "${command}"`);
};

// The value of an answer that is ok, which may be empty. A command may carry thousands of values.
export const askForValue = async (program, command) =>
{
  const answer = await program.ask(command);
  assert.match(answer, /^ok(?: |$)/u, `the answer of ${program.name} to "${shortenAroundDifference(command, '')}"`);

  return answer.slice('ok '.length);
};

// Has the trees leave the database they have open, if any, and open the one of the bench anew, as openSqlite does.
export const openTrees = async (trees, layout) =>
{
  const { pageSize, reserved, encoding, autoVacuum } = layout;
  await expectAnswer(trees, `open ${DATABASE_NAME} ${pageSize} ${reserved} ${encoding} ${autoVacuum}`, 'ok');
};

export const openSqlite = async (sqlite) =>
{
  await expectAnswer(sqlite, `.open ${DATABASE_NAME}`, '');
};

// The pages of the database file, each in hex.
export const loadFilePages = async (bench, pageSize) =>
{
  const file = await readFile(bench.databasePath);
  assert.equal(file.length % pageSize, 0, 'the bytes of the file behind its last whole page');

  return Array.from({ length: file.length / pageSize }, (_, i) =>
    file.subarray(i * pageSize, (i + 1) * pageSize).toString('hex'),
  );
};

export const expectPages = (pages, expectedPages, source) =>
{
  assert.equal(pages.length, expectedPages.length, `the number of pages in ${source}`);

  for (const [i, expectedPage] of expectedPages.entries())
  {
    expectText(pages[i], expectedPage, `page ${i + 1} of ${source}`);
  }
};

export const expectFilePages = async (bench, pageSize, expectedPages) =>
{
  expectPages(await loadFilePages(bench, pageSize), expectedPages, 'the file');
};

// The pages as a pager in a transaction reads them, each in hex.
export const loadPagerPages = async (pager) =>
{
  const pageCount = Number((await pager.ask('page_count')).slice('ok '.length));
  const pages = [];

  while (pages.length < pageCount)
  {
    const answer = await pager.ask(`read ${pages.length + 1}`);
    assert.match(answer, /^ok /u, `the answer of the pager to a read of page ${pages.length + 1}`);
    pages.push(answer.slice('ok '.length));
  }

  return pages;
};

// Needs a pager in a transaction.
export const expectPagerPages = async (pager, expectedPages) =>
{
  expectPages(await loadPagerPages(pager), expectedPages, 'the pager');
};

export const expectPagesInTransaction = async (pager, expectedPages) =>
{
  await expectAnswer(pager, 'begin read', 'ok');
  await expectPagerPages(pager, expectedPages);
  await expectAnswer(pager, 'end', 'ok');
};

// The bytes of the file in hex, or NO_FILE.
export const loadFile = async (path) =>
{
  return existsSync(path) ? (await readFile(path)).toString('hex') : NO_FILE;
};

// The number of bytes of the file, 0 where there is none. One call, since a program can remove the file meanwhile.
export const loadFileSize = async (path) => statSync(path, { throwIfNoEntry: false })?.size ?? 0;

// A kill has to hit a transaction that is halfway into the file, else the recovery has nothing to do. fileBefore is the
// file before that transaction, as loadFile gives it.
export const expectHalfWritten = async (bench, fileBefore) =>
{
  assert.notEqual(await loadFile(bench.databasePath), fileBefore, 'the pages of the file after the kill');
  assert.notEqual(await loadFileSize(bench.journalPath), 0, 'the bytes of the journal after the kill');
};
