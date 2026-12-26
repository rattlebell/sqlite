import { DATABASE_NAME } from './bench.mjs';
import { createNotes } from './notes.mjs';
import { buildSides, BUSY, createSqliteParty, DONE, expectOutcome } from './parties.mjs';

// Two parties over one file with notes and its rollback journal, one of them sqlite3, and what each lock of the one lets
// the other do. scripts/interop/shared-logs.mjs has the same for WAL mode.

const commitHeldChange = async (holder, other) =>
{
  await expectOutcome(holder.commit(), DONE, `the commit of ${holder.name}`);
  await expectOutcome(other.read(), '1', `what ${other.name} reads after the commit`);
};

// What section 3 of lockingv3.html says each lock lets another program do.
const lockChecks = {
  shared: async (holder, other) =>
  {
    await expectOutcome(holder.hold('shared'), DONE, `the shared lock of ${holder.name}`);
    await expectOutcome(other.read(), '0', `a read of ${other.name}`);
    await expectOutcome(other.write(1), BUSY, `a write of ${other.name}`);
    await expectOutcome(holder.readOn(), '0', `what ${holder.name} reads on`);
    await expectOutcome(holder.leave(), DONE, `the release of ${holder.name}`);
  },

  reserved: async (holder, other) =>
  {
    await expectOutcome(holder.hold('reserved'), DONE, `the reserved lock of ${holder.name}`);
    await expectOutcome(holder.change(1), DONE, `the change of ${holder.name}`);
    await expectOutcome(other.read(), '0', `a read of ${other.name}`);
    await expectOutcome(other.write(2), BUSY, `a write of ${other.name}`);
    await commitHeldChange(holder, other);
  },

  // A writer whose commit meets a reader keeps the pending lock, which lets that reader end and no new one begin.
  pending: async (holder, other) =>
  {
    await expectOutcome(other.hold('shared'), DONE, `the shared lock of ${other.name}`);
    await expectOutcome(holder.hold('reserved'), DONE, `the reserved lock of ${holder.name}`);
    await expectOutcome(holder.change(1), DONE, `the change of ${holder.name}`);
    await expectOutcome(holder.commit(), BUSY, `the commit of ${holder.name} beside a reader`);
    await expectOutcome(other.readOn(), '0', `what ${other.name} reads on`);
    await expectOutcome(other.leave(), DONE, `the release of ${other.name}`);
    await expectOutcome(other.read(), BUSY, `a new read of ${other.name}`);
    await expectOutcome(other.write(2), BUSY, `a write of ${other.name}`);
    await commitHeldChange(holder, other);
  },

  exclusive: async (holder, other) =>
  {
    await expectOutcome(holder.hold('exclusive'), DONE, `the exclusive lock of ${holder.name}`);
    await expectOutcome(holder.change(1), DONE, `the change of ${holder.name}`);
    await expectOutcome(other.read(), BUSY, `a read of ${other.name}`);
    await expectOutcome(other.write(2), BUSY, `a write of ${other.name}`);
    await commitHeldChange(holder, other);
  },
};

const checkLock = async (lock, holder, other) =>
{
  await lockChecks[lock](holder, other);

  await expectOutcome(other.write(3), DONE, `a write of ${other.name} after the release`);
  await expectOutcome(holder.read(), '3', `what ${holder.name} reads after that`);
  await expectOutcome(holder.write(4), DONE, `a write of ${holder.name} after the release`);
  await expectOutcome(other.read(), '4', `what ${other.name} reads after that`);
};

// A case for each lock that either party holds, over notes. packageParty is how the names of the cases call the party
// of the package, which createPackageParty(bench, databaseName) starts once the notes are there.
export const createLockCases = ({ subject, packageParty, createPackageParty }) =>
{
  const sides = buildSides(packageParty);

  return Object.keys(lockChecks).flatMap((lock) => sides.map(({ holder, other, toHolderFirst }) => ({
    name: `${subject}: ${holder} holds ${lock} beside ${other}`,
    run: async (bench) =>
    {
      await createNotes(bench.startSqlite());
      const parties = [
        await createPackageParty(bench, DATABASE_NAME),
        await createSqliteParty(bench, DATABASE_NAME),
      ];
      await checkLock(lock, ...toHolderFirst(parties));
    },
  })));
};
