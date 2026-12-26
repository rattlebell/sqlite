import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

import {
  expectAnswer,
  expectFilePages,
  expectPagerPages,
  expectPagesInTransaction,
  expectText,
  loadFile,
  loadFilePages,
  loadFileSize,
  loadPagerPages,
  NO_FILE,
} from '../bench.mjs';
import {
  commitHeaderField,
  commitText,
  createPagerWriter,
  createSqliteWriter,
  createWalNotes,
  expectWholeFile,
  FRAME_HEADER_LENGTH,
  LOG_HEADER_LENGTH,
  startSqliteOnCopy,
} from '../logs.mjs';
import { expectNotes, NEW_TEXT, replaceTextBySql, startSqliteWithNotes } from '../notes.mjs';

const PAGE_SIZE = 1024;

const synchronousNames = ['off', 'normal', 'full', 'extra'];
const checkpointModes = ['passive', 'full', 'restart', 'truncate'];

const expectNoLog = async (files, when) =>
{
  expectText(await loadFile(files.walPath), NO_FILE, `the log ${when}`);
  expectText(await loadFile(files.shmPath), NO_FILE, `the index of the log ${when}`);
};

// The journal mode as a sqlite3 that starts now sees it, beside sound notes that start with text.
const expectModeAndNotes = async (bench, mode, text) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, 'PRAGMA journal_mode;', mode);
  await expectNotes(sqlite, text);
  await sqlite.finish();
};

const checkConversionToWal = async (bench) =>
{
  const sqlite = await startSqliteWithNotes(bench, PAGE_SIZE);
  const writer = await createPagerWriter(bench);
  await expectAnswer(writer.program, 'checkpoint passive', 'ok none');
  await expectAnswer(writer.program, 'convert_to writeAheadLog', 'ok');
  await expectNoLog(bench, 'before the first transaction in WAL mode');
  expectText(await loadFile(bench.journalPath), NO_FILE, 'the journal of the conversion');
  await commitText(writer, NEW_TEXT);
  assert.notEqual(await loadFile(bench.walPath), NO_FILE, 'the log of the commit');
  await writer.program.finish();
  await expectNoLog(bench, 'behind the pager');

  // This sqlite3 has pages of the time before in its cache.
  await expectNotes(sqlite, NEW_TEXT);
  await expectAnswer(sqlite, 'PRAGMA journal_mode;', 'wal');
};

const writeTwoCommits = async (bench, createWriter) =>
{
  await createWalNotes(bench, PAGE_SIZE);
  const writer = await createWriter(bench);
  await commitText(writer, NEW_TEXT);
  await commitText(writer, 'cccc');

  return writer.program;
};

const openLogOfKilledSqlite = async (bench) =>
{
  const sqlite = await writeTwoCommits(bench, createSqliteWriter);
  await sqlite.kill();

  return bench.startPager();
};

// Each gives a pager on a log of two commits, the last of cccc, that the file has nothing of yet.
const logSources = [
  { name: 'its own log', openLog: (bench) => writeTwoCommits(bench, createPagerWriter) },
  { name: 'the log of a killed sqlite3', openLog: openLogOfKilledSqlite },
];

const checkConversionToRollback = async (bench, openLog) =>
{
  const pager = await openLog(bench);
  await expectAnswer(pager, 'convert_to rollbackJournal', 'ok');
  await expectNoLog(bench, 'behind the conversion');
  await expectAnswer(pager, 'checkpoint passive', 'ok none');

  // The pager is still there, and follows the rollback journal beside others.
  await expectModeAndNotes(bench, 'delete', 'cccc');
  await expectAnswer(pager, 'begin read', 'ok');
  await expectModeAndNotes(bench, 'delete', 'cccc');
  await expectPagerPages(pager, await loadFilePages(bench, PAGE_SIZE));
};

// The pager keeps its cache over both changes, and sees what sqlite3 wrote in each mode.
const checkConversionsBySqlite = async (bench) =>
{
  const sqlite = await startSqliteWithNotes(bench, PAGE_SIZE);
  const pager = await bench.startPager();
  await expectPagesInTransaction(pager, await loadFilePages(bench, PAGE_SIZE));

  await expectAnswer(sqlite, 'PRAGMA journal_mode = wal;', 'wal');
  await replaceTextBySql(sqlite, NEW_TEXT);
  await expectAnswer(sqlite, 'PRAGMA journal_mode = delete;', 'delete');
  await expectPagesInTransaction(pager, await loadFilePages(bench, PAGE_SIZE));
  await expectNotes(sqlite, NEW_TEXT);
  await expectAnswer(pager, 'checkpoint passive', 'ok none');

  await expectAnswer(sqlite, 'PRAGMA journal_mode = wal;', 'wal');
  await replaceTextBySql(sqlite, 'cccc');
  await sqlite.finish();
  await expectNoLog(bench, 'behind sqlite3');
  await expectPagesInTransaction(pager, await loadFilePages(bench, PAGE_SIZE));
  await expectAnswer(pager, 'checkpoint passive', 'ok 0|0|0');
  await pager.finish();
  await expectModeAndNotes(bench, 'wal', 'cccc');
};

// The file alone has every commit, also the one that would have stayed in the log.
const checkCleanEnd = async (bench, synchronous) =>
{
  await createWalNotes(bench, PAGE_SIZE);
  const writer = await createPagerWriter(bench);
  await expectAnswer(writer.program, `change synchronous ${synchronous}`, 'ok');
  await commitText(writer, NEW_TEXT);
  await writer.setVersionAlone(7);
  await writer.program.finish();
  await expectNoLog(bench, 'behind the pager');

  const { copy, sqlite } = await startSqliteOnCopy(bench);
  await expectNotes(sqlite, NEW_TEXT);
  await expectAnswer(sqlite, 'PRAGMA user_version; PRAGMA journal_mode;', '7\nwal');
  await expectWholeFile(copy, sqlite, PAGE_SIZE);
};

// A clean end of the pager takes the index of a killed sqlite3 with the log. Where that index comes back all the same,
// as after a crash of the machine, it knows of a log that is gone, and whoever comes first builds it anew.
const checkStaleIndex = async (bench) =>
{
  const pager = await openLogOfKilledSqlite(bench);
  const staleIndex = await readFile(bench.shmPath);
  await commitHeaderField(pager, 'user_version', 7);
  await pager.finish();
  await expectNoLog(bench, 'behind the pager');

  await writeFile(bench.shmPath, staleIndex);
  const nextPager = await bench.startPager();
  await expectPagesInTransaction(nextPager, await loadFilePages(bench, PAGE_SIZE));
  await nextPager.finish();
  await expectNoLog(bench, 'behind the next pager');

  await writeFile(bench.shmPath, staleIndex);
  const sqlite = bench.startSqlite();
  await expectNotes(sqlite, 'cccc');
  await expectAnswer(sqlite, 'PRAGMA user_version; PRAGMA user_version = 8;', '7');
  await sqlite.finish();
  await expectModeAndNotes(bench, 'wal', 'cccc');
};

const expectSameCheckpoint = async (params) =>
{
  const { bench, copy, pager, sqlite, mode } = params;
  const answer = await sqlite.ask(`PRAGMA wal_checkpoint(${mode});`);
  await expectAnswer(pager, `checkpoint ${mode}`, `ok ${answer}`);
  await expectFilePages(bench, PAGE_SIZE, await loadFilePages(copy, PAGE_SIZE));
  assert.equal(await loadFileSize(bench.walPath), await loadFileSize(copy.walPath),'the bytes of the log');
};

// Both begin with the same files, and give the same answers and leave the same pages: at first, at once again, and
// after one more commit, which starts the log anew.
const checkCheckpoint = async (bench, mode, openLog) =>
{
  const pager = await openLog(bench);
  const { copy, sqlite } = await startSqliteOnCopy(bench);
  const params = { bench: bench, copy: copy, pager: pager, sqlite: sqlite, mode: mode };
  await expectSameCheckpoint(params);
  await expectSameCheckpoint(params);

  await expectAnswer(sqlite, 'PRAGMA user_version = 7;', '');
  await commitHeaderField(pager, 'user_version', 7);
  await expectSameCheckpoint(params);

  await pager.kill();
  await expectNotes(sqlite, 'cccc');
  await expectModeAndNotes(bench, 'wal', 'cccc');
};

// The last commit in the log is of a smaller database, so the checkpoint has to cut the file.
const checkShrinkingCheckpoint = async (bench) =>
{
  await createWalNotes(bench, PAGE_SIZE);
  const writer = await createSqliteWriter(bench);
  await expectAnswer(writer.program, 'DELETE FROM note WHERE id > 20; VACUUM;', '');
  await writer.program.kill();
  const sizeBefore = await loadFileSize(bench.databasePath);

  const { copy, sqlite } = await startSqliteOnCopy(bench);
  const pager = await bench.startPager();
  await expectSameCheckpoint({ bench: bench, copy: copy, pager: pager, sqlite: sqlite, mode: 'passive' });
  assert.ok((await loadFileSize(bench.databasePath)) < sizeBefore, 'the file is smaller');
};

const checkAutoCheckpoint = async (bench) =>
{
  await createWalNotes(bench, PAGE_SIZE);
  const pagesBefore = await loadFilePages(bench, PAGE_SIZE);
  const writer = await createPagerWriter(bench);
  await commitText(writer, NEW_TEXT);
  await expectFilePages(bench, PAGE_SIZE, pagesBefore);

  const logSize = await loadFileSize(bench.walPath);
  const frameCount = (logSize - LOG_HEADER_LENGTH) / (FRAME_HEADER_LENGTH + PAGE_SIZE);
  await expectAnswer(writer.program, `change auto_checkpoint_frames ${frameCount + 2}`, 'ok');
  await writer.setVersionAlone(6);
  await expectFilePages(bench, PAGE_SIZE, pagesBefore);

  // This commit is the one that reaches the limit.
  await writer.setVersionAlone(7);
  await expectAnswer(writer.program, 'begin read', 'ok');
  await expectFilePages(bench, PAGE_SIZE, await loadPagerPages(writer.program));
  await writer.program.kill();
  await expectModeAndNotes(bench, 'wal', NEW_TEXT);
};

export const walCases = [
  { name: 'wal: the pager changes to WAL mode', run: checkConversionToWal },
  ...logSources.map((source) => ({
    name: `wal: the pager changes to the rollback journal over ${source.name}`,
    run: (bench) => checkConversionToRollback(bench, source.openLog),
  })),
  { name: 'wal: the pager follows sqlite3 through both changes', run: checkConversionsBySqlite },
  ...synchronousNames.map((synchronous) => ({
    name: `wal: a clean end of the pager leaves the file alone, synchronous ${synchronous}`,
    run: (bench) => checkCleanEnd(bench, synchronous),
  })),
  { name: 'wal: neither takes anything from an index that outlived its log', run: checkStaleIndex },
  ...checkpointModes.flatMap((mode) =>
    logSources.map((source) => ({
      name: `wal: a ${mode} checkpoint of the pager over ${source.name} is that of sqlite3`,
      run: (bench) => checkCheckpoint(bench, mode, source.openLog),
    })),
  ),
  { name: 'wal: a checkpoint of the pager cuts the file of a database that shrank', run: checkShrinkingCheckpoint },
  { name: 'wal: a commit of the pager checkpoints from the frames on it is told', run: checkAutoCheckpoint },
];
