import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';

import { expectAnswer, expectPagerPages, expectText, loadFile } from '../bench.mjs';
import { commitText, createPagerWriter, createSqliteWriter, createWalNotes, expectWholeFile } from '../logs.mjs';
import { expectNotes, OLD_TEXT } from '../notes.mjs';

const LARGE_CACHE = 500;

// Small enough that a transaction writes pages into the log before its commit.
const SMALL_CACHE = 3;

const LOG_HEADER_LENGTH = 32;
const FRAME_HEADER_LENGTH = 24;

const pageSizes = [512, 4096, 65536];

const loadLogSize = async (bench) =>
{
  return (await stat(bench.walPath)).size;
};

// A log a writer leaves behind when it is killed: leave does the work up to there, and text and version, the
// user_version, are what the last commit in it left.
const leftLogs = [
  {
    name: 'several commits',
    cacheLimit: LARGE_CACHE,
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
    cacheLimit: LARGE_CACHE,
    text: 'cccc',
    version: 0,
    leave: async ({ writer }) =>
    {
      await commitText(writer, 'bbbb');
      await commitText(writer, 'cccc');
      await writer.checkpoint();
    },
  },
  {
    name: 'a checkpoint that was killed halfway',
    cacheLimit: LARGE_CACHE,
    text: 'cccc',
    version: 0,
    leave: async ({ writer, bench, pageSize }) =>
    {
      await commitText(writer, 'bbbb');
      await commitText(writer, 'cccc');
      const before = await readFile(bench.databasePath);
      await writer.checkpoint();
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
    cacheLimit: LARGE_CACHE,
    text: 'bbbb',
    version: 7,
    leave: async ({ writer, bench }) =>
    {
      await commitText(writer, 'bbbb');
      await writer.checkpoint();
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
      const sizeBefore = await loadLogSize(bench);
      await writer.begin();
      await writer.replace('cccc');
      assert.ok((await loadLogSize(bench)) > sizeBefore, 'frames of the transaction are in the log');
    },
  },
];

// Only sqlite3 lets others read while it writes, and so cannot always copy the whole log.
const heldUpLog = {
  name: 'a checkpoint that a reader held up',
  cacheLimit: LARGE_CACHE,
  text: 'cccc',
  version: 0,
  leave: async ({ writer, bench }) =>
  {
    await commitText(writer, 'bbbb');
    const reader = bench.startSqlite();
    await expectAnswer(reader, 'BEGIN; SELECT count(*) FROM note;', '180');
    await commitText(writer, 'cccc');
    const answer = await writer.program.ask('PRAGMA wal_checkpoint;');
    const [isBusy, frameCount, backfilled] = answer.split('|').map(Number);
    assert.equal(isBusy, 0, 'a passive checkpoint is never busy');
    assert.ok(backfilled > 0 && backfilled < frameCount, 'a part of the log is in the file');
    await reader.kill();
  },
};

const expectContent = async (sqlite, { text, version, applicationId }) =>
{
  await expectNotes(sqlite, text);
  await expectAnswer(sqlite, 'PRAGMA user_version; PRAGMA application_id;', `${version}\n${applicationId}`);
};

// What sqlite3 makes of a copy of the database and its log.
const loadPagesBySqlite = async (bench, copyName, pageSize, content) =>
{
  const copy = await bench.copyDatabase(copyName);
  const sqlite = bench.startSqlite(copyName);
  await expectContent(sqlite, content);
  const pages = await expectWholeFile(copy, sqlite, pageSize);
  await sqlite.kill();

  return pages;
};

const expectPagesInTransaction = async (pager, pages) =>
{
  await expectAnswer(pager, 'begin read', 'ok');
  await expectPagerPages(pager, pages);
  await expectAnswer(pager, 'end', 'ok');
};

const APPLICATION_ID = 5;

// The pager reads expectedPages, commits a change of its own behind them, and is killed. sqlite3 then has both.
const checkPagerGoesOn = async (bench, pageSize, content, expectedPages) =>
{
  const pager = await bench.startPager();
  await expectPagesInTransaction(pager, expectedPages);
  await expectAnswer(pager, 'begin reserved', 'ok');
  await expectAnswer(pager, `set application_id ${APPLICATION_ID}`, 'ok');
  await expectAnswer(pager, 'commit', 'ok');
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
  assert.ok(!existsSync(bench.shmPath), 'the pager makes no index of the log');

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
  const pages = await loadPagesBySqlite(bench, 'copy.db', pageSize, content);
  // sqlite3 has to read the log again over this index, which knows nothing of what the pager adds.
  const staleIndex = await loadFile(bench.shmPath);
  assert.notEqual(staleIndex, 'no such file');
  const reader = await bench.startPager();
  await expectPagesInTransaction(reader, pages);
  await reader.kill();
  expectText(await loadFile(bench.shmPath), staleIndex, 'the index of the log behind the pager');
  await checkPagerGoesOn(bench, pageSize, content, pages);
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
  const writer = await createWriter(bench, LARGE_CACHE);
  await commitText(writer, 'bbbb');
  const lastCommitStart = await loadLogSize(bench);
  await commitText(writer, 'cccc');
  await writer.program.kill();
  await writeFile(bench.walPath, tornLog.change(await readFile(bench.walPath), lastCommitStart));

  // sqlite3 comes first on the copy, and the pager on the database itself.
  const content = { text: tornLog.text, version: 0, applicationId: 0 };
  const pages = await loadPagesBySqlite(bench, 'copy.db', TORN_PAGE_SIZE, content);
  await expectPagesInTransaction(await bench.startPager({ databaseName: 'copy.db' }), pages);
  await checkPagerGoesOn(bench, TORN_PAGE_SIZE, content, pages);
};

// Of three commits of one frame each, a change in the second one takes the last two from the log. The pager then
// commits the bytes of the second once more, behind which the checksum of the third fits again. All are of the pager,
// because sqlite3 counts the commits of one connection in WAL mode as one in the header, so its frames differ there.
const checkLostCommits = async (bench) =>
{
  await createWalNotes(bench, TORN_PAGE_SIZE);
  const writer = await createPagerWriter(bench, LARGE_CACHE);
  await writer.setVersionAlone(1);
  await writer.setVersionAlone(2);
  await writer.setVersionAlone(3);
  await writer.program.kill();
  const log = await readFile(bench.walPath);
  assert.equal(log.length, LOG_HEADER_LENGTH + 3 * FRAME_LENGTH, 'the bytes of a log of three frames');
  await writeFile(bench.walPath, flipByte(log, LOG_HEADER_LENGTH + FRAME_LENGTH + FRAME_HEADER_LENGTH));

  const pager = await createPagerWriter(bench, LARGE_CACHE);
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
    ...[...leftLogs, heldUpLog].map((log) => ({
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
