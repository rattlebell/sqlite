import { createSessionCases } from '../../planner/random-sessions.mjs';
import { compareReadBehind, compareStatement } from '../../planner/sessions.mjs';
import { isPicked, repeatByWeight } from '../../random.mjs';
import { buildBoxTable } from '../../rtree/box-tables.mjs';
import { withoutMessageOfOtherRow } from '../../rtree/failures.mjs';
import { buildPolygonTable } from '../../rtree/polygon-tables.mjs';
import {
  buildFilledTable, TABLE_READS, treePageSizes, writeChange, writeQuery,
} from '../../rtree/table-statements.mjs';
import { encodeStatement } from '../../syntax/questions.mjs';

// Sessions of random changes and queries over a table that either sqlite3 or each side for itself has made. Behind each
// change the rows of the table and the bytes of its shadow tables are compared, and the counters, which tell how often
// each side wrote a node.

const MOST_ROWS = 300;

const transactionStatements = [
  'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT s', 'SAVEPOINT s', 'ROLLBACK TO s', 'ROLLBACK TO s', 'RELEASE s',
];

const buildDatabase = (random, buildTable) =>
{
  const table = buildTable(random);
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
  const compared = await compareStatement(session, statement, { adaptFailure: withoutMessageOfOtherRow });

  return compareReadBehind(session, {
    statement: statement,
    compared: compared,
    read: TABLE_READS,
    isPlanLeftOut: true,
  });
};

const steps = repeatByWeight([
  [5, { write: writeChange, compare: compareChange }],
  [3, { write: writeQuery, compare: compareStatement }],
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

const createKind = (name, buildTable) => ({
  name: name,
  unit: 'tree',
  databaseCount: 60,
  statementCount: 40,
  fewestTaken: 0.6,
  buildDatabase: (random) => buildDatabase(random, buildTable),
  openDatabase: openDatabase,
});

export const rtreeChangeCases = createSessionCases({
  commandSet: 'rtree',
  firstSeed: 0,
  kinds: [
    createKind('changes and queries', buildBoxTable),
    createKind('changes and queries of polygons', buildPolygonTable),
  ],
});
