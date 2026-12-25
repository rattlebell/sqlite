import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareStatement } from '../../planner/sessions.mjs';
import { buildChange, buildStatement } from '../../planner/statements.mjs';
import { buildConstrainedTable, buildTable } from '../../planner/tables.mjs';
import { decodeStatement } from '../../syntax/questions.mjs';

const HIGHEST_ROWID_WORD = 'i:9223372036854775807';

// Every row of a table, with its rowid where it has one.
const readTable = ({ source, keys }) =>
{
  return `SELECT ${keys.includes('rowid') ? 'rowid, ' : ''}* FROM ${source}`;
};

// Each comparison gives { isTaken, differences, isLast }, where isLast ends the statements over the table.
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
  const differences = [
    ...changed.differences,
    ...read.differences.map((difference) => `${decodeStatement(statement)}\n${difference}`),
  ];
  // Behind a difference the two tables are not the same any more, and behind the highest rowid the next is random.
  const isLast = differences.length > 0 || read.rows.some((row) => row.split(',').includes(HIGHEST_ROWID_WORD));

  return { isTaken: changed.isTaken, differences: differences, isLast: isLast };
};

// The openDatabase of a kind whose statements come from build, each held to sqlite3 by compare.
const compareEach = (build, compare) => (session, { random, database, encoding }) =>
  () => compare(session, build(random, database, encoding), database);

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
    name: 'changes over one table',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.4,
    buildDatabase: buildConstrainedTable,
    openDatabase: compareEach(buildChange, compareChange),
  },
]);
