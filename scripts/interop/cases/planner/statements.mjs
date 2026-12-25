import { buildJoin } from '../../planner/joins.mjs';
import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareStatement, findDifferences, withoutPlans } from '../../planner/sessions.mjs';
import { buildChange, buildStatement } from '../../planner/statements.mjs';
import { buildConstrainedTable, buildIndexedTable, buildJoinedTables, buildTable } from '../../planner/tables.mjs';
import { decodeStatement } from '../../syntax/questions.mjs';

const HIGHEST_ROWID = 9223372036854775807n;
const MOST_ROWS_OF_INSERT = 5n;
const STATISTICS_QUERY = 'SELECT rowid, * FROM sqlite_stat1';

// Whether an INSERT can come to the highest rowid and go on behind it, where the next one is random. word is a value of
// a row as compareStatement gives it.
const isNearHighestRowid = (word) =>
{
  return /^i:\d+$/u.test(word) && HIGHEST_ROWID - BigInt(word.slice(2)) < MOST_ROWS_OF_INSERT;
};

// Every row of a table, with its rowid where it has one.
const readTable = ({ name, keys }) =>
{
  return `SELECT ${keys.includes('rowid') ? 'rowid, ' : ''}* FROM ${name}`;
};

// Each comparison gives { isTaken, differences, isLast }, where isLast ends the statements over the database.
const compareQuery = async (session, statement) =>
{
  const { isTaken, differences } = await compareStatement(session, statement);

  return { isTaken: isTaken, differences: differences, isLast: false };
};

// The rows of the table are compared behind the change.
const compareChange = async (session, statement, table) =>
{
  const changed = await compareStatement(session, statement);
  const read = await compareStatement(session, readTable(table));
  const canBeRandom = read.rows.some((row) => row.split(',').some(isNearHighestRowid));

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
  let analysis = database.analysis.length === 0 ? [] : [...database.analysis, ...withoutPlans([STATISTICS_QUERY])];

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
]);
