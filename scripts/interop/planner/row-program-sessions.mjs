import { buildProgramSchema, buildProgramStatement } from './row-programs.mjs';
import { compareStatement, findCheckDifference, isInTransaction } from './sessions.mjs';

// Sessions of random changes over tables with triggers and foreign keys. Behind each statement the rows of every table
// are compared, the counters, and what PRAGMA foreign_key_check of sqlite3 finds in the file of either side.

// The two failures of the package alone, both over a table WITHOUT ROWID whose primary key has several columns. That key
// is taken again behind REPLACE, or a UNIQUE column is whose row a trigger keeps by RAISE(IGNORE). The README of the
// package says why.
const isKeyTakenAgain = (difference, { tables, setup }) =>
{
  const failure = 'the package fails running with';
  const ofKey = new RegExp(`${failure} 1555: UNIQUE constraint failed: (\\w+)\\.a, \\1\\.b$`, 'mu').exec(difference);
  const ofColumn = setup.some((creation) => creation.includes('RAISE(IGNORE)'))
    ? new RegExp(`${failure} 2067: UNIQUE constraint failed: (\\w+)\\.b$`, 'mu').exec(difference)
    : null;
  const name = (ofKey ?? ofColumn)?.[1];

  return tables.some((table) => table.isKeyless && table.keys[0].length > 1 && table.name === name);
};

const findKeyDifference = async (session) =>
{
  if (await isInTransaction(session))
  {
    return [];
  }

  return findCheckDifference(session.inspector, '.mode quote --limits off\nPRAGMA foreign_key_check;');
};

const openSchema = async (session, { random, database: schema }) =>
{
  const reads = [...schema.tables.map((table) => table.reads), 'SELECT * FROM log', 'SELECT * FROM sqlite_sequence'];
  const settings = ['PRAGMA foreign_keys = 1', 'PRAGMA recursive_triggers = 1'].filter(() => random.pickBelow(3) > 0);
  let place = -1;

  for (const setting of settings)
  {
    await compareStatement(session, setting);
  }

  return async () =>
  {
    place += 1;
    const statement = buildProgramStatement(random, schema);
    const changed = await compareStatement(session, statement, { isPlanLeftOut: schema.showsChanges });

    if (changed.differences.some((difference) => isKeyTakenAgain(difference, schema)))
    {
      return { isTaken: false, differences: [], isLast: true };
    }

    const read = await compareStatement(session, reads.join('; '), { isPlanLeftOut: true });
    const found = [...changed.differences, ...read.differences, ...(await findKeyDifference(session))];
    const differences = found.length === 0 ? [] : [`statement ${place}: ${statement}\n${found.join('\n')}`];

    // Behind a difference the two sides are not the same any more.
    return { isTaken: changed.isTaken, differences: differences, isLast: differences.length > 0 };
  };
};

// As random-sessions.mjs has a kind.
export const rowProgramSessionKind = {
  name: 'changes that set off triggers and foreign keys',
  unit: 'schema',
  databaseCount: 60,
  statementCount: 40,
  fewestTaken: 0.4,
  buildDatabase: buildProgramSchema,
  openDatabase: openSchema,
};
