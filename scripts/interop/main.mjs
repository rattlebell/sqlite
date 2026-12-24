import { test } from 'node:test';

import { openBench, shortenAroundDifference } from './bench.mjs';
import { changeCases } from './cases/changes.mjs';
import { damageCases } from './cases/damage.mjs';
import { aggregateCases } from './cases/functions/aggregates.mjs';
import { dateCases } from './cases/functions/dates.mjs';
import { formatCases } from './cases/functions/format.mjs';
import { mathCases } from './cases/functions/math.mjs';
import { registryCases } from './cases/functions/registry.mjs';
import { scalarCases } from './cases/functions/scalars.mjs';
import { windowCases } from './cases/functions/windows.mjs';
import { journalCases } from './cases/journals.mjs';
import { jsonAggregateCases } from './cases/json/aggregates.mjs';
import { jsonBuildingCases } from './cases/json/building.mjs';
import { jsonChangingCases } from './cases/json/changing.mjs';
import { jsonDamageCases } from './cases/json/damage.mjs';
import { jsonReadingCases } from './cases/json/reading.mjs';
import { jsonStatementCases } from './cases/json/statements.mjs';
import { jsonTableCases } from './cases/json/tables.mjs';
import { lockCases } from './cases/locks.mjs';
import { logCases } from './cases/logs.mjs';
import { pageCases } from './cases/pages.mjs';
import { plannerChangeCases } from './cases/planner/changes.mjs';
import { plannerExpressionCases } from './cases/planner/expressions.mjs';
import { plannerLockCases } from './cases/planner/locks.mjs';
import { plannerQueryCases } from './cases/planner/queries.mjs';
import { plannerRowProgramSessionCases } from './cases/planner/row_program_sessions.mjs';
import { plannerRowProgramCases } from './cases/planner/row_programs.mjs';
import { plannerStatementCases } from './cases/planner/statements.mjs';
import { rowCases } from './cases/rows.mjs';
import { schemaCases } from './cases/schema.mjs';
import { sortingCases } from './cases/sorting.mjs';
import { statementCases } from './cases/statements.mjs';
import { syntaxCases } from './cases/syntax.mjs';
import { valueCases } from './cases/values.mjs';
import { walCases } from './cases/wal.mjs';

const [sqlite3, testProgram] = process.argv.slice(2);
const cases = [
  ...pageCases,
  ...journalCases,
  ...lockCases,
  ...walCases,
  ...logCases,
  ...rowCases,
  ...damageCases,
  ...valueCases,
  ...sortingCases,
  ...syntaxCases,
  ...registryCases,
  ...scalarCases,
  ...mathCases,
  ...formatCases,
  ...dateCases,
  ...aggregateCases,
  ...windowCases,
  ...jsonReadingCases,
  ...jsonDamageCases,
  ...jsonChangingCases,
  ...jsonBuildingCases,
  ...jsonAggregateCases,
  ...jsonStatementCases,
  ...jsonTableCases,
  ...schemaCases,
  ...statementCases,
  ...changeCases,
  ...plannerExpressionCases,
  ...plannerQueryCases,
  ...plannerChangeCases,
  ...plannerRowProgramCases,
  ...plannerRowProgramSessionCases,
  ...plannerLockCases,
  ...plannerStatementCases,
];

// A case is { name, run }, where run takes a bench and throws where an answer is not what it has to be.
for (const testCase of cases)
{
  test(testCase.name, async (context) =>
  {
    const bench = await openBench({ sqlite3: sqlite3, testProgram: testProgram });

    try
    {
      await testCase.run(bench);
    }
    catch (error)
    {
      bench.steps.forEach((step) => context.diagnostic(shortenAroundDifference(step, '')));
      throw error;
    }
    finally
    {
      await bench.close();
    }
  });
}
