import { openInspectedSession } from '../../planner/databases.mjs';
import { createSessionCases } from '../../planner/random-sessions.mjs';
import { buildProgramSchema, buildProgramStatement } from '../../planner/row-programs.mjs';
import {
  compareStatement, isInTransaction, PACKAGE_DATABASE, SQLITE_DATABASE,
} from '../../planner/sessions.mjs';

// Sessions of random changes over tables with triggers and foreign keys. Behind each statement the rows of every table
// are compared, the counters, and what PRAGMA foreign_key_check of sqlite3 finds in the file of either side.

// The one failure of the package alone: a primary key of a table WITHOUT ROWID that is taken again behind REPLACE. Its
// README says why.
const isKeyTakenAgain = (difference, { tables }) =>
{
  const failure = /the package fails running with 1555: UNIQUE constraint failed: (\w+)\.a, \1\.b$/mu.exec(difference);

  return failure !== null && tables.some((table) => table.isKeyless && table.name === failure[1]);
};

const findKeyDifference = async (session) =>
{
  if (await isInTransaction(session))
  {
    return [];
  }

  const check = 'PRAGMA foreign_key_check;';
  const checkFile = (file) => session.inspector.ask(`.open ${file}\n.mode quote --limits off\n${check}`);
  // A failure of the check names the line of the input that it stands in.
  const [found, packageFound] = [await checkFile(SQLITE_DATABASE), await checkFile(PACKAGE_DATABASE)]
    .map((answer) => answer.replace(/ near line \d+/u, ''));

  return found === packageFound ? [] : [`${check}\nsqlite3 finds\n${found}\nand for the package\n${packageFound}`];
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

// As random-sessions.mjs has a kind. The cases of the commands connection run it too.
export const rowProgramSessionKind = {
  name: 'changes that set off triggers and foreign keys',
  unit: 'schema',
  databaseCount: 60,
  statementCount: 40,
  fewestTaken: 0.4,
  buildDatabase: buildProgramSchema,
  openKindSession: openInspectedSession,
  openDatabase: openSchema,
};

export const plannerRowProgramSessionCases = createSessionCases({
  commandSet: 'planner',
  firstSeed: 0,
  kinds: [rowProgramSessionKind],
});
