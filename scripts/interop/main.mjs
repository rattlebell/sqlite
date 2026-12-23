import { damageCases } from './cases/damage.mjs';
import { journalCases } from './cases/journals.mjs';
import { lockCases } from './cases/locks.mjs';
import { pageCases } from './cases/pages.mjs';
import { rowCases } from './cases/rows.mjs';
import { walCases } from './cases/wal.mjs';
import { runCases } from './run-cases.mjs';

const [sqlite3, testProgram] = process.argv.slice(2);
const cases = [...pageCases, ...journalCases, ...lockCases, ...walCases, ...rowCases, ...damageCases];
const failureCount = await runCases(cases, { sqlite3: sqlite3, testProgram: testProgram }, console.log);

if (failureCount > 0)
{
  console.error(`interop: ${failureCount} of ${cases.length} cases failed`);
  process.exitCode = 1;
}
