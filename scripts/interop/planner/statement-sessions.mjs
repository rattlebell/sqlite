import { buildJoin } from './joins.mjs';
import {
  compareReadBehind, compareStatement, findDifferences, openSamplingSession, withoutPlans,
} from './sessions.mjs';
import { statisticsOf } from './sql-parts.mjs';
import { buildChange, buildStatement, canGiveRandomRowid, readTable } from './statements.mjs';
import {
  buildConstrainedTable, buildIndexedTable, buildJoinedTables, buildSampledJoinedTables, buildSampledTable, buildTable,
} from './tables.mjs';

// Sessions of random queries and changes over tables that stay as they were made.

// The database that compareEach hands over is no options of compareStatement.
const compareQuery = (session, statement) => compareStatement(session, statement);

// sqlite3 plans the query of an INSERT before it looks at the clauses behind it, and the package plans nothing before
// every name of the statement is bound. So of an INDEXED BY that does not serve and a faulty clause it reports the other
// one.
const adaptFailure = (sqliteFailure, packageFailure) =>
{
  const isOtherFault = sqliteFailure.message === 'no query solution' && packageFailure?.stage === 'preparing';

  return isOtherFault ? packageFailure : sqliteFailure;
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
];
