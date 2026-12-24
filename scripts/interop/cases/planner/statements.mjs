import { buildJoin } from '../../planner/joins.mjs';
import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareStatement } from '../../planner/sessions.mjs';
import { buildChange, buildStatement } from '../../planner/statements.mjs';
import { buildConstrainedTable, buildIndexedTable, buildJoinedTables, buildTable } from '../../planner/tables.mjs';
import { decodeStatement } from '../../syntax/questions.mjs';

const HIGHEST_ROWID = 9223372036854775807n;
const MOST_ROWS_OF_INSERT = 5n;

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
  const { isTaken, difference } = await compareStatement(session, statement);

  return { isTaken: isTaken, differences: difference === null ? [] : [difference], isLast: false };
};

// The rows of the table are compared behind the change.
const compareChange = async (session, statement, table) =>
{
  const { isTaken, difference } = await compareStatement(session, statement);
  const read = await compareStatement(session, readTable(table));
  const canBeRandom = read.rows.some((row) => row.split(',').some(isNearHighestRowid));

  // One INSERT can write the highest rowid and go on behind it.
  if (canBeRandom && statement.startsWith('INSERT'))
  {
    return { isTaken: isTaken, differences: [], isLast: true };
  }

  const differences = [
    ...(difference === null ? [] : [difference]),
    ...(read.difference === null ? [] : [`${decodeStatement(statement)}\n${read.difference}`]),
  ];

  // Behind a difference the two tables are not the same any more.
  return { isTaken: isTaken, differences: differences, isLast: differences.length > 0 || canBeRandom };
};

// Runs statements of build over one database, each held to sqlite3 by compare.
const compareOverDatabase = (build, compare) =>
  async (session, { random, database, encoding, statementCount }) =>
  {
    const differences = [];
    let takenCount = 0;

    for (let i = 0; i < statementCount; i += 1)
    {
      const compared = await compare(session, build(random, database, encoding), database);
      takenCount += compared.isTaken ? 1 : 0;
      differences.push(...compared.differences);

      if (compared.isLast)
      {
        break;
      }
    }

    return { takenCount: takenCount, differences: differences };
  };

export const plannerStatementCases = createSessionCases([
  {
    name: 'statements over one table',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.5,
    buildDatabase: buildTable,
    compareOver: compareOverDatabase(buildStatement, compareQuery),
  },
  {
    name: 'searches over one table',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.5,
    buildDatabase: buildIndexedTable,
    compareOver: compareOverDatabase(buildStatement, compareQuery),
  },
  {
    name: 'changes over one table',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.4,
    buildDatabase: buildConstrainedTable,
    compareOver: compareOverDatabase(buildChange, compareChange),
  },
  {
    name: 'joins',
    unit: 'database',
    databaseCount: 75,
    statementCount: 40,
    fewestTaken: 0.4,
    buildDatabase: buildJoinedTables,
    compareOver: compareOverDatabase(buildJoin, compareQuery),
  },
]);
