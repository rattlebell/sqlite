import assert from 'node:assert/strict';

import { expectNoDifferences } from '../../differences.mjs';
import { encodings } from '../../layouts.mjs';
import { checkPackageDatabase, compareStatement, openPlannerSession, startDatabase } from '../../planner/sessions.mjs';
import { buildStatement } from '../../planner/statements.mjs';
import { buildTable } from '../../planner/tables.mjs';
import { createSeedCases } from '../../topics.mjs';

const TABLE_COUNT = 150;
const STATEMENTS_PER_TABLE = 40;

// The smallest share of the statements that is taken, so that the comparison is one of rows and not of refusals.
const FEWEST_TAKEN = 0.5;

// Another seed than 0 tries statements that no run before had: PLANNER_SEED=7 scripts/check-against-sqlite.sh
const firstSeed = Number(process.env.PLANNER_SEED ?? 0);

const compareRandomStatements = async (bench, { seed, random, encoding }) =>
{
  const session = await openPlannerSession(bench);
  const differences = [];
  let takenCount = 0;

  for (let i = 0; i < TABLE_COUNT; i += 1)
  {
    bench.restartSteps(`seed ${seed}`, `table ${i}`);
    const table = buildTable(random, encoding);
    await startDatabase(session, { encoding: encoding, setup: table.setup });

    for (let j = 0; j < STATEMENTS_PER_TABLE; j += 1)
    {
      const { isTaken, difference } = await compareStatement(session, buildStatement(random, table, encoding));
      takenCount += isTaken ? 1 : 0;

      if (difference !== null)
      {
        differences.push(`seed ${seed}, table ${i} in ${encoding}: ${table.setup.join(';\n')}\n${difference}`);
      }
    }

    await checkPackageDatabase(session);
  }

  bench.restartSteps(`seed ${seed}`);
  expectNoDifferences(differences);
  const statementCount = TABLE_COUNT * STATEMENTS_PER_TABLE;
  assert.ok(
    takenCount >= FEWEST_TAKEN * statementCount,
    `sqlite3 takes only ${takenCount} of ${statementCount} statements`,
  );
};

export const plannerStatementCases = encodings.flatMap((encoding, i) =>
  createSeedCases(
    `planner: ${TABLE_COUNT * STATEMENTS_PER_TABLE} statements over one table, ${encoding}`,
    [firstSeed + i],
    (bench, { seed, random }) => compareRandomStatements(bench, { seed: seed, random: random, encoding: encoding }),
  ),
);
