import { test } from 'node:test';

import { openBench, shortenAroundDifference } from './bench.mjs';
import { journalCases } from './cases/journals.mjs';
import { lockCases } from './cases/locks.mjs';
import { pageCases } from './cases/pages.mjs';
import { walCases } from './cases/wal.mjs';

const [sqlite3, testProgram] = process.argv.slice(2);

// A case is { name, run }, where run takes a bench and throws where an answer is not what it has to be.
for (const testCase of [...pageCases, ...journalCases, ...lockCases, ...walCases])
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
