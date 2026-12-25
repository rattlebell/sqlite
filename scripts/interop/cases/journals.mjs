import {
  expectAnswer, expectFilePages, expectHalfWritten, expectPagesInTransaction, loadFilePages,
} from '../bench.mjs';
import {
  expectNotes,
  NEW_TEXT,
  OLD_TEXT,
  replaceText,
  replaceTextBySql,
  startSqliteWithNotes,
} from '../notes.mjs';

const PAGE_SIZE = 1024;

// Small enough that a transaction writes pages into the file before its commit.
const CACHE_LIMIT = 3;

const journalModes = ['delete', 'truncate', 'persist'];

const createDatabase = async (bench) =>
{
  const sqlite = await startSqliteWithNotes(bench, PAGE_SIZE);
  await sqlite.finish();
};

const checkRecoveryBySqlite = async (bench, journalMode) =>
{
  await createDatabase(bench);
  const pager = await bench.startPager({ journalMode: journalMode, cacheLimit: CACHE_LIMIT });

  // A commit first, so that the modes that keep the journal begin the next one over an old one.
  await expectAnswer(pager, 'begin reserved', 'ok');
  await replaceText({ pager: pager, oldText: OLD_TEXT, newText: NEW_TEXT });
  await expectAnswer(pager, 'commit', 'ok');
  await expectAnswer(pager, 'end', 'ok');
  const pagesBefore = await loadFilePages(bench, PAGE_SIZE);

  await expectAnswer(pager, 'begin reserved', 'ok');
  await expectAnswer(pager, 'append', `ok ${pagesBefore.length + 1}`);
  await replaceText({ pager: pager, oldText: NEW_TEXT, newText: 'cccc' });
  await pager.kill();
  await expectHalfWritten(bench, pagesBefore.join(''));

  const sqlite = bench.startSqlite();
  await expectNotes(sqlite, NEW_TEXT);
  await expectFilePages(bench, PAGE_SIZE, pagesBefore);
};

const checkRecoveryByPager = async (bench, journalMode) =>
{
  await createDatabase(bench);
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, `PRAGMA journal_mode = ${journalMode};`, journalMode);
  await expectAnswer(sqlite, `PRAGMA cache_size = ${CACHE_LIMIT};`, '');
  // sqlite3 journals no page it takes from the freelist, so a recovery leaves other bytes there: begin without one.
  // This is also the commit whose old journal the modes that keep it write over.
  await expectAnswer(sqlite, 'VACUUM; PRAGMA freelist_count;', '0');
  const pagesBefore = await loadFilePages(bench, PAGE_SIZE);

  await expectAnswer(sqlite, 'BEGIN;', '');
  await replaceTextBySql(sqlite, NEW_TEXT);
  await expectAnswer(sqlite, 'INSERT INTO note(body) SELECT body FROM note;', '');
  await sqlite.kill();
  await expectHalfWritten(bench, pagesBefore.join(''));

  const pager = await bench.startPager({ journalMode: journalMode });
  await expectPagesInTransaction(pager, pagesBefore);
  await expectFilePages(bench, PAGE_SIZE, pagesBefore);

  await expectNotes(bench.startSqlite(), OLD_TEXT);
  await expectFilePages(bench, PAGE_SIZE, pagesBefore);
};

export const journalCases = [
  ...journalModes.map((journalMode) => ({
    name: `journals: sqlite3 recovers from a kill of the pager in the journal mode ${journalMode}`,
    run: (bench) => checkRecoveryBySqlite(bench, journalMode),
  })),
  ...journalModes.map((journalMode) => ({
    name: `journals: the pager recovers from a kill of sqlite3 in the journal mode ${journalMode}`,
    run: (bench) => checkRecoveryByPager(bench, journalMode),
  })),
];
