import { runBank } from '../bank.mjs';
import { checkDeaths } from '../deaths.mjs';
import { seedShift } from '../planner/random-sessions.mjs';
import { createSeedCases } from '../topics.mjs';

const kinds = [
  { name: 'come and go', killing: 'none', seeds: [0, 1, 2], lifeCount: 4, transactionCount: 150 },
  { name: 'are killed one by one', killing: 'some', seeds: [10, 11, 12], lifeCount: 12, transactionCount: 60 },
  { name: 'are killed at once', killing: 'all', seeds: [20, 21, 22], lifeCount: 24, transactionCount: 60 },
];

const deaths = [
  { name: 'beside a sqlite3', isWatched: true, checkpointMode: 'restart' },
  { name: 'beside nobody', isWatched: false, checkpointMode: 'truncate' },
];

export const bankCases = [
  ...kinds.flatMap(({ name, seeds, ...amount }) =>
    createSeedCases(
      `bank: three pagers and three sqlite3 over one log ${name}`,
      seeds.map((seed) => seed + seedShift),
      (bench, { random }) => runBank(bench, { random: random, programsPerKind: 3, ...amount }),
    )),
  ...deaths.map(({ name, ...circumstances }) => ({
    name: `bank: a pager that dies before each of its calls ${name}`,
    run: (bench) => checkDeaths(bench, circumstances),
  })),
];
