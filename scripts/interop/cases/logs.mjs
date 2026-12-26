import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';

import { expectAnswer, expectPagesInTransaction, expectText, loadFile, loadFileSize } from '../bench.mjs';
import {
  checkpointWholeLog,
  commitHeaderField,
  commitText,
  COPY_NAME,
  createPagerWriter,
  createSqliteWriter,
  createWalNotes,
  expectWholeFile,
  FRAME_HEADER_LENGTH,
  LOG_HEADER_LENGTH,
  startSqliteOnCopy,
} from '../logs.mjs';
import { expectNotes, OLD_TEXT } from '../notes.mjs';

// Small enough that a transaction writes pages into the log before its commit.
const SMALL_CACHE = 3;

const pageSizes = [512, 4096, 65536];

// A log a writer leaves behind when it is killed: leave does the work up to there, and text and version, the
// user_version, are what the last commit in it left.
const leftLogs = [
  {
    name: 'several commits',
    text: 'dddd',
    version: 0,
    leave: async ({ writer }) =>
    {
      await commitText(writer, 'bbbb');
      await commitText(writer, 'cccc');
      await commitText(writer, 'dddd');
    },
  },
  {
    name: 'a whole checkpoint',
    text: 'cccc',
    version: 0,
    leave: async ({ writer }) =>
    {
      await commitText(writer, 'bbbb');
      await commitText(writer, 'cccc');
      await checkpointWholeLog(writer);
    },
  },
  {
    name: 'a checkpoint that was killed halfway',
    text: 'cccc',
    version: 0,
    leave: async ({ writer, bench, pageSize }) =>
    {
      await commitText(writer, 'bbbb');
      await commitText(writer, 'cccc');
      const before = await readFile(bench.databasePath);
      await checkpointWholeLog(writer);
      await writer.program.kill();

      // The kill comes too late to hit the checkpoint, so every other page goes back to what it was.
      const file = await readFile(bench.databasePath);

      for (let offset = 0; offset < before.length; offset += 2 * pageSize)
      {
        before.copy(file, offset, offset, offset + pageSize);
      }

      await writeFile(bench.databasePath, file);
    },
  },
  {
    name: 'a new start over old frames',
    text: 'bbbb',
    version: 7,
    leave: async ({ writer, bench }) =>
    {
      await commitText(writer, 'bbbb');
      await checkpointWholeLog(writer);
      const logBefore = await readFile(bench.walPath);
      await writer.setVersionAlone(7);
      const log = await readFile(bench.walPath);
      assert.equal(log.length, logBefore.length, 'the bytes of the log, whose old frames stay');
      // walRestartHdr of wal.c: the first salt counts up, and the second is random.
      assert.equal(log.readUInt32BE(16), (logBefore.readUInt32BE(16) + 1) % 2 ** 32, 'the first salt of the log');
      assert.notEqual(log.readUInt32BE(20), logBefore.readUInt32BE(20), 'the second salt of the log');
    },
  },
  {
    name: 'a commit larger than the cache',
    cacheLimit: SMALL_CACHE,
    text: 'cccc',
    version: 0,
    leave: async ({ writer }) =>
    {
      await writer.begin();
      await writer.replace('bbbb');
      await writer.replace('cccc');
      await writer.replaceAndUndo('dddd');
      await writer.commit();
    },
  },
  {
    name: 'a transaction that never committed',
    cacheLimit: SMALL_CACHE,
    text: 'bbbb',
    version: 0,
    leave: async ({ writer, bench }) =>
    {
      await commitText(writer, 'bbbb');
      const sizeBefore = await loadFileSize(bench.walPath);
      await writer.begin();
      await writer.replace('cccc');
      assert.ok((await loadFileSize(bench.walPath)) > sizeBefore, 'frames of the transaction are in the log');
    },
  },
  {
    name: 'a checkpoint that a reader held up',
    text: 'cccc',
    version: 0,
    leave: async ({ writer, bench }) =>
    {
      await commitText(writer, 'bbbb');
      const reader = bench.startSqlite();
      await expectAnswer(reader, 'BEGIN; SELECT count(*) FROM note;', '180');
      await commitText(writer, 'cccc');
      const [isBusy, frameCount, backfilled] = (await writer.checkpoint()).split('|').map(Number);
      assert.equal(isBusy, 0, 'a passive checkpoint is never busy');
      assert.ok(backfilled > 0 && backfilled < frameCount, 'a part of the log is in the file');
      await reader.kill();
    },
  },
];

const expectContent = async (sqlite, { text, version, applicationId }) =>
{
  await expectNotes(sqlite, text);
  await expectAnswer(sqlite, 'PRAGMA user_version; PRAGMA application_id;', `${version}\n${applicationId}`);
};

// What sqlite3 makes of a copy of the database and its log: the pages of the file that has all of the log, and the index
// that it builds from the log.
const recoverBySqlite = async (bench, pageSize, content) =>
{
  const { copy, sqlite } = await startSqliteOnCopy(bench);
  await expectContent(sqlite, content);
  const index = await loadFile(copy.shmPath);
  const pages = await expectWholeFile(copy, sqlite, pageSize);
  await sqlite.kill();

  return { pages: pages, index: index };
};

// Holds the pager, as the first one on the database behind a kill, to what recoverBySqlite gives. In SQLite the index
// also has the sound frames behind the last commit, which count for nobody, and in the package it has not, so this
// takes a log without such frames.
const expectSameRecovery = async (bench, { pages, index }) =>
{
  const reader = await bench.startPager();
  await expectPagesInTransaction(reader, pages);
  expectText(await loadFile(bench.shmPath), index, 'the index that the pager builds from the log');
  await reader.kill();
};

const APPLICATION_ID = 5;

// The pager reads expectedPages, commits a change of its own behind them, and is killed. sqlite3 then has both.
const checkPagerGoesOn = async (bench, pageSize, content, expectedPages) =>
{
  const pager = await bench.startPager();
  await expectPagesInTransaction(pager, expectedPages);
  await commitHeaderField(pager, 'application_id', APPLICATION_ID);
  await pager.kill();

  const sqlite = bench.startSqlite();
  await expectContent(sqlite, { ...content, applicationId: APPLICATION_ID });
  await expectWholeFile(bench, sqlite, pageSize);
};

const checkSqliteReads = async (bench, log, pageSize) =>
{
  await createWalNotes(bench, pageSize);
  const writer = await createPagerWriter(bench, log.cacheLimit);
  await log.leave({ writer: writer, bench: bench, pageSize: pageSize });
  await writer.program.kill();
  assert.ok(existsSync(bench.walPath), 'the kill leaves the log');
  assert.ok(existsSync(bench.shmPath), 'the kill leaves the index of the log');

  const sqlite = bench.startSqlite();
  await expectContent(sqlite, { text: log.text, version: log.version, applicationId: 0 });
  await expectWholeFile(bench, sqlite, pageSize);
};

const checkPagerReads = async (bench, log, pageSize) =>
{
  await createWalNotes(bench, pageSize);
  const writer = await createSqliteWriter(bench, log.cacheLimit);
  await log.leave({ writer: writer, bench: bench, pageSize: pageSize });
  await writer.program.kill();

  const content = { text: log.text, version: log.version, applicationId: 0 };
  const recovered = await recoverBySqlite(bench, pageSize, content);
  await expectSameRecovery(bench, recovered);
  await checkPagerGoesOn(bench, pageSize, content, recovered.pages);
};

const flipByte = (log, offset) =>
{
  const changed = Buffer.from(log);
  changed[offset] ^= 1;

  return changed;
};

const TORN_PAGE_SIZE = 1024;
const FRAME_LENGTH = FRAME_HEADER_LENGTH + TORN_PAGE_SIZE;

// What a crash of the machine can make of a log of two commits, bbbb and cccc: change gives the bytes that are left,
// where lastCommitStart is the offset of the second commit, and text is what counts then.
const tornLogs = [
  { name: 'its last byte is lost', text: 'bbbb', change: (log) => log.subarray(0, -1) },
  { name: 'its last frame is lost', text: 'bbbb', change: (log) => log.subarray(0, -FRAME_LENGTH) },
  { name: 'its last page is changed', text: 'bbbb', change: (log) => flipByte(log, log.length - 1) },
  {
    name: 'the mark of its last commit is changed',
    text: 'bbbb',
    change: (log) => flipByte(log, log.length - FRAME_LENGTH + 7),
  },
  {
    name: 'the first page of its last commit is changed',
    text: 'bbbb',
    change: (log, lastCommitStart) => flipByte(log, lastCommitStart + FRAME_HEADER_LENGTH),
  },
  {
    name: 'its first frame is changed',
    text: OLD_TEXT,
    change: (log) => flipByte(log, LOG_HEADER_LENGTH + FRAME_HEADER_LENGTH),
  },
  { name: 'its header is changed', text: OLD_TEXT, change: (log) => flipByte(log, 16) },
];

const checkTornLog = async (bench, createWriter, tornLog) =>
{
  await createWalNotes(bench, TORN_PAGE_SIZE);
  const writer = await createWriter(bench);
  await commitText(writer, 'bbbb');
  const lastCommitStart = await loadFileSize(bench.walPath);
  await commitText(writer, 'cccc');
  await writer.program.kill();
  await writeFile(bench.walPath, tornLog.change(await readFile(bench.walPath), lastCommitStart));

  // sqlite3 comes first on the copy, and the pager on the database itself.
  const content = { text: tornLog.text, version: 0, applicationId: 0 };
  const { pages } = await recoverBySqlite(bench, TORN_PAGE_SIZE, content);
  await expectPagesInTransaction(await bench.startPager({ databaseName: COPY_NAME }), pages);
  await checkPagerGoesOn(bench, TORN_PAGE_SIZE, content, pages);
};

// Of three commits of one frame each, a change in the second one takes the last two from the log. The pager then
// commits the bytes of the second once more, behind which the checksum of the third fits again. All are of the pager,
// because sqlite3 counts the commits of one connection in WAL mode as one in the header, so its frames differ there.
const checkLostCommits = async (bench) =>
{
  await createWalNotes(bench, TORN_PAGE_SIZE);
  const writer = await createPagerWriter(bench);
  await writer.setVersionAlone(1);
  await writer.setVersionAlone(2);
  await writer.setVersionAlone(3);
  await writer.program.kill();
  const log = await readFile(bench.walPath);
  assert.equal(log.length, LOG_HEADER_LENGTH + 3 * FRAME_LENGTH, 'the bytes of a log of three frames');
  await writeFile(bench.walPath, flipByte(log, LOG_HEADER_LENGTH + FRAME_LENGTH + FRAME_HEADER_LENGTH));

  const pager = await createPagerWriter(bench);
  await pager.setVersionAlone(2);
  await pager.program.kill();
  const goodLength = LOG_HEADER_LENGTH + 2 * FRAME_LENGTH;
  const rewritten = (await readFile(bench.walPath)).subarray(0, goodLength);
  assert.ok(rewritten.equals(log.subarray(0, goodLength)), 'the second frame is the one that was lost');
  await expectContent(bench.startSqlite(), { text: OLD_TEXT, version: 2, applicationId: 0 });
};

export const logCases = [
  { name: 'logs: a commit that a torn log lost does not come back', run: checkLostCommits },
  ...pageSizes.flatMap((pageSize) => [
    ...leftLogs.map((log) => ({
      name: `logs: sqlite3 reads what a kill of the pager left, ${log.name}, ${pageSize} bytes`,
      run: (bench) => checkSqliteReads(bench, log, pageSize),
    })),
    ...leftLogs.map((log) => ({
      name: `logs: the pager goes on after a kill of sqlite3, ${log.name}, ${pageSize} bytes`,
      run: (bench) => checkPagerReads(bench, log, pageSize),
    })),
  ]),
  ...tornLogs.flatMap((tornLog) => [
    {
      name: `logs: both agree on a log of the pager when ${tornLog.name}`,
      run: (bench) => checkTornLog(bench, createPagerWriter, tornLog),
    },
    {
      name: `logs: both agree on a log of sqlite3 when ${tornLog.name}`,
      run: (bench) => checkTornLog(bench, createSqliteWriter, tornLog),
    },
  ]),
];
