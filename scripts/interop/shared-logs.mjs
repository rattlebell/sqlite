import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

import { DATABASE_NAME, loadFileSize } from './bench.mjs';
import { createWalNotes } from './logs.mjs';
import { expectNotes, OLD_TEXT } from './notes.mjs';
import { buildSides, BUSY, createHeldParty, createSqliteParty, DONE, expectOutcome } from './parties.mjs';

// Two parties over one file with notes in WAL mode, one of them sqlite3, which share its log. Beside them two sqlite3
// do the same on a copy of the file, so whatever stands here is what SQLite does, and both parties are held to it.

const PAGE_SIZE = 1024;
const PARTNER_DATABASE = 'partner.db';

const expectLogFiles = (bench, areThere, when) =>
{
  assert.deepEqual([bench.walPath, bench.shmPath].map(existsSync), [areThere, areThere], `the log and its index ${when}`);
};

const checkReader = async (holder, other) =>
{
  await expectOutcome(holder.hold('shared'), DONE, `the begin of ${holder.name}`);
  await expectOutcome(other.read(), '0', `a read of ${other.name}`);
  await expectOutcome(other.write(1), DONE, `a write of ${other.name}`);
  await expectOutcome(holder.readOn(), '0', `what ${holder.name} reads on`);
  await expectOutcome(other.read(), '1', `what ${other.name} reads after its commit`);
  await expectOutcome(holder.leave(), DONE, `the end of ${holder.name}`);
  await expectOutcome(holder.read(), '1', `what ${holder.name} reads in a new transaction`);
};

const checkOutdatedReader = async (holder, other) =>
{
  await expectOutcome(holder.hold('shared'), DONE, `the begin of ${holder.name}`);
  await expectOutcome(other.write(1), DONE, `a write of ${other.name}`);
  // Nobody holds a lock any more, so only the commit in between is in the way, and it stays there.
  await expectOutcome(holder.change(2), holder.staleOutcome, `a change of ${holder.name} behind the commit`);
  await expectOutcome(holder.readOn(), '0', `what ${holder.name} reads on`);
  await expectOutcome(holder.change(2), holder.staleOutcome, `a second change of ${holder.name}`);
  await expectOutcome(other.write(3), DONE, `another write of ${other.name}`);
  await expectOutcome(holder.leave(), DONE, `the end of ${holder.name}`);
  await expectOutcome(holder.read(), '3', `what ${holder.name} reads in a new transaction`);
  await expectOutcome(holder.write(4), DONE, `a write of ${holder.name} in a new transaction`);
  await expectOutcome(other.read(), '4', `what ${other.name} reads after that`);
};

// Both locks of a writer are the same here, since no writer keeps readers out.
const checkWriter = (lock) => async (holder, other) =>
{
  await expectOutcome(holder.hold(lock), DONE, `the ${lock} lock of ${holder.name}`);
  await expectOutcome(holder.change(1), DONE, `the change of ${holder.name}`);
  await expectOutcome(other.read(), '0', `a read of ${other.name}`);
  await expectOutcome(other.write(2), BUSY, `a write of ${other.name}`);
  await expectOutcome(other.hold('reserved'), BUSY, `a transaction of ${other.name} that writes`);
  await expectOutcome(other.hold('shared'), DONE, `a transaction of ${other.name} that reads`);
  await expectOutcome(holder.commit(), DONE, `the commit of ${holder.name} beside a reader`);
  await expectOutcome(other.readOn(), '0', `what ${other.name} reads on`);
  await expectOutcome(other.leave(), DONE, `the end of ${other.name}`);
  await expectOutcome(other.read(), '1', `what ${other.name} reads after the commit`);
  await expectOutcome(other.write(2), DONE, `a write of ${other.name} after the commit`);
  await expectOutcome(holder.read(), '2', `what ${holder.name} reads after that`);
};

const TURN_COUNT = 4;

const checkTurns = async (holder, other) =>
{
  for (let i = 0; i < TURN_COUNT; i += 1)
  {
    for (const [j, [writer, reader]] of [[holder, other], [other, holder]].entries())
    {
      const version = 2 * i + j + 1;
      await expectOutcome(writer.write(version), DONE, `the write ${version} of ${writer.name}`);
      await expectOutcome(reader.read(), `${version}`, `what ${reader.name} reads after the write ${version}`);
    }
  }
};

// The answers of each mode: beside a reader that is a commit behind, once that is gone, and beside a writer.
const checkpointRows = {
  passive: ['0|2|1', '0|2|2', '0|1|1'],
  full: ['1|2|1', '0|2|2', '1|1|1'],
  restart: ['1|2|1', '0|2|2', '1|1|1'],
  truncate: ['1|2|1', '0|0|0', '1|1|1'],
};

const checkCheckpoint = (mode) => async (holder, other) =>
{
  const [besideReader, behindReader, besideWriter] = checkpointRows[mode];
  await expectOutcome(holder.write(1), DONE, `a write of ${holder.name}`);
  await expectOutcome(other.hold('shared'), DONE, `the begin of ${other.name}`);
  await expectOutcome(holder.write(2), DONE, `a write of ${holder.name} beside the reader`);
  await expectOutcome(holder.checkpoint(mode), besideReader, `a checkpoint of ${holder.name} beside the reader`);
  await expectOutcome(other.readOn(), '1', `what ${other.name} reads on`);
  await expectOutcome(other.leave(), DONE, `the end of ${other.name}`);
  await expectOutcome(holder.checkpoint(mode), behindReader, `a checkpoint of ${holder.name} behind the reader`);
  await expectOutcome(other.read(), '2', `what ${other.name} reads after the checkpoint`);

  await expectOutcome(holder.write(3), DONE, `a write of ${holder.name} into the log that starts anew`);
  await expectOutcome(other.read(), '3', `what ${other.name} reads from that`);
  const whole = mode === 'truncate' ? '0|0|0' : '0|1|1';
  await expectOutcome(other.checkpoint(mode), whole, `a checkpoint of ${other.name}`);
  await expectOutcome(holder.read(), '3', `what ${holder.name} reads after that`);

  // Beside frames that the file lacks, since the package starts a log anew with the first change, and SQLite with the
  // first frame that it writes.
  await expectOutcome(holder.write(4), DONE, `another write of ${holder.name}`);
  await expectOutcome(other.hold('reserved'), DONE, `a transaction of ${other.name} that writes`);
  await expectOutcome(other.change(5), DONE, `the change of ${other.name}`);
  await expectOutcome(holder.checkpoint(mode), besideWriter, `a checkpoint of ${holder.name} beside the writer`);
  await expectOutcome(other.commit(), DONE, `the commit of ${other.name}`);
  await expectOutcome(holder.read(), '5', `what ${holder.name} reads after the commit`);
};

const checkNewStart = async (holder, other) =>
{
  // The reader has a mark in the log, which therefore goes on, although the file has every page of it.
  await expectOutcome(holder.write(1), DONE, `a write of ${holder.name}`);
  await expectOutcome(other.hold('shared'), DONE, `the begin of ${other.name}`);
  await expectOutcome(holder.checkpoint('passive'), '0|1|1', `a checkpoint of ${holder.name}`);
  await expectOutcome(holder.write(2), DONE, `a write of ${holder.name} behind it`);
  await expectOutcome(other.readOn(), '1', `what ${other.name} reads on`);
  await expectOutcome(other.leave(), DONE, `the end of ${other.name}`);
  await expectOutcome(holder.checkpoint('passive'), '0|2|2', `a second checkpoint of ${holder.name}`);

  // This one reads the file alone, so the log starts anew beside it, and only no page may go into the file.
  await expectOutcome(other.hold('shared'), DONE, `the begin of ${other.name} over the file`);
  await expectOutcome(holder.write(3), DONE, `a write of ${holder.name} that starts the log anew`);
  await expectOutcome(holder.checkpoint('passive'), '0|1|0', `a checkpoint of ${holder.name} beside that reader`);
  await expectOutcome(other.readOn(), '2', `what ${other.name} reads on from the file`);
  await expectOutcome(other.leave(), DONE, `the end of ${other.name}`);
  await expectOutcome(other.read(), '3', `what ${other.name} reads in the new log`);
  await expectOutcome(other.write(4), DONE, `a write of ${other.name} into the new log`);
  await expectOutcome(holder.read(), '4', `what ${holder.name} reads after that`);
};

// The first one that leaves changes nothing for the other, and the last one brings the log into the file.
const leaveInTurn = async (bench, holder, other) =>
{
  const version = await other.read();
  await holder.finish();
  expectLogFiles(bench, true, `behind ${holder.name}, beside ${other.name}`);
  await expectOutcome(other.read(), version, `what ${other.name} reads behind ${holder.name}`);
  await expectOutcome(other.write(9), DONE, `a write of ${other.name} behind ${holder.name}`);
  await other.finish();
  expectLogFiles(bench, false, `behind ${other.name}, the last one`);
};

const endingInTurn = (check) => async (bench, holder, other) =>
{
  await check(holder, other);
  await leaveInTurn(bench, holder, other);
};

const checkLeavingReader = async (bench, holder, other) =>
{
  await expectOutcome(holder.write(1), DONE, `a write of ${holder.name}`);
  await expectOutcome(other.hold('shared'), DONE, `the begin of ${other.name}`);
  await expectOutcome(holder.write(2), DONE, `a write of ${holder.name} beside the reader`);
  await holder.finish();
  expectLogFiles(bench, true, `behind ${holder.name}, beside a reader`);
  await expectOutcome(other.readOn(), '1', `what ${other.name} reads on`);
  await expectOutcome(other.leave(), DONE, `the end of ${other.name}`);
  await expectOutcome(other.read(), '2', `what ${other.name} reads in a new transaction`);
  await other.finish();
  expectLogFiles(bench, false, `behind ${other.name}, the last one`);
};

const checkModeChange = async (bench, holder, other) =>
{
  await expectOutcome(holder.write(1), DONE, `a write of ${holder.name}`);
  await expectOutcome(other.read(), '1', `a read of ${other.name}`);
  await expectOutcome(holder.changeMode('delete'), BUSY, `the change of the mode by ${holder.name}`);
  await expectOutcome(other.hold('shared'), DONE, `the begin of ${other.name}`);
  await expectOutcome(holder.changeMode('delete'), BUSY, `the change of the mode by ${holder.name} beside a reader`);
  await expectOutcome(other.leave(), DONE, `the end of ${other.name}`);
  await expectOutcome(other.write(2), DONE, `a write of ${other.name} behind the refusals`);
  await expectOutcome(holder.read(), '2', `what ${holder.name} reads after that`);
  await other.finish();

  await expectOutcome(holder.changeMode('delete'), 'delete', `the change of the mode by ${holder.name} alone`);
  expectLogFiles(bench, false, 'behind the change of the mode');
  await expectOutcome(holder.write(3), DONE, `a write of ${holder.name} over the rollback journal`);
  await expectOutcome(holder.changeMode('wal'), 'wal', `the change of the mode by ${holder.name} back`);
  await expectOutcome(holder.write(4), DONE, `a write of ${holder.name} into the log`);
  expectLogFiles(bench, true, 'behind a write in WAL mode');
  await holder.finish();
  expectLogFiles(bench, false, `behind ${holder.name}, the last one`);
};

// What the holder does, by the words that the name of its case has for it.
const logChecks = {
  'holds shared': endingInTurn(checkReader),
  'holds an outdated shared': endingInTurn(checkOutdatedReader),
  'holds reserved': endingInTurn(checkWriter('reserved')),
  'holds exclusive': endingInTurn(checkWriter('exclusive')),
  'commits in turns': endingInTurn(checkTurns),
  ...Object.fromEntries(Object.keys(checkpointRows).map((mode) =>
    [`runs ${mode} checkpoints`, endingInTurn(checkCheckpoint(mode))])),
  'starts the log anew': endingInTurn(checkNewStart),
  'leaves a reader': checkLeavingReader,
  'changes the journal mode': checkModeChange,
};

// What stands in the files, as far as two pairs of programs that do the same leave the same. Of a page that the log has
// in several frames, a checkpoint that a reader holds up copies the last one that it may in the package, and none in
// SQLite, so the version counts only in a file without a log.
const describeFiles = async (paths) =>
{
  const database = await readFile(paths.databasePath);

  if (!existsSync(paths.walPath))
  {
    return `the file has ${database.length} bytes and the version ${database.readUInt32BE(60)}, and no log`;
  }

  const [logSize, indexSize] = await Promise.all([paths.walPath, paths.shmPath].map(loadFileSize));

  return `the file has ${database.length} bytes, the log ${logSize}, and its index ${indexSize}`;
};

const startHeldParties = async (bench, createPackageParty) =>
{
  await createWalNotes(bench, PAGE_SIZE);
  const partnerPaths = await bench.copyDatabase(PARTNER_DATABASE);

  const expectSameFiles = async (when) =>
  {
    assert.equal(await describeFiles(bench), await describeFiles(partnerPaths), `the files ${when}`);
  };

  const parties = [await createPackageParty(bench, DATABASE_NAME), await createSqliteParty(bench, DATABASE_NAME)];
  const partners = [
    await createSqliteParty(bench, PARTNER_DATABASE),
    await createSqliteParty(bench, PARTNER_DATABASE),
  ];

  return parties.map((party, i) => createHeldParty(party, partners[i], expectSameFiles));
};

// A case for each check and for each side that is the holder. The parameters are those of createLockCases.
export const createSharedLogCases = ({ subject, packageParty, createPackageParty }) =>
{
  const sides = buildSides(packageParty);

  return Object.entries(logChecks).flatMap(([what, check]) => sides.map(({ holder, other, toHolderFirst }) => ({
    name: `${subject}: ${holder} ${what} beside ${other} in WAL mode`,
    run: async (bench) =>
    {
      await check(bench, ...toHolderFirst(await startHeldParties(bench, createPackageParty)));
      await expectNotes(bench.startSqlite(), OLD_TEXT);
    },
  })));
};
