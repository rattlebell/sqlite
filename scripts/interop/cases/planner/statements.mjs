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
  // Behind a difference the two tables are not the same any more, and behind the highest rowid the next is random.
  const isLast = differences.length > 0 || read.rows.some((row) => row.split(',').includes(HIGHEST_ROWID_WORD));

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
    buildDatabase: buildTable,
    compareOver: compareOverTable(buildStatement, compareQuery),
  },
  {
    name: 'changes over one table',
    unit: 'table',
    databaseCount: 150,
    statementCount: 40,
    fewestTaken: 0.4,
    buildDatabase: buildConstrainedTable,
    compareOver: compareOverTable(buildChange, compareChange),
  },
]);
