import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

import { askForValue, expectAnswer, LARGE_CACHE, loadFilePages } from './bench.mjs';
import { createNotes, OLD_TEXT, replaceText, replaceTextBySql } from './notes.mjs';

export const LOG_HEADER_LENGTH = 32;
export const FRAME_HEADER_LENGTH = 24;

export const COPY_NAME = 'copy.db';

export const checkpointModes = ['passive', 'full', 'restart', 'truncate'];

// files is a bench or a copy of one. areThere says whether its log and its index lie beside the database.
export const expectLogFiles = (files, areThere, when) =>
{
  const logPaths = [files.walPath, files.shmPath];
  assert.deepEqual(logPaths.map(existsSync), [areThere, areThere], `the log and its index ${when}`);
};

// A sqlite3 on a copy of the database and its log, so that the files of the bench stay as they are.
export const startSqliteOnCopy = async (bench) =>
{
  const copy = await bench.copyDatabase(COPY_NAME);

  return { copy: copy, sqlite: bench.startSqlite({ databaseName: COPY_NAME }) };
};

// The notes in WAL mode, each page in the file, and no log beside it.
export const createWalNotes = async (bench, pageSize) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, `PRAGMA page_size = ${pageSize}; PRAGMA journal_mode = wal;`, 'wal');
  await createNotes(sqlite);
  await sqlite.finish();
};

// Has sqlite3 write the log back into the file, which then has the pages its header states and no more: their number
// came from the last commit in the log. files are the paths of the database sqlite has open.
export const expectWholeFile = async (files, sqlite, pageSize) =>
{
  await expectAnswer(sqlite, 'PRAGMA wal_checkpoint(TRUNCATE);', '0|0|0');
  const pages = await loadFilePages(files, pageSize);
  const statedPageCount = Buffer.from(pages[0], 'hex').readUInt32BE(28);
  assert.equal(pages.length, statedPageCount, 'the pages of the file against the count in its header');
  await expectAnswer(sqlite, 'PRAGMA page_count;', `${statedPageCount}`);

  return pages;
};

// A transaction of its own, which writes page 1 alone.
export const commitHeaderField = async (pager, field, value) =>
{
  await expectAnswer(pager, 'begin reserved', 'ok');
  await expectAnswer(pager, `set ${field} ${value}`, 'ok');
  await expectAnswer(pager, 'commit', 'ok');
  await expectAnswer(pager, 'end', 'ok');
};

// A writer changes the notes of a database in WAL mode, through the pager or through sqlite3, and checkpoints only when
// told, by a passive one whose row it gives. replace puts newText at the start of every note in place of the text there.

export const createPagerWriter = async (bench, cacheLimit = LARGE_CACHE) =>
{
  const pager = await bench.startPager({ cacheLimit: cacheLimit });
  await expectAnswer(pager, 'change auto_checkpoint_frames 0', 'ok');
  let text = OLD_TEXT;

  const writer = {
    program: pager,
    begin: () => expectAnswer(pager, 'begin reserved', 'ok'),

    commit: async () =>
    {
      await expectAnswer(pager, 'commit', 'ok');
      await expectAnswer(pager, 'end', 'ok');
    },

    replace: async (newText) =>
    {
      await replaceText({ pager: pager, oldText: text, newText: newText });
      text = newText;
    },

    replaceAndUndo: async (newText) =>
    {
      const textBefore = text;
      await expectAnswer(pager, 'savepoint', 'ok 0');
      await writer.replace(newText);
      await expectAnswer(pager, 'rollback_to 0', 'ok');
      text = textBefore;
    },

    setVersionAlone: (version) => commitHeaderField(pager, 'user_version', version),

    checkpoint: () => askForValue(pager, 'checkpoint passive'),
  };

  return writer;
};

export const createSqliteWriter = async (bench, cacheLimit = LARGE_CACHE) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, `PRAGMA cache_size = ${cacheLimit}; PRAGMA wal_autocheckpoint = 0;`, '0');
  const replace = (newText) => replaceTextBySql(sqlite, newText);

  return {
    program: sqlite,
    begin: () => expectAnswer(sqlite, 'BEGIN;', ''),
    commit: () => expectAnswer(sqlite, 'COMMIT;', ''),
    replace: replace,

    replaceAndUndo: async (newText) =>
    {
      await expectAnswer(sqlite, 'SAVEPOINT part;', '');
      await replace(newText);
      await expectAnswer(sqlite, 'ROLLBACK TO part;', '');
    },

    setVersionAlone: (version) => expectAnswer(sqlite, `PRAGMA user_version = ${version};`, ''),

    checkpoint: () => sqlite.ask('PRAGMA wal_checkpoint;'),
  };
};

export const checkpointWholeLog = async (writer) =>
{
  assert.match(await writer.checkpoint(), /^0\|([1-9]\d*)\|\1$/u, 'a whole checkpoint');
};

export const commitText = async (writer, text) =>
{
  await writer.begin();
  await writer.replace(text);
  await writer.commit();
};
