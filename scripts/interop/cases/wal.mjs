import assert from 'node:assert/strict';

import { expectAnswer, expectText, loadFile } from '../bench.mjs';
import { createNotes, expectNotes, OLD_TEXT } from '../notes.mjs';

const REFUSAL = 'error the database is in WAL mode, which is not supported';

const checkRefusal = async (bench, isLogLeft) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, 'PRAGMA journal_mode = wal;', 'wal');
  await createNotes(sqlite);

  // sqlite3 writes the log into the database and deletes it when the last program finishes.
  if (!isLogLeft)
  {
    await sqlite.finish();
  }

  const fileBefore = await loadFile(bench.databasePath);
  const logBefore = await loadFile(bench.walPath);
  assert.equal(logBefore !== 'no such file', isLogLeft, 'whether the log stands beside the database');

  const pager = await bench.startPager();
  await expectAnswer(pager, 'begin read', REFUSAL);
  await expectAnswer(pager, 'begin reserved', REFUSAL);
  await expectAnswer(pager, 'begin exclusive', REFUSAL);
  expectText(await loadFile(bench.databasePath), fileBefore, 'the database after the refusal');
  expectText(await loadFile(bench.walPath), logBefore, 'the log after the refusal');

  await expectNotes(isLogLeft ? sqlite : bench.startSqlite(), OLD_TEXT);
};

export const walCases = [
  { name: 'wal: the pager refuses a database with its log', run: (bench) => checkRefusal(bench, true) },
  { name: 'wal: the pager refuses a database whose log is written back', run: (bench) => checkRefusal(bench, false) },
];
