import { test } from 'node:test';

import { openBench, shortenAroundDifference } from './bench.mjs';
import { loadCases } from './case-files.mjs';

const [sqlite3, samplingSqlite3, testProgram] = process.argv.slice(2);
const programs = { sqlite3: sqlite3, samplingSqlite3: samplingSqlite3, testProgram: testProgram };

// A case is { name, run }, where run takes a bench and throws where an answer is not what it has to be.
for (const testCase of await loadCases(new URL('cases/', import.meta.url)))
{
  test(testCase.name, async (context) =>
  {
    const bench = await openBench(programs);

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
