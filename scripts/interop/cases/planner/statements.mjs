import { buildJoin } from '../../planner/joins.mjs';
import { withReusedSets } from '../../planner/plan-lines.mjs';
import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareStatement, findDifferences, withoutPlans } from '../../planner/sessions.mjs';
import { statisticsOf } from '../../planner/sql-parts.mjs';
import { buildChange, buildStatement, canGiveRandomRowid, readTable } from '../../planner/statements.mjs';
import { buildConstrainedTable, buildIndexedTable, buildJoinedTables, buildTable } from '../../planner/tables.mjs';
import { buildVirtualQuery } from '../../planner/virtual-sources.mjs';
import { decodeStatement } from '../../syntax/questions.mjs';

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

// Where a query stands within an expression, sqlite3 stops at the first fault before it and else goes on to the last
// one, and the package has another order for a few pairs of faults. Which one it reports is a matter of sqlite_schema.
const adaptQueryFailure = (statement) => (sqliteFailure, packageFailure) =>
{
  const areBothBound = sqliteFailure.stage === 'preparing' && packageFailure?.stage === 'preparing';
  const canHaveTwo = areBothBound && statement.includes('(SELECT');

  return canHaveTwo ? packageFailure : adaptFailure(sqliteFailure, packageFailure);
};

// sqlite3 looks for a set that it has written already only if the last one that it wrote can be the same, of which it
// keeps the number modulo 8. The package tells all sets apart, so that it writes some of them once more. The README of
// the package says so under "The set of an IN once more". A search by some values of a row in front of an IN makes a
// query with a number of its own, and so does each copy of it, so such an IN counts for two more here.
const canConfuseSets = (statement) =>
{
  const countOf = (pattern) => statement.match(pattern)?.length ?? 0;

  return countOf(/\b(?:SELECT|VALUES)\b/gu) + 2 * countOf(/\) IN \(SELECT\b/gu) > 8;
};

// Each comparison gives { isTaken, differences, isLast }, where isLast ends the statements over the database.
const compareQuery = async (session, statement) =>
{
  const answer = await compareStatement(session, statement, {
    adaptFailure: adaptQueryFailure(statement),
    toComparedPlan: canConfuseSets(statement) ? withReusedSets : undefined,
  });
  const isLeftOut = isFoundLate(answer.packageFailure, statement);
  const { isTaken, differences } = isLeftOut ? { isTaken: false, differences: [] } : answer;

  return { isTaken: isTaken, differences: differences, isLast: false };
};

// The rows of the table are compared behind the change.
const compareChange = async (session, statement, table) =>
{
  const changed = await compareStatement(session, statement, { adaptFailure: adaptFailure });
  const read = await compareStatement(session, readTable(table));
  const canBeRandom = canGiveRandomRowid(table, read.rows);

  // One INSERT can write the highest rowid and go on behind it.
  if (canBeRandom && statement.startsWith('INSERT'))
  {
    return { isTaken: changed.isTaken, differences: [], isLast: true };
  }

  const differences = [
    ...changed.differences,
    ...read.differences.map((difference) => `${decodeStatement(statement)}\n${difference}`),
  ];

  // Behind a difference the two tables are not the same any more.
  return { isTaken: changed.isTaken, differences: differences, isLast: differences.length > 0 || canBeRandom };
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

export const plannerStatementCases = createSessionCases([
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
]);
