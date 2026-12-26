import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { startPackage, startSqlite } from './engines.mjs';
import { findFailingPackage } from './failing-package.mjs';
import { compareWithKnown, formatKnownFailures, parseKnownFailures, renewKnownFailures } from './known-failures.mjs';
import { findOptionFault } from './option-faults.mjs';
import { comparePassedCounts, formatPassedCounts, parsePassedCounts, renewPassedCounts } from './passed-counts.mjs';
import { formatOutcome, formatTotals } from './report.mjs';
import { mapAtOnce, runFile } from './runner.mjs';
import { findSelectedFiles } from './selections.mjs';

// Runs a selection of the public tests, as scripts/run-public-tests.sh says.

const LIST_END = '.txt';
const SHOWN_FAILURES = 40;
const MOST_PROGRAMS = 4;

const PASSED_LIST_NAME = 'passed.txt';

const listFolder = new URL('known-failures/', import.meta.url);
const passedList = new URL(PASSED_LIST_NAME, import.meta.url);

const loadKnownFailures = async () =>
{
  const names = (await readdir(listFolder)).filter((name) => name.endsWith(LIST_END)).toSorted();
  const lists = await Promise.all(names.map(async (name) =>
    parseKnownFailures(basename(name, LIST_END), await readFile(new URL(name, listFolder), 'utf8'))));

  return lists.flat();
};

const saveKnownFailures = async (before, entries) =>
{
  const names = new Set([...before, ...entries].map((entry) => entry.packageName));

  for (const name of names)
  {
    const own = entries.filter((entry) => entry.packageName === name);
    const list = new URL(`${name}${LIST_END}`, listFolder);
    await (own.length === 0 ? rm(list) : writeFile(list, formatKnownFailures(own)));
  }
};

const printFailures = (title, entries, formatEntry) =>
{
  if (entries.length > 0)
  {
    const shown = entries.slice(0, SHOWN_FAILURES).map(formatEntry).join('\n');
    console.log(`\n${entries.length} ${title}, of which the first are:\n${shown}`);
  }
};

const { values: options } = parseArgs({
  options: {
    'mirror': { type: 'string' },
    'sqlite-tests': { type: 'string' },
    'test-program': { type: 'string' },
    'sqlite3': { type: 'string' },
    'only': { type: 'string', default: '' },
    'programs': { type: 'string', default: `${Math.min(MOST_PROGRAMS, availableParallelism())}` },
    'long': { type: 'boolean', default: false },
    'renew': { type: 'boolean', default: false },
  },
});

const isAgainstSqlite = options.sqlite3 !== undefined;
// Each program runs in a folder of its own, where a relative path would lead elsewhere.
const startEngine = () =>
  (isAgainstSqlite ? startSqlite(resolve(options.sqlite3)) : startPackage(resolve(options['test-program'])));
const files = (await findSelectedFiles({
  mirrorFolder: options.mirror,
  sqliteTestFolder: options['sqlite-tests'],
  isLong: options.long,
})).filter(({ name }) => name.includes(options.only));
const optionFault = findOptionFault(options, files.map(({ name }) => name));

if (optionFault !== null)
{
  console.error(`main.mjs: ${optionFault}`);
  process.exit(1);
}

// sqlite3 is what the tests were written for, so no failure of it is known, and the numbers are those of the package.
const known = isAgainstSqlite ? [] : await loadKnownFailures();
const passedCounts = isAgainstSqlite ? new Map() : parsePassedCounts(await readFile(passedList, 'utf8'));

const outcomes = await mapAtOnce(files, Number(options.programs), async (file) =>
{
  const start = performance.now();
  const text = await file.loadText();
  const outcome = await runFile({ ...file, text: text }, startEngine);
  console.log(formatOutcome(outcome, performance.now() - start));

  return outcome;
});

console.log(`\n${formatTotals(outcomes, known)}`);

if (options.renew)
{
  await saveKnownFailures(known, renewKnownFailures(known, outcomes, findFailingPackage));
  await writeFile(passedList, formatPassedCounts(renewPassedCounts(passedCounts, outcomes)));
}
else
{
  const { unknown, mended } = compareWithKnown(known, outcomes);
  const { fallen, risen, missing } = comparePassedCounts(passedCounts, isAgainstSqlite ? [] : outcomes);
  const formatUnknown = ({ place, fault, sql }) => `${place} ${fault}\n  ${sql.trim()}`;
  const formatFallen = ({ name, passed, expected }) => `${name} passes ${passed}, and ${expected} on the list`;
  printFailures('failures are not on the list', unknown, formatUnknown);
  printFailures('entries of the list no longer fail, so take them off', mended, ({ place }) => place);
  printFailures(`files pass fewer records than ${PASSED_LIST_NAME} says`, fallen, formatFallen);

  if (missing.size > 0)
  {
    // All of them, for whoever has no sqllogictest and copies them from the log of the CI.
    console.log(`\n${missing.size} files have no line in ${PASSED_LIST_NAME}, which needs these:`);
    console.log(formatPassedCounts(missing));
  }

  if (risen.length > 0)
  {
    console.log(`\n${risen.length} files pass more records than ${PASSED_LIST_NAME} says, and --renew raises that`);
  }

  // The files that --long alone takes have no line until somebody renews the list by such a run.
  const isListComplete = options.long || missing.size === 0;
  process.exitCode = unknown.length + mended.length + fallen.length === 0 && isListComplete ? 0 : 1;
}
