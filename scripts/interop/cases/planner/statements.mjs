import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareStatement } from '../../planner/sessions.mjs';
import { buildChange, buildStatement } from '../../planner/statements.mjs';
import { buildConstrainedTable, buildIndexedTable, buildTable } from '../../planner/tables.mjs';
import { decodeStatement } from '../../syntax/questions.mjs';

// Left out until the planner weighs an index that a statement builds for itself: SQLite takes none for a single table,
// but the way over it changes which other ways stay in the list, and in which order. whereLoopAddBtree in where.c.
const settings = ['PRAGMA automatic_index = OFF;'];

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

// Each comparison gives { isTaken, differences, isLast }, where isLast ends the statements over the table.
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
  const differences = [
    ...(difference === null ? [] : [difference]),
    ...(read.difference === null ? [] : [`${decodeStatement(statement)}\n${read.difference}`]),
  ];
  // Behind a difference the two tables are not the same any more.
  const isLast = differences.length > 0 || read.rows.some((row) => row.split(',').some(isNearHighestRowid));

  return { isTaken: isTaken, differences: differences, isLast: isLast };
};

// Runs statements of build over one table, each held to sqlite3 by compare.
const compareOverTable = (build, compare) =>
  async (session, { random, database: table, encoding, statementCount }) =>
  {
    const differences = [];
    let takenCount = 0;

    for (let i = 0; i < statementCount; i += 1)
    {
      const compared = await compare(session, build(random, table, encoding), table);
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
    settings: settings,
    buildDatabase: buildTable,
    compareOver: compareOverTable(buildStatement, compareQuery),
  },
  {
    name: 'searches over one table',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.5,
    settings: settings,
    buildDatabase: buildIndexedTable,
    compareOver: compareOverTable(buildStatement, compareQuery),
  },
  {
    name: 'changes over one table',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.4,
    settings: settings,
    buildDatabase: buildConstrainedTable,
    compareOver: compareOverTable(buildChange, compareChange),
  },
]);
