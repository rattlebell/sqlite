import { expectAnswer } from '../../bench.mjs';
import { createSessionCases } from '../../planner/random-sessions.mjs';
import { buildProgramSchema, buildProgramStatement } from '../../planner/row-programs.mjs';
import { compareStatement, openPlannerSession, PACKAGE_DATABASE } from '../../planner/sessions.mjs';

// Sessions of random changes over tables with triggers and foreign keys. Behind each statement the rows of every table
// are compared, the counters, and what PRAGMA foreign_key_check of sqlite3 finds in the file of either side.

// The one failure of the package alone: a primary key of a table WITHOUT ROWID that is taken again behind REPLACE. Its
// README says why.
const isKeyTakenAgain = (difference, { tables }) =>
{
  const failure = /the package fails running with 1555: UNIQUE constraint failed: (\w+)\.a, \1\.b$/mu.exec(difference);

  return failure !== null && tables.some((table) => table.isKeyless && table.name === failure[1]);
};

const isInTransaction = async ({ sqlite }) =>
{
  if ((await sqlite.ask('BEGIN;')) !== '')
  {
    return true;
  }

  await expectAnswer(sqlite, 'ROLLBACK;', '');

  return false;
};

// checker is a sqlite3 of its own over the file of the package, which sees what is committed there.
const openCheckedSession = async (bench) =>
{
  const session = await openPlannerSession(bench);
  const checker = bench.startSqlite({ databaseName: PACKAGE_DATABASE });
  await expectAnswer(checker, '.mode quote --limits off\n.headers off', '');

  return { ...session, checker: checker };
};

const findKeyDifference = async (session) =>
{
  if (await isInTransaction(session))
  {
    return [];
  }

  const check = 'PRAGMA foreign_key_check;';
  // A failure of the check names the line of the input that it stands in.
  const [found, packageFound] = [await session.sqlite.ask(check), await session.checker.ask(check)]
    .map((answer) => answer.replace(/ near line \d+/u, ''));

  return found === packageFound ? [] : [`${check}\nsqlite3 finds\n${found}\nand for the package\n${packageFound}`];
};

const compareChanges = async (session, { random, schema, statementCount }) =>
{
  const reads = [...schema.tables.map((table) => table.reads), 'SELECT * FROM log', 'SELECT * FROM sqlite_sequence'];
  const isPlanLeftOut = schema.showsChanges || schema.pointsByRowid;
  const settings = ['PRAGMA foreign_keys = 1', 'PRAGMA recursive_triggers = 1'].filter(() => random.pickBelow(3) > 0);
  let takenCount = 0;

  for (const setting of settings)
  {
    await compareStatement(session, setting);
  }

  for (let i = 0; i < statementCount; i += 1)
  {
    const statement = buildProgramStatement(random, schema);
    const { isTaken, difference } = await compareStatement(session, statement, { isPlanLeftOut: isPlanLeftOut });

    if (difference !== null && isKeyTakenAgain(difference, schema))
    {
      break;
    }

    const read = await compareStatement(session, reads.join('; '), { isPlanLeftOut: true });
    const differences = [difference, read.difference].filter((text) => text !== null);
    differences.push(...(await findKeyDifference(session)));
    takenCount += isTaken ? 1 : 0;

    // Behind a difference the two sides are not the same any more.
    if (differences.length > 0)
    {
      return { takenCount: takenCount, differences: [`statement ${i}: ${statement}\n${differences.join('\n')}`] };
    }
  }

  return { takenCount: takenCount, differences: [] };
};

const compareOverSchema = async (session, { random, database: schema, statementCount }) =>
{
  await session.checker.ask(`.open ${PACKAGE_DATABASE}`);
  const compared = await compareChanges(session, { random: random, schema: schema, statementCount: statementCount });
  // What is open is taken back, so that the file of the package is whole.
  await compareStatement(session, 'ROLLBACK');

  return compared;
};

export const plannerRowProgramSessionCases = createSessionCases([
  {
    name: 'changes that set off triggers and foreign keys',
    unit: 'schema',
    databaseCount: 60,
    statementCount: 40,
    fewestTaken: 0.4,
    buildDatabase: buildProgramSchema,
    openSession: openCheckedSession,
    compareOver: compareOverSchema,
  },
]);
