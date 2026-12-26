import { createLockCases } from '../../locks.mjs';
import { createConnectionParty } from '../../parties.mjs';
import { compareBehindLocks } from '../../planner/locks.mjs';
import { createSharedLogCases } from '../../shared-logs.mjs';

// Two connections over one file, one of sqlite3 and one of the package, which refuse each other with the same code and
// the same message.

const parties = {
  subject: 'connection',
  packageParty: 'the package',
  createPackageParty: createConnectionParty,
};

export const connectionLockCases = [
  ...createLockCases(parties),
  ...createSharedLogCases(parties),
  {
    name: 'connection: a lock of sqlite3 is busy until it is gone',
    run: (bench) => compareBehindLocks(bench, 'connection'),
  },
];
