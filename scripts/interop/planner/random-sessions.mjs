import assert from 'node:assert/strict';

import { expectNoDifferences } from '../differences.mjs';
import { encodings } from '../layouts.mjs';
import { createSeedCases } from '../topics.mjs';
import { compareStatement, findDamage, openSession, startDatabase } from './sessions.mjs';

// Sessions of random statements over random databases, on both sides. A kind of them is an entry:
// - name: what the statements are, in the name of the case.
// - unit: what a database is called in the steps and in a difference, such as table.
// - databaseCount and statementCount: how many databases, and how many statements over each.
// - fewestTaken: the smallest share of the statements that sqlite3 takes, so that the comparison is one of rows and not
//   of refusals.
// - buildDatabase(random, encoding): a database, whose field setup holds the statements that fill it, and options, which
//   it can lack, further ones of startDatabase.
// - openKindSession(bench, commandSet): the session, for a kind that needs another one than openSession opens.
// - openDatabase(session, { random, database, encoding }): prepares the session for a database that both sides have
//   open, and gives compareNext(), which runs the next statement and gives { isTaken, differences, isLast }. isLast
//   ends the statements over the database, and can be missing where they go on, as in the answer of compareStatement.

// Another number than 0 tries statements that no run before had: PLANNER_SEED=7 scripts/check-against-sqlite.sh
export const seedShift = Number(process.env.PLANNER_SEED ?? 0);

const compareUpToLast = async (compareNext, statementCount) =>
{
  const differences = [];
  let takenCount = 0;

  for (let i = 0; i < statementCount; i += 1)
  {
    const compared = await compareNext();
    takenCount += compared.isTaken ? 1 : 0;
    differences.push(...compared.differences);

    if (compared.isLast)
    {
      break;
    }
  }

  return { takenCount: takenCount, differences: differences };
};

const compareSessions = async (bench, kind, { commandSet, seed, random, encoding }) =>
{
  const { unit, databaseCount, statementCount, fewestTaken, buildDatabase, openDatabase } = kind;
  const { openKindSession = openSession } = kind;
  const session = await openKindSession(bench, commandSet);
  const differences = [];
  let takenCount = 0;

  for (let i = 0; i < databaseCount; i += 1)
  {
    bench.restartSteps(`seed ${seed}`, `${unit} ${i}`);
    const database = buildDatabase(random, encoding);
    const { setup, options } = database;
    await startDatabase(session, { ...options, encoding: encoding, setup: setup });
    const compareNext = await openDatabase(session, { random: random, database: database, encoding: encoding });
    const compared = await compareUpToLast(compareNext, statementCount);
    // What is open is taken back, so that the file of the package is whole. Without a transaction both sides refuse it.
    await compareStatement(session, 'ROLLBACK');
    takenCount += compared.takenCount;
    differences.push(...[...compared.differences, ...(await findDamage(session))].map((difference) =>
      `seed ${seed}, ${unit} ${i} in ${encoding}: ${setup.join(';\n')}\n${difference}`));
  }

  bench.restartSteps(`seed ${seed}`);
  expectNoDifferences(differences);
  const totalCount = databaseCount * statementCount;
  assert.ok(takenCount >= fewestTaken * totalCount, `sqlite3 takes only ${takenCount} of ${totalCount} statements`);
};

// A case for each kind in each encoding, whose statements the package runs by a set of commands, as openSession has it.
export const createSessionCases = ({ commandSet, firstSeed, kinds }) =>
{
  return kinds.flatMap((kind) => encodings.flatMap((encoding, i) =>
    createSeedCases(
      `${commandSet}: ${kind.databaseCount * kind.statementCount} ${kind.name}, ${encoding}`,
      [firstSeed + seedShift + i],
      (bench, seeded) => compareSessions(bench, kind, { ...seeded, commandSet: commandSet, encoding: encoding }),
    )));
};
