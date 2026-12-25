import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareStatement } from '../../planner/sessions.mjs';
import { isPicked, repeatByWeight } from '../../random.mjs';
import { buildBoxTable } from '../../rtree/box-tables.mjs';
import {
  buildFilledTable, TABLE_READS, treePageSizes, writeChange, writeQuery,
} from '../../rtree/table-statements.mjs';
import { decodeStatement, encodeStatement } from '../../syntax/questions.mjs';

// Sessions of random changes and queries over a table that either sqlite3 or each side for itself has made. Behind each
// change the rows of the table and the bytes of its shadow tables are compared, and the counters, which tell how often
// each side wrote a node.

const MOST_ROWS = 300;

const transactionStatements = [
  'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT s', 'SAVEPOINT s', 'ROLLBACK TO s', 'ROLLBACK TO s', 'RELEASE s',
];

const buildDatabase = (random) =>
{
  const table = buildBoxTable(random);
  const creation = buildFilledTable(random, table, MOST_ROWS).map(encodeStatement);
  const isMadeBefore = isPicked(random, 2);

  return {
    table: table,
    options: { pageSize: random.pickFrom(treePageSizes) },
    setup: isMadeBefore ? creation : [],
    // What each side runs first.
    firstStatements: isMadeBefore ? [] : creation,
  };
};

const compareChange = async (session, statement) =>
{
  const { isTaken, differences } = await compareStatement(session, statement);
  const read = await compareStatement(session, TABLE_READS, { isPlanLeftOut: true });
  const readDifferences = read.differences.map((difference) => `${decodeStatement(statement)}\n${difference}`);
  const found = [...differences, ...readDifferences];

  // Behind a difference the two tables are not the same any more.
  return { isTaken: isTaken, differences: found, isLast: found.length > 0 };
};

const compareQuery = async (session, statement) =>
{
  const { isTaken, differences } = await compareStatement(session, statement);

  return { isTaken: isTaken, differences: differences, isLast: false };
};

const steps = repeatByWeight([
  [5, { write: writeChange, compare: compareChange }],
  [3, { write: writeQuery, compare: compareQuery }],
  [1, { write: (random) => random.pickFrom(transactionStatements), compare: compareChange }],
]);

const openDatabase = async (session, { random, database: { table, firstStatements } }) =>
{
  const waiting = [...firstStatements];

  return () =>
  {
    if (waiting.length > 0)
    {
      return compareChange(session, waiting.shift());
    }

    const { write, compare } = random.pickFrom(steps);

    return compare(session, encodeStatement(write(random, table)));
  };
};

export const rtreeChangeCases = createSessionCases([
  {
    commandSet: 'rtree',
    name: 'changes and queries',
    unit: 'tree',
    databaseCount: 60,
    statementCount: 40,
    fewestTaken: 0.6,
    buildDatabase: buildDatabase,
    openDatabase: openDatabase,
  },
]);
