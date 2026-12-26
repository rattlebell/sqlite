import assert from 'node:assert/strict';
import { copyFile, mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { cpus, loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';

import { startLiveProgram } from '../interop/live-program.mjs';
import { cases } from './cases.mjs';
import { formatMachine, formatTable } from './report.mjs';
import { createDatabase, formatCommand, loadSqliteVersion, parseAnswer, runWithSqlite } from './sides.mjs';
import { hasEnoughRuns } from './statistics.mjs';

const ANSWER_TIMEOUT_MS = 300_000;

const [testProgram, caseName] = process.argv.slice(2);

const loadManifest = async (path) => JSON.parse(await readFile(new URL(`../../${path}`, import.meta.url), 'utf8'));

// Waits for the device, so that the first commit of the run does not write the copy too.
const copyDatabase = async (sourcePath, targetPath) =>
{
  await copyFile(sourcePath, targetPath);
  const file = await open(targetPath, 'r+');

  try
  {
    await file.sync();
  }
  finally
  {
    await file.close();
  }
};

// Each run has a copy of the database of its own, and the sides take turns, so that a busy minute of the machine meets
// both.
const measureCase = async ({ testCase, preparedPath, folder, program }) =>
{
  const runPath = join(folder, 'run.db');
  const portTimes = [];
  const sqliteTimes = [];

  while (!hasEnoughRuns([portTimes, sqliteTimes]))
  {
    await copyDatabase(preparedPath, runPath);
    const port = parseAnswer(await program.ask(formatCommand(runPath, testCase)));
    await copyDatabase(preparedPath, runPath);
    const sqlite = runWithSqlite(runPath, testCase);

    const { milliseconds: portTime, ...portWork } = port;
    const { milliseconds: sqliteTime, ...sqliteWork } = sqlite;
    assert.deepEqual(portWork, sqliteWork, `the work of both sides in the case ${testCase.name}`);
    portTimes.push(portTime);
    sqliteTimes.push(sqliteTime);
  }

  return { title: testCase.title, portTimes: portTimes, sqliteTimes: sqliteTimes };
};

const measureCases = async (chosenCases) =>
{
  const folder = await mkdtemp(join(tmpdir(), 'sqlite-benchmark-'));
  const program = startLiveProgram({
    name: 'benchmark',
    file: testProgram,
    arguments: ['interop'],
    folder: folder,
    timeoutMs: ANSWER_TIMEOUT_MS,
    note: () =>
    {},
    formatCommand: (command) => `benchmark ${command}`,
    readAnswer: (readLine) => readLine(),
  });
  const preparedPaths = new Map();
  const results = [];

  try
  {
    for (const testCase of chosenCases)
    {
      if (!preparedPaths.has(testCase.database))
      {
        const path = join(folder, `prepared-${preparedPaths.size}.db`);
        createDatabase(path, testCase.database);
        preparedPaths.set(testCase.database, path);
      }

      const preparedPath = preparedPaths.get(testCase.database);
      const result = await measureCase({ testCase, preparedPath, folder, program });
      console.error(`${testCase.name}: ${result.portTimes.length} runs of each side`);
      results.push(result);
    }
  }
  finally
  {
    await program.kill();
    await rm(folder, { recursive: true, force: true });
  }

  return results;
};

const chosenCases = cases.filter(({ name }) => caseName === undefined || name === caseName);

if (chosenCases.length === 0)
{
  console.error(`main.mjs: no case ${caseName}: the names are ${cases.map(({ name }) => name).join(', ')}`);
  process.exit(1);
}

console.error(`the load of the machine before: ${loadavg().map((load) => load.toFixed(1)).join(', ')}`);
const results = await measureCases(chosenCases);
const processors = cpus();
const machine = {
  date: new Date(),
  processor: processors[0].model,
  coreCount: processors.length,
  packageVersion: (await loadManifest('packages/sqlite/rattlebell.json')).version,
  rattle: (await loadManifest('tests/rattlebell.json')).rattle,
  sqliteVersion: loadSqliteVersion(),
  nodeVersion: process.versions.node,
};
console.log(`${formatMachine(machine)}\n\n${formatTable(results)}`);
