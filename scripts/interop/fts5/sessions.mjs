import { expectAnswer } from '../bench.mjs';
import { expectNoDifferences } from '../differences.mjs';
import {
  findDamage, findDifferences, openPlannerSession, PACKAGE_DATABASE, SQLITE_DATABASE, startDatabase,
} from '../planner/sessions.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { decodeReal } from '../values.mjs';

// Sessions of scripts/interop/planner/sessions.mjs over tables of FTS5. Here a statement is a text of SQL as a reader
// writes it. A change that the driver of the tests does not take yet, such as one with RETURNING, fails as unsupported.

const shadowNames = ['data', 'idx', 'content', 'docsize', 'config'];

// The digits of a real that both sides have in common. The README of sqlite_fts5 says why the last bits of bm25 differ.
const COMMON_DIGITS = 12;

const roundWord = (word) => (word.startsWith('r:') ? decodeReal(word).toPrecision(COMMON_DIGITS) : word);

const roundRows = (rows) => rows.map((row) => row.split(',').map(roundWord).join(','));

// The README of sqlite_fts5 says why total_changes() differs.
const leaveOutTotal = ([changes, , lastRowid]) => [changes, lastRowid];

// toComparedCounters for a table with contentless_delete=1. The README of sqlite_fts5 says why last_insert_rowid()
// differs behind a DELETE without the text.
export const keepChanges = ([changes]) => [changes];

// The differences of statements that run one behind the other, with the plans of the queries among them. options are
// those of compareStatement for each of them.
export const findSearchDifferences = (session, statements, options = {}) =>
{
  return findDifferences(session, statements.map((sql) => ({
    // The driver of the tests puts the changes of a table together, and gives no plan for them.
    isPlanLeftOut: !/^\s*SELECT\b/iu.test(sql),
    toComparedRows: roundRows,
    toComparedCounters: leaveOutTotal,
    ...options,
    sql: encodeStatement(sql),
  })));
};

// The differences in the rows of every table that FTS5 keeps for a table.
const findShadowDifferences = (session, table, options) =>
{
  return findSearchDifferences(session, shadowNames.map((name) => `SELECT * FROM ${table}_${name}`), options);
};

export const openSearchSession = async (bench, options) =>
{
  const session = await openPlannerSession(bench, 'fts5');
  const setup = (options.setup ?? []).map(encodeStatement);
  await startDatabase(session, { ...options, setup: setup });

  return session;
};

// Has each side go on in the file that the other one wrote, or back in its own.
const exchangeFiles = async ({ sqlite, planner }, isBack) =>
{
  const [sqliteFile, packageFile] =
    isBack ? [SQLITE_DATABASE, PACKAGE_DATABASE] : [PACKAGE_DATABASE, SQLITE_DATABASE];
  await expectAnswer(sqlite, `.open ${sqliteFile}`, '');
  await expectAnswer(planner, `open ${packageFile}`, 'ok');
};

// The differences of parts, which are lists of statements, and behind each part those of what FTS5 keeps for tables.
// From one part to the next the sides exchange their files, and at the end both files are checked for damage. No part
// may leave a transaction open. comparison are the options of compareStatement for each statement.
export const findPartsDifferences = async (session, { tables, parts, ...comparison }) =>
{
  const differences = [];

  for (const [i, statements] of parts.entries())
  {
    if (i > 0)
    {
      await exchangeFiles(session, i % 2 === 0);
    }

    differences.push(...(await findSearchDifferences(session, statements, comparison)));

    for (const table of tables)
    {
      differences.push(...(await findShadowDifferences(session, table, comparison)));
    }
  }

  return [...differences, ...(await findDamage(session))];
};

// Holds the package to sqlite3 for statements over a database that setup makes, and then the tables of FTS5 that they
// leave. options has the fields of startDatabase.
export const compareSearches = async (bench, { tables, statements, ...options }) =>
{
  const session = await openSearchSession(bench, options);

  expectNoDifferences(await findPartsDifferences(session, { tables: tables, parts: [statements] }));
};
