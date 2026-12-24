import assert from 'node:assert/strict';

import { expectAnswer } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { encodings } from '../../layouts.mjs';
import { buildProgramSchema, buildProgramStatement } from '../../planner/row_programs.mjs';
import {
  askForMissingPart,
  compareStatement,
  findDamage,
  openPlannerSession,
  PACKAGE_DATABASE,
  startDatabase,
} from '../../planner/sessions.mjs';
import { createSeedCases } from '../../topics.mjs';

// Sessions of random changes over tables with triggers and foreign keys. Behind each statement the rows of every table
// are compared, the counters, and what PRAGMA foreign_key_check of sqlite3 finds in the file of either side.

const SCHEMA_COUNT = 60;
const STATEMENTS_PER_SCHEMA = 40;
const FEWEST_TAKEN = 0.4;

// Another seed than 0 tries statements that no run before had: PLANNER_SEED=7 scripts/check-against-sqlite.sh
const firstSeed = Number(process.env.PLANNER_SEED ?? 0);

// The one refusal that no text of a statement shows: SQLite holds a row in place while a trigger runs, and the virtual
// machine of the package has no such lock.
const LOCKED_UPDATE = /changes the table of an UPDATE OR REPLACE/u;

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
const findKeyDifference = async (session, checker) =>
{
  if (await isInTransaction(session))
  {
    return [];
  }

  const check = 'PRAGMA foreign_key_check;';
  // A failure of the check names the line of the input that it stands in.
  const [found, packageFound] = [await session.sqlite.ask(check), await checker.ask(check)]
    .map((answer) => answer.replace(/ near line \d+/u, ''));

  return found === packageFound ? [] : [`${check}\nsqlite3 finds\n${found}\nand for the package\n${packageFound}`];
};

const compareOverSchema = async (session, checker, { random, schema }) =>
{
  const reads = [...schema.tables.map((table) => table.reads), 'SELECT * FROM log', 'SELECT * FROM sqlite_sequence'];
  const settings = ['PRAGMA foreign_keys = 1', 'PRAGMA recursive_triggers = 1'].filter(() => random.pickBelow(3) > 0);
  let takenCount = 0;

  for (const setting of settings)
  {
    await compareStatement(session, setting);
  }

  for (let i = 0; i < STATEMENTS_PER_SCHEMA; i += 1)
  {
    const statement = buildProgramStatement(random, schema);

    if (LOCKED_UPDATE.test(await askForMissingPart(session, statement)))
    {
      continue;
    }

    const { isTaken, difference } = await compareStatement(session, statement, { isPlanLeftOut: schema.showsChanges });

    if (difference !== null && isKeyTakenAgain(difference, schema))
    {
      break;
    }

    const read = await compareStatement(session, reads.join('; '), { isPlanLeftOut: true });
    const differences = [difference, read.difference].filter((text) => text !== null);
    differences.push(...(await findKeyDifference(session, checker)));
    takenCount += isTaken ? 1 : 0;

    // Behind a difference the two sides are not the same any more.
    if (differences.length > 0)
    {
      return { takenCount: takenCount, differences: [`statement ${i}: ${statement}\n${differences.join('\n')}`] };
    }
  }

  return { takenCount: takenCount, differences: [] };
};

const compareSessions = async (bench, { seed, random, encoding }) =>
{
  const session = await openPlannerSession(bench);
  const checker = bench.startSqlite({ databaseName: PACKAGE_DATABASE });
  await expectAnswer(checker, '.mode quote --limits off\n.headers off', '');
  const differences = [];
  let takenCount = 0;

  for (let i = 0; i < SCHEMA_COUNT; i += 1)
  {
    bench.restartSteps(`seed ${seed}`, `schema ${i}`);
    const schema = buildProgramSchema(random);
    await startDatabase(session, { encoding: encoding, setup: schema.setup });
    await checker.ask(`.open ${PACKAGE_DATABASE}`);
    const compared = await compareOverSchema(session, checker, { random: random, schema: schema });
    takenCount += compared.takenCount;
    // What is open is taken back, so that the file of the package is whole.
    await compareStatement(session, 'ROLLBACK');
    differences.push(...[...compared.differences, ...(await findDamage(session))].map((difference) =>
      `seed ${seed}, schema ${i} in ${encoding}: ${schema.setup.join(';\n')}\n${difference}`));
  }

  bench.restartSteps(`seed ${seed}`);
  expectNoDifferences(differences);
  const statementCount = SCHEMA_COUNT * STATEMENTS_PER_SCHEMA;
  assert.ok(
    takenCount >= FEWEST_TAKEN * statementCount,
    `sqlite3 takes only ${takenCount} of ${statementCount} statements`,
  );
};

export const plannerRowProgramSessionCases = encodings.flatMap((encoding, i) =>
  createSeedCases(
    `planner: ${SCHEMA_COUNT * STATEMENTS_PER_SCHEMA} changes that set off triggers and foreign keys, ${encoding}`,
    [firstSeed + i],
    (bench, { seed, random }) => compareSessions(bench, { seed: seed, random: random, encoding: encoding }),
  ));
