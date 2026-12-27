import { DATABASE_NAME } from '../../bench.mjs';
import { createLockCases } from '../../locks.mjs';
import { buildSides, BUSY, createConnectionParty, createSqliteParty, DONE, expectOutcome } from '../../parties.mjs';
import { compareBehindLocks } from '../../planner/locks.mjs';
import { createSharedLogCases } from '../../shared-logs.mjs';

// Two connections over one file, one of sqlite3 and one of the package, which refuse each other with the same code and
// the same message.

const parties = {
  subject: 'connection',
  packageParty: 'the package',
  createPackageParty: createConnectionParty,
};

// How the migrator of a web framework keeps other processes out: by a lock on a second file, which it holds over all of
// its transactions and which none of them writes.
const lockSteps = [
  ["attach 'shop.db-migration-lock' as migration_lock;", DONE],
  ['pragma migration_lock.locking_mode = exclusive;', 'exclusive'],
  ['pragma migration_lock.user_version = 1;', DONE],
];

const checkMigrator = async (holder, other) =>
{
  const migrate = async (party, version, betweenSteps) =>
  {
    const steps = ['begin immediate;', `pragma main.user_version = ${version};`, 'commit;'];

    for (const step of [...steps, 'begin immediate;', 'rollback;', 'begin immediate;', 'commit;'])
    {
      await betweenSteps();
      await expectOutcome(party.run(step), DONE, `"${step}" of ${party.name}`);
    }
  };

  const expectKeptOut = (party) => expectOutcome(party.run(lockSteps[0][0]), BUSY, `the lock of ${party.name}`);

  for (const [i, [first, second]] of [[holder, other], [other, holder]].entries())
  {
    for (const [step, outcome] of lockSteps)
    {
      await expectOutcome(first.run(step), outcome, `"${step}" of ${first.name}`);
    }

    await migrate(first, i + 1, () => expectKeptOut(second));
    await expectKeptOut(second);
    await expectOutcome(second.read(), `${i + 1}`, `what ${second.name} reads of the main file`);
    await expectOutcome(first.run('detach migration_lock;'), DONE, `the end of the lock of ${first.name}`);
  }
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

const severalFileChecks = [
  { name: 'migrates behind a lock on a second file', check: checkMigrator },
  { name: 'locks a second file', check: checkSecondFile },
];

const severalFileCases = severalFileChecks.flatMap(({ name, check }) =>
  buildSides(parties.packageParty).map(({ holder, other, toHolderFirst }) => ({
    name: `connection: ${holder} ${name} beside ${other}`,
    run: async (bench) =>
    {
      const [packageParty, sqliteParty, third] = [
        await parties.createPackageParty(bench, DATABASE_NAME),
        await createSqliteParty(bench, DATABASE_NAME),
        await createSqliteParty(bench, DATABASE_NAME),
      ];
      await check(...toHolderFirst([packageParty, sqliteParty]), third);
    },
  })));

export const connectionLockCases = [
  ...createLockCases(parties),
  ...createSharedLogCases(parties),
  ...severalFileCases,
  {
    name: 'connection: a lock of sqlite3 is busy until it is gone',
    run: (bench) => compareBehindLocks(bench, 'connection'),
  },
];
