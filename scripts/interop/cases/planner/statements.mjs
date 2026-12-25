import { buildJoin } from '../../planner/joins.mjs';
import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareStatement } from '../../planner/sessions.mjs';
import { buildChange, buildStatement, canGiveRandomRowid, readTable } from '../../planner/statements.mjs';
import { buildConstrainedTable, buildIndexedTable, buildJoinedTables, buildTable } from '../../planner/tables.mjs';
import { decodeStatement } from '../../syntax/questions.mjs';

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

// The openDatabase of a kind whose statements come from build, each held to sqlite3 by compare.
const compareEach = (build, compare) => (session, { random, database, encoding }) =>
  () => compare(session, build(random, database, encoding), database);

// As random-sessions.mjs has a kind. The cases of the commands connection run them too.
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
];

export const plannerStatementCases = createSessionCases({
  commandSet: 'planner',
  firstSeed: 0,
  kinds: statementSessionKinds,
});
