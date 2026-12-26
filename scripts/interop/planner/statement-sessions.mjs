import { buildJoin } from './joins.mjs';
import { withReusedSets } from './plan-lines.mjs';
import {
  compareReadBehind, compareStatement, findDifferences, openSamplingSession, withoutPlans,
} from './sessions.mjs';
import { statisticsOf } from './sql-parts.mjs';
import { buildChange, buildStatement, canGiveRandomRowid, readTable } from './statements.mjs';
import {
  buildConstrainedTable, buildIndexedTable, buildJoinedTables, buildSampledJoinedTables, buildSampledTable, buildTable,
} from './tables.mjs';
import { buildVirtualQuery } from './virtual-sources.mjs';

// Sessions of random queries and changes over tables that stay as they were made.

// sqlite3 finds an aggregate of a query around where that has none, and a query of several columns in the place of one
// value, only once it writes the program for it: never where nobody needs the value, such as behind EXISTS, and else
// behind any fault it met before. The package finds it as it binds the statement. The README of sqlite_schema tells of
// it as "A fault in a value nobody needs".
const isFoundLate = (failure, statement) =>
{
  const message = failure?.message ?? '';

  return message.startsWith('misuse of aggregate') ||
    (message.startsWith('sub-select returns') && statement.includes('EXISTS'));
};

// sqlite3 plans a query before it looks at the clauses behind it or at the queries within it, and the package plans
// nothing before every name of the statement is bound. So of an INDEXED BY that does not serve and a faulty clause it
// reports the other one.
const adaptFailure = (sqliteFailure, packageFailure) =>
{
  const isOtherFault = sqliteFailure.message === 'no query solution' && packageFailure?.stage === 'preparing';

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

const compareQuery = async (session, statement) =>
{
  const answer = await compareStatement(session, statement, {
    adaptFailure: adaptFailure,
    toComparedPlan: canConfuseSets(statement) ? withReusedSets : undefined,
  });

  return isFoundLate(answer.packageAnswer.failure, statement) ? { isTaken: false, differences: [] } : answer;
};

// The rows of the table are compared behind the change.
const compareChange = async (session, statement, table) =>
{
  const compared = await compareStatement(session, statement, { adaptFailure: adaptFailure });
  const { isTaken, rows, differences, isLast } = await compareReadBehind(session, {
    statement: statement,
    compared: compared,
    read: readTable(table),
  });
  const canBeRandom = canGiveRandomRowid(table, rows);

  // One INSERT can write the highest rowid and go on behind it.
  if (canBeRandom && statement.startsWith('INSERT'))
  {
    return { isTaken: isTaken, differences: [], isLast: true };
  }

  return { isTaken: isTaken, differences: differences, isLast: isLast || canBeRandom };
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

// As random-sessions.mjs has a kind.
export const statementSessionKinds = [
  {
    name: 'statements over one table',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.5,
    buildDatabase: buildTable,
    openDatabase: compareEach(buildStatement, compareQuery),
  },
  {
    name: 'searches over one table',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.5,
    buildDatabase: buildIndexedTable,
    openDatabase: compareEach(buildStatement, compareQuery),
  },
  {
    name: 'changes over one table',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.4,
    buildDatabase: buildConstrainedTable,
    openDatabase: compareEach(buildChange, compareChange),
  },
  {
    name: 'joins',
    unit: 'database',
    databaseCount: 75,
    statementCount: 40,
    fewestTaken: 0.4,
    buildDatabase: buildJoinedTables,
    openDatabase: compareEach(buildJoin, compareQuery),
  },
  {
    name: 'queries over virtual tables',
    unit: 'database',
    databaseCount: 75,
    statementCount: 40,
    fewestTaken: 0.4,
    buildDatabase: buildJoinedTables,
    openDatabase: compareEach(buildVirtualQuery, compareQuery),
  },
  {
    name: 'searches with samples',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.5,
    buildDatabase: buildSampledTable,
    openKindSession: openSamplingSession,
    openDatabase: compareEach(buildStatement, compareQuery),
  },
  {
    name: 'joins with samples',
    unit: 'database',
    databaseCount: 75,
    statementCount: 40,
    fewestTaken: 0.4,
    buildDatabase: buildSampledJoinedTables,
    openKindSession: openSamplingSession,
    openDatabase: compareEach(buildJoin, compareQuery),
  },
  {
    name: 'queries over virtual tables with samples',
    unit: 'database',
    databaseCount: 75,
    statementCount: 40,
    fewestTaken: 0.4,
    buildDatabase: buildSampledJoinedTables,
    openKindSession: openSamplingSession,
    openDatabase: compareEach(buildVirtualQuery, compareQuery),
  },
];
