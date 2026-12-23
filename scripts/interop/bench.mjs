import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startLiveProgram } from './live-program.mjs';

const DATABASE_NAME = 'test.db';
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

// What one case works with: a folder of its own with one database, the programs it starts on that, and the steps it
// took. programs holds the paths sqlite3 and testProgram.
export const openBench = async (programs) =>
{
  const folder = await mkdtemp(join(tmpdir(), 'sqlite-interop-'));
  const databasePath = join(folder, DATABASE_NAME);
  const steps = [];
  const started = [];

  const startProgram = (params) =>
  {
    const program = startLiveProgram({
      ...params,
      folder: folder,
      note: (step) => steps.push(step),
    });
    started.push(program);

    return program;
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

    // For work the steps before did not lead to, such as that on another file.
    restartSteps: (...firstSteps) =>
    {
      steps.splice(0, steps.length, ...firstSteps);
    },

    databasePath: databasePath,
    journalPath: `${databasePath}-journal`,
    walPath: `${databasePath}-wal`,

    // -init keeps the settings of the user of the machine out.
    startSqlite: () =>
      startProgram({
        name: 'sqlite3',
        file: programs.sqlite3,
        arguments: ['-batch', '-init', '/dev/null', DATABASE_NAME],
        formatCommand: (sql) => `${sql}\n.print ${SQLITE_ANSWER_END}`,
        readAnswer: readSqliteAnswer,
      }),

    // cacheLimit is the number of pages the pager keeps in memory; past it, changed pages go into the file.
    startPager: async (settings = {}) =>
    {
      const pager = startTestProgram('pager');
      const { journalMode = 'delete', cacheLimit = 500 } = settings;
      await expectAnswer(pager, `open ${DATABASE_NAME} ${journalMode} ${cacheLimit}`, 'ok');

      return pager;
    },

    // Works on texts alone, without the database.
    startSyntax: () => startTestProgram('syntax'),

    // An empty database takes layout, and one with pages keeps its own.
    startTrees: async (layout) =>
    {
      const trees = startTestProgram('trees');
      await openTrees(trees, layout);

      return trees;
    },

    startValues: () => startTestProgram('values'),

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

export const expectFilePages = async (bench, pageSize, expectedPages) =>
{
  const pages = await loadFilePages(bench, pageSize);
  assert.equal(pages.length, expectedPages.length, 'the number of pages in the file');

  for (const [i, expectedPage] of expectedPages.entries())
  {
    expectText(pages[i], expectedPage, `page ${i + 1} of the file`);
  }
};

// Needs a pager in a transaction.
export const expectPagerPages = async (pager, expectedPages) =>
{
  await expectAnswer(pager, 'page_count', `ok ${expectedPages.length}`);

  for (const [i, expectedPage] of expectedPages.entries())
  {
    await expectAnswer(pager, `read ${i + 1}`, `ok ${expectedPage}`);
  }
};

export const loadFile = async (path) =>
{
  return existsSync(path) ? (await readFile(path)).toString('hex') : 'no such file';
};
