import { isOfUnneededValue } from '../schema/statement-differences.mjs';
import {
  buildCompoundQuery, buildCompoundViews, buildDerivedQuery, buildNamedQuery, buildNamedQueryWithoutFault,
  buildRecursiveQuery, buildRecursiveViews, buildViewedTables, buildWindowQuery, buildWindowViews,
} from './derived-sources.mjs';
import { buildJoin } from './joins.mjs';
import { withFirstNumbers, withReusedSets } from './plan-lines.mjs';
import {
  buildChange, buildChangeWithQueries, buildChangeWithWindows, canGiveRandomRowid, listStoredTables, readTable,
} from './random-changes.mjs';
import {
  compareReadBehind, compareStatement, findDifferences, openSamplingSession, withoutPlans,
} from './sessions.mjs';
import { statisticsOf } from './sql-parts.mjs';
import { buildStatement } from './statements.mjs';
import {
  buildConstrainedTable, buildIndexedTable, buildJoinedTables, buildSampledJoinedTables, buildSampledTable, buildTable,
} from './tables.mjs';
import { buildVirtualQuery } from './virtual-sources.mjs';
import { buildQueryOfManyRows, buildTableOfManyRows } from './windows.mjs';

// Sessions of random queries and changes over tables that stay as they were made.

const isMisusedAggregate = (message) => message.startsWith('misuse of aggregate');

// sqlite3 finds an aggregate of a query around where that has none, and a query of several columns in the place of one
// value, only once it writes the program for it: never where nobody needs the value, such as behind EXISTS, and else
// behind any fault it met before. The package finds it as it binds the statement. The README of sqlite_schema tells of
// it as "A fault in a value nobody needs".
const isFoundLate = (failure, statement) =>
{
  const message = failure?.message ?? '';

  return isMisusedAggregate(message) ||
    (message.startsWith('sub-select returns') && statement.includes('EXISTS'));
};

const isChange = (statement) => /\b(?:INSERT|UPDATE|DELETE)\b/u.test(statement);

const hasWindow = (statement) => /\bOVER\b/u.test(statement);

// What sqlite3 finds as it puts the windows of a query into one of its own. The README of the planner tells of it under
// "Two faults in a query with windows".
const isFaultOfWindows = (message) => isMisusedAggregate(message) || message.startsWith('HAVING clause on a');

const isFaultOfChange = (message) =>
  isMisusedAggregate(message) || message === 'row value misused' || /^\d+ columns assigned 1 values$/u.test(message);

// The common tables of the random statements alone have such names. Within a view the database stands in front.
const isMissedCommonTable = (message) => /^no such table: (?:main\.)?\w*c\d+$/u.test(message);

// The failure that the package has to give. sqlite3 plans a query before it looks at the clauses behind it or at the
// queries within it, and the package plans nothing before every name of the statement is bound. So of an INDEXED BY
// that does not serve and a faulty clause it reports the other one. So it does of two faults that sqlite3 finds as it
// writes the program, which it does in the order of its plan. And where a statement has another fault beside too many
// sources, either side can report the one or the other, as the README of sqlite_schema says under "Of two faults in one
// statement". So it says there of a common table that sqlite3 misses behind a fault in a recursion.
// A change with several queries can have a misused aggregate beside one of these faults too. Behind any fault in a
// query that gives several values to SET, sqlite3 says that it gives only one. And it writes a constant row value
// last, so that it reports a misuse of one in RETURNING rather than a fault in ON CONFLICT.
const adaptFailureOf = (statement) => (sqliteFailure, packageFailure) =>
{
  if (sqliteFailure.stage !== 'preparing' || packageFailure?.stage !== 'preparing')
  {
    return sqliteFailure;
  }

  const messages = [sqliteFailure.message, packageFailure.message];
  const isOtherFault = sqliteFailure.message === 'no query solution' || messages.every(isOfUnneededValue) ||
    messages.includes('too many CTEs') || isMissedCommonTable(sqliteFailure.message) ||
    (hasWindow(statement) && isFaultOfWindows(sqliteFailure.message)) ||
    (isChange(statement) && isFaultOfChange(sqliteFailure.message));

  return isOtherFault ? packageFailure : sqliteFailure;
};

// sqlite3 looks for a set that it has written already only if the last one that it wrote can be the same, of which it
// keeps the number modulo 8. The package tells all sets apart, so that it writes some of them once more. The README of
// the planner says so under "The set of an IN once more". A search by some values of a row in front of an IN makes a
// query with a number of its own, and so does each copy of it, so such an IN counts for two more here.
const canConfuseSets = (statement) =>
{
  const countOf = (pattern) => statement.match(pattern)?.length ?? 0;

  return countOf(/\b(?:SELECT|VALUES)\b/gu) + 2 * countOf(/\) IN \(SELECT\b/gu) > 8;
};

// Views and copies of queries within each other can multiply past the bound of the package, which SQLite lacks. Its
// README tells of it under "Limits".
const isTooLarge = (failure) => (failure?.message ?? '').startsWith('statement is too large');

// Of a compound within a query with windows, sqlite3 looks through the last query alone for functions over the rows that
// the query around gathers, and refuses one in the others. The package computes it. Its README tells of it under "An
// aggregate in a compound within a query with windows".
const isAggregateMissedInCompound = (statement, { packageAnswer, differences: [difference = ''] }) =>
{
  const faults = isChange(statement) ? 'misuse of aggregate|\\d+ columns assigned 1 values' : 'misuse of aggregate';

  return packageAnswer.failure?.stage !== 'preparing' &&
    new RegExp(`\\nsqlite3 fails preparing with 1: (?:${faults})`, 'u').test(difference) &&
    hasWindow(statement) && /\b(?:UNION|INTERSECT|EXCEPT)\b/u.test(statement);
};

// sqlite3 leaves out the ORDER BY of a query behind FROM that nobody sees before it looks for such a fault in it. The
// README of the planner tells of it under "A fault in an order that nobody sees". The order can stand in a view, so this
// goes by the message alone.
const isUnseenFault = ({ isTaken, packageAnswer: { failure } }) =>
  isTaken && failure?.stage === 'preparing' && isOfUnneededValue(failure.message);

const compareQueryWith = (canHaveOtherSets) => async (session, statement) =>
{
  const answer = await compareStatement(session, statement, {
    adaptFailure: adaptFailureOf(statement),
    toComparedPlan: (plan) => withFirstNumbers(canHaveOtherSets(statement) ? withReusedSets(plan) : plan),
  });
  const { failure } = answer.packageAnswer;
  const isKnown = isFoundLate(failure, statement) || isUnseenFault(answer) || isTooLarge(failure) ||
    isAggregateMissedInCompound(statement, answer);

  // A change that only one side takes, or that fails once it runs, leaves other rows and counters behind.
  return isKnown
    ? { isTaken: false, differences: [], isLast: answer.differences.length > 0 && isChange(statement) }
    : answer;
};

const compareQuery = compareQueryWith(canConfuseSets);

// The text of a query over views does not show how many queries there are.
const compareQueryOfViews = compareQueryWith(() => true);

// The rows of the table are compared behind the change.
const compareRowsBehind = async (session, statement, { compared, table }) =>
{
  const { isTaken, rows, differences, isLast } = await compareReadBehind(session, {
    statement: statement,
    compared: compared,
    read: readTable(table),
  });
  const canBeRandom = canGiveRandomRowid(table, rows);

  // One INSERT can write the highest rowid and go on behind it.
  if (canBeRandom && statement.includes('INSERT'))
  {
    return { isTaken: isTaken, differences: [], isLast: true };
  }

  return { isTaken: isTaken, differences: differences, isLast: isLast || canBeRandom };
};

const compareChange = async (session, statement, table) =>
{
  const compared = await compareStatement(session, statement, { adaptFailure: adaptFailureOf(statement) });

  return compareRowsBehind(session, statement, { compared: compared, table: table });
};

// The same for a change of one of several tables, up to the first that is not the same.
const compareChangeOfOne = async (session, statement, { tables }) =>
{
  let compared = await compareQueryOfViews(session, statement);

  for (const table of listStoredTables(tables))
  {
    if (compared.isLast)
    {
      break;
    }

    compared = await compareRowsBehind(session, statement, { compared: compared, table: table });
  }

  return compared;
};

const buildTableOfQuery = (random, database, encoding) =>
{
  return `CREATE TABLE made AS ${buildNamedQueryWithoutFault(random, database, encoding)}`;
};

// The new table is compared with its rowids and with the text of its statement, and is gone before the next one.
const compareTableOfQuery = async (session, statement) =>
{
  await compareStatement(session, 'DROP TABLE IF EXISTS made');
  const compared = await compareQueryOfViews(session, statement);

  if (!compared.isTaken)
  {
    return compared;
  }

  const read = "SELECT sql FROM sqlite_schema WHERE name = 'made'";
  const named = await compareReadBehind(session, { statement: statement, compared: compared, read: read });

  return named.isLast
    ? named
    : compareReadBehind(session, { statement: statement, compared: named, read: 'SELECT rowid, * FROM made' });
};

// The openDatabase of a kind whose statements come from build, each held to sqlite3 by compare. The statistics that
// each side writes itself come before the first one.
const compareEach = (build, compare) => (session, { random, database, encoding }) =>
{
  let analysis = database.analysis.length === 0 ? [] : [...database.analysis, ...withoutPlans([statisticsOf()])];

  return async () =>
  {
    const differences = await findDifferences(session, analysis);
    analysis = [];

    // Over other statistics the two sides plan otherwise.
    return differences.length > 0
      ? { isTaken: false, differences: differences, isLast: true }
      : compare(session, build(random, database, encoding), database);
  };
};

const overTables = { unit: 'table', databaseCount: 150, statementCount: 40, fewestTaken: 0.5 };
const overDatabases = { unit: 'database', databaseCount: 75, statementCount: 40, fewestTaken: 0.4 };

// As random-sessions.mjs has a kind.
export const statementSessionKinds = [
  {
    ...overTables,
    name: 'statements over one table',
    buildDatabase: buildTable,
    openDatabase: compareEach(buildStatement, compareQuery),
  },
  {
    ...overTables,
    name: 'searches over one table',
    buildDatabase: buildIndexedTable,
    openDatabase: compareEach(buildStatement, compareQuery),
  },
  {
    ...overTables,
    name: 'changes over one table',
    fewestTaken: 0.4,
    buildDatabase: buildConstrainedTable,
    openDatabase: compareEach(buildChange, compareChange),
  },
  {
    ...overDatabases,
    name: 'changes with queries',
    fewestTaken: 0.3,
    buildDatabase: buildViewedTables,
    openDatabase: compareEach(buildChangeWithQueries, compareChangeOfOne),
  },
  {
    ...overDatabases,
    name: 'joins',
    buildDatabase: buildJoinedTables,
    openDatabase: compareEach(buildJoin, compareQuery),
  },
  {
    ...overDatabases,
    name: 'queries over virtual tables',
    buildDatabase: buildJoinedTables,
    openDatabase: compareEach(buildVirtualQuery, compareQuery),
  },
  {
    ...overDatabases,
    name: 'queries over queries',
    buildDatabase: buildJoinedTables,
    openDatabase: compareEach(buildDerivedQuery, compareQuery),
  },
  {
    ...overDatabases,
    name: 'queries over views and common tables',
    buildDatabase: buildViewedTables,
    openDatabase: compareEach(buildNamedQuery, compareQueryOfViews),
  },
  {
    ...overDatabases,
    name: 'tables of queries',
    databaseCount: 40,
    buildDatabase: buildViewedTables,
    openDatabase: compareEach(buildTableOfQuery, compareTableOfQuery),
  },
  {
    ...overDatabases,
    name: 'compounds of queries',
    databaseCount: 40,
    // A view that fails takes each statement over it along.
    fewestTaken: 0.2,
    buildDatabase: buildCompoundViews,
    openDatabase: compareEach(buildCompoundQuery, compareQueryOfViews),
  },
  {
    ...overDatabases,
    name: 'recursive queries',
    databaseCount: 40,
    buildDatabase: buildRecursiveViews,
    openDatabase: compareEach(buildRecursiveQuery, compareQueryOfViews),
  },
  {
    ...overDatabases,
    name: 'queries over windows',
    buildDatabase: buildWindowViews,
    openDatabase: compareEach(buildWindowQuery, compareQueryOfViews),
  },
  {
    ...overDatabases,
    name: 'changes with windows',
    databaseCount: 40,
    fewestTaken: 0.3,
    buildDatabase: buildViewedTables,
    openDatabase: compareEach(buildChangeWithWindows, compareChangeOfOne),
  },
  {
    ...overTables,
    name: 'windows over many rows',
    databaseCount: 6,
    statementCount: 25,
    buildDatabase: buildTableOfManyRows,
    openDatabase: compareEach(buildQueryOfManyRows, compareQuery),
  },
  {
    ...overTables,
    name: 'searches with samples',
    buildDatabase: buildSampledTable,
    openKindSession: openSamplingSession,
    openDatabase: compareEach(buildStatement, compareQuery),
  },
  {
    ...overDatabases,
    name: 'joins with samples',
    buildDatabase: buildSampledJoinedTables,
    openKindSession: openSamplingSession,
    openDatabase: compareEach(buildJoin, compareQuery),
  },
  {
    ...overDatabases,
    name: 'queries over virtual tables with samples',
    buildDatabase: buildSampledJoinedTables,
    openKindSession: openSamplingSession,
    openDatabase: compareEach(buildVirtualQuery, compareQuery),
  },
];
