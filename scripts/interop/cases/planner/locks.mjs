import { compareBehindLocks } from '../../planner/locks.mjs';

export const plannerLockCases = [
  {
    name: 'planner: a lock of sqlite3 is busy until it is gone',
    run: (bench) => compareBehindLocks(bench, 'planner'),
  },
];
