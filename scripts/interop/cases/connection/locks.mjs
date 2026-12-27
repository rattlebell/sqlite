import { DATABASE_NAME } from '../../bench.mjs';
import { createLockCases } from '../../locks.mjs';
import {
  BUSY,
  createConnectionParty,
  createSideCases,
  createSqliteParty,
  DONE,
  expectOutcome,
} from '../../parties.mjs';
import { compareBehindLocks } from '../../planner/locks.mjs';
import { createSharedLogCases } from '../../shared-logs.mjs';

// Connections of sqlite3 and of the package over one file, or over that and an attached one, which refuse each other
// with the same code and the same message.

const parties = {
  subject: 'connection',
  packageParty: 'the package',
  createPackageParty: createConnectionParty,
};

// How the migrator of a web framework keeps other processes out: by a lock on a second file, which it holds over all of
// its transactions and which none of them writes.
const ATTACH_LOCK = "attach 'shop.db-migration-lock' as migration_lock;";

const lockSteps = [
  [ATTACH_LOCK, DONE],
  ['pragma migration_lock.locking_mode = exclusive;', 'exclusive'],
  ['pragma migration_lock.user_version = 1;', DONE],
];

const migrationSteps = [
  'begin immediate;',
  'pragma main.user_version = 1;',
  'commit;',
  'begin immediate;',
  'rollback;',
  'begin immediate;',
  'commit;',
];

const checkMigrator = async (holder, other) =>
{
  for (const [step, outcome] of lockSteps)
  {
    await expectOutcome(holder.run(step), outcome, `"${step}" of ${holder.name}`);
  }

  for (const step of migrationSteps)
  {
    await expectOutcome(other.run(ATTACH_LOCK), BUSY, `the lock of ${other.name} before "${step}"`);
    await expectOutcome(holder.run(step), DONE, `"${step}" of ${holder.name}`);
  }

  await expectOutcome(other.run(ATTACH_LOCK), BUSY, `the lock of ${other.name} behind the last step`);
  await expectOutcome(other.read(), '1', `what ${other.name} reads of the main file`);
  await expectOutcome(holder.run('detach migration_lock;'), DONE, `the end of the lock of ${holder.name}`);
  await expectOutcome(other.run(ATTACH_LOCK), DONE, `the lock of ${other.name} behind the DETACH`);
};

const checkSecondFile = async (holder, other, third) =>
{
  await expectOutcome(holder.run('PRAGMA user_version = 1;'), DONE, `the first page by ${holder.name}`);

  for (const party of [holder, other])
  {
    await expectOutcome(party.run("ATTACH 'beside.db' AS beside;"), DONE, `the ATTACH of ${party.name}`);
  }

  await expectOutcome(holder.run('PRAGMA beside.user_version = 1;'), DONE, `the second file by ${holder.name}`);

  // The lock of the second file alone is in the way, and nothing is left on the first one.
  await expectOutcome(holder.run('BEGIN; PRAGMA beside.user_version = 2;'), DONE, `the change of ${holder.name}`);

  for (const lock of ['IMMEDIATE', 'EXCLUSIVE'])
  {
    await expectOutcome(other.run(`BEGIN ${lock};`), BUSY, `BEGIN ${lock} of ${other.name}`);
    await expectOutcome(third.run('BEGIN EXCLUSIVE; COMMIT;'), DONE, `the first file behind BEGIN ${lock}`);
  }

  await expectOutcome(holder.run('COMMIT;'), DONE, `the commit of ${holder.name}`);

  // Each begin holds both files, whichever of them the transaction changes.
  for (const [lock, read, readOutcome] of [['IMMEDIATE', 'main', '2'], ['EXCLUSIVE', 'beside', BUSY]])
  {
    for (const changed of ['main', 'beside'])
    {
      const what = `BEGIN ${lock} of ${holder.name} with a change of ${changed}`;
      await expectOutcome(holder.run(`BEGIN ${lock}; PRAGMA ${changed}.user_version = 2;`), DONE, what);
      await expectOutcome(other.run('PRAGMA main.user_version = 9;'), BUSY, `the first file in ${what}`);
      await expectOutcome(other.run('PRAGMA beside.user_version = 9;'), BUSY, `the second file in ${what}`);
      await expectOutcome(holder.run('COMMIT;'), DONE, `the commit of ${what}`);
      await expectOutcome(other.run('BEGIN EXCLUSIVE; COMMIT;'), DONE, `both files behind ${what}`);
    }

    await expectOutcome(holder.run(`BEGIN ${lock};`), DONE, `BEGIN ${lock} of ${holder.name}`);
    await expectOutcome(other.run(`PRAGMA ${read}.user_version;`), readOutcome, `a read beside BEGIN ${lock}`);
    await expectOutcome(holder.run('ROLLBACK;'), DONE, `the end of ${holder.name}`);
  }
};

const severalFileCases = createSideCases({
  subject: parties.subject,
  packageParty: parties.packageParty,
  checks: {
    'migrates behind a lock on a second file': checkMigrator,
    'locks a second file': checkSecondFile,
  },

  run: async (bench, check, toHolderFirst) =>
  {
    const [packageParty, sqliteParty, third] = [
      await parties.createPackageParty(bench, DATABASE_NAME),
      await createSqliteParty(bench, DATABASE_NAME),
      await createSqliteParty(bench, DATABASE_NAME),
    ];
    await check(...toHolderFirst([packageParty, sqliteParty]), third);
  },
});

export const connectionLockCases = [
  ...createLockCases(parties),
  ...createSharedLogCases(parties),
  ...severalFileCases,
  {
    name: 'connection: a lock of sqlite3 is busy until it is gone',
    run: (bench) => compareBehindLocks(bench, 'connection'),
  },
];
