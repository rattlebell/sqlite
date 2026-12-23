import { test } from 'node:test';

import { openBench, shortenAroundDifference } from './bench.mjs';
import { damageCases } from './cases/damage.mjs';
import { journalCases } from './cases/journals.mjs';
import { lockCases } from './cases/locks.mjs';
import { logCases } from './cases/logs.mjs';
import { pageCases } from './cases/pages.mjs';
import { programCases } from './cases/programs.mjs';
import { rowCases } from './cases/rows.mjs';
import { sortingCases } from './cases/sorting.mjs';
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
  ...programCases,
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
