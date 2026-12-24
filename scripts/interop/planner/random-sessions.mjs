import assert from 'node:assert/strict';

import { expectNoDifferences } from '../differences.mjs';
import { encodings } from '../layouts.mjs';
import { createSeedCases } from '../topics.mjs';
import { findDamage, openPlannerSession, startDatabase } from './sessions.mjs';

// Sessions of random statements over random databases, on both sides. A kind of them is an entry:
// - name: what the statements are, in the name of the case.
// - unit: what a database is called in the steps and in a difference, such as table.
// - databaseCount and statementCount: how many databases, and how many statements over each.
// - fewestTaken: the smallest share of the statements that sqlite3 takes, so that the comparison is one of rows and not
//   of refusals.
// - settings: those of startDatabase, for a kind that needs any.
// - buildDatabase(random, encoding): a database, whose field setup holds the statements that fill it.
// - openSession(bench): the session, for a kind that needs more than openPlannerSession opens.
// - compareOver(session, { random, database, encoding, statementCount }): runs the statements over one database and
//   gives { takenCount, differences }. It leaves no transaction open in the package.

// Another seed than 0 tries statements that no run before had: PLANNER_SEED=7 scripts/check-against-sqlite.sh
const firstSeed = Number(process.env.PLANNER_SEED ?? 0);

const compareSessions = async (bench, kind, { seed, random, encoding }) =>
{
  const { unit, databaseCount, statementCount, fewestTaken, buildDatabase, compareOver } = kind;
  const { settings, openSession = openPlannerSession } = kind;
  const session = await openSession(bench);
  const differences = [];
  let takenCount = 0;

  for (let i = 0; i < databaseCount; i += 1)
  {
    bench.restartSteps(`seed ${seed}`, `${unit} ${i}`);
    const database = buildDatabase(random, encoding);
    await startDatabase(session, { encoding: encoding, setup: database.setup, settings: settings });
    const compared = await compareOver(session, {
      random: random, database: database, encoding: encoding, statementCount: statementCount,
    });
    takenCount += compared.takenCount;
    differences.push(...[...compared.differences, ...(await findDamage(session))].map((difference) =>
      `seed ${seed}, ${unit} ${i} in ${encoding}: ${database.setup.join(';\n')}\n${difference}`));
  }

  bench.restartSteps(`seed ${seed}`);
  expectNoDifferences(differences);
  const totalCount = databaseCount * statementCount;
  assert.ok(takenCount >= fewestTaken * totalCount, `sqlite3 takes only ${takenCount} of ${totalCount} statements`);
};

// A case for each kind in each encoding.
export const createSessionCases = (kinds) =>
{
  return kinds.flatMap((kind) => encodings.flatMap((encoding, i) =>
    createSeedCases(
      `planner: ${kind.databaseCount * kind.statementCount} ${kind.name}, ${encoding}`,
      [firstSeed + i],
      (bench, { seed, random }) => compareSessions(bench, kind, { seed: seed, random: random, encoding: encoding }),
    )));
};
