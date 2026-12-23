import { expectAnswer, expectPagerPages, loadFilePages } from '../bench.mjs';
import { createNotes, expectNotes, NEW_TEXT, OLD_TEXT, replaceText } from '../notes.mjs';

const pageSizes = [512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];
// 32 are the most a page of 512 bytes can spare.
const reservedByteCounts = [0, 32];
// Each at the index PRAGMA auto_vacuum has for it.
const autoVacuumModes = ['none', 'full', 'incremental'];
const journalModes = ['delete', 'truncate', 'persist', 'memory', 'off'];

const PAGE_SIZE = 1024;

const checkLayout = async (bench, layout) =>
{
  const { pageSize, reserved, autoVacuum } = layout;
  const headerStart = `page_size=${pageSize} reserved=${reserved} auto_vacuum=${autoVacuumModes.indexOf(autoVacuum)}`;

  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, `.filectrl reserve_bytes ${reserved}`, `${reserved}`);
  await expectAnswer(sqlite, `PRAGMA page_size = ${pageSize}; PRAGMA auto_vacuum = ${autoVacuum};`, '');
  await createNotes(sqlite);

  const pager = await bench.startPager();
  await expectAnswer(pager, 'begin read', 'ok');
  await expectAnswer(pager, 'header', `ok ${headerStart} user_version=0 application_id=0`);
  await expectPagerPages(pager, await loadFilePages(bench, pageSize));
  await expectAnswer(pager, 'end', 'ok');

  await expectAnswer(pager, 'begin reserved', 'ok');
  await expectAnswer(pager, 'set user_version -7', 'ok');
  await expectAnswer(pager, 'set application_id 1234567890', 'ok');
  await expectAnswer(pager, 'commit', 'ok');
  await expectAnswer(pager, 'end', 'ok');

  await expectAnswer(sqlite, 'PRAGMA user_version; PRAGMA application_id;', '-7\n1234567890');
  await expectNotes(sqlite, OLD_TEXT);
};

const checkCommit = async (bench, journalMode) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, `PRAGMA page_size = ${PAGE_SIZE};`, '');
  await createNotes(sqlite);

  const pager = await bench.startPager({ journalMode: journalMode, cacheLimit: 3 });
  await expectAnswer(pager, 'begin reserved', 'ok');
  await replaceText({ bench: bench, pager: pager, pageSize: PAGE_SIZE, oldText: OLD_TEXT, newText: NEW_TEXT });
  await expectAnswer(pager, 'commit', 'ok');
  await expectAnswer(pager, 'end', 'ok');

  await expectNotes(sqlite, NEW_TEXT);
};

const expectNotesAfter = async (pager, sqlite, text) =>
{
  await expectAnswer(pager, 'end', 'ok');
  await expectNotes(sqlite, text);
};

const checkSavepoints = async (bench) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, `PRAGMA page_size = ${PAGE_SIZE};`, '');
  await createNotes(sqlite);
  const change = { bench: bench, pageSize: PAGE_SIZE, oldText: OLD_TEXT };

  // The file has the old pages until the commit, so each change finds the places of the old text there.
  const pager = await bench.startPager();
  await expectAnswer(pager, 'begin reserved', 'ok');
  await replaceText({ ...change, pager: pager, newText: NEW_TEXT });
  await expectAnswer(pager, 'savepoint', 'ok 0');
  await replaceText({ ...change, pager: pager, newText: 'cccc' });
  await expectAnswer(pager, 'rollback_to 0', 'ok');
  await expectAnswer(pager, 'release 0', 'ok');
  await expectAnswer(pager, 'commit', 'ok');
  await expectNotesAfter(pager, sqlite, NEW_TEXT);

  await expectAnswer(pager, 'begin reserved', 'ok');
  await replaceText({ ...change, pager: pager, oldText: NEW_TEXT, newText: 'dddd' });
  await expectAnswer(pager, 'rollback', 'ok');
  await expectNotesAfter(pager, sqlite, NEW_TEXT);
};

// A page the pager adds belongs to no tree and no list, which is what sqlite3 finds, and is gone once it is cut off.
const checkLength = async (bench) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, `PRAGMA page_size = ${PAGE_SIZE};`, '');
  await createNotes(sqlite);
  const pageCount = (await loadFilePages(bench, PAGE_SIZE)).length;

  const pager = await bench.startPager();
  await expectAnswer(pager, 'begin reserved', 'ok');
  await expectAnswer(pager, 'append', `ok ${pageCount + 1}`);
  await expectAnswer(pager, 'commit', 'ok');
  await expectAnswer(pager, 'end', 'ok');
  await expectAnswer(
    sqlite,
    'PRAGMA page_count; PRAGMA integrity_check;',
    `${pageCount + 1}\n*** in database main ***\nPage ${pageCount + 1}: never used`,
  );

  await expectAnswer(pager, 'begin reserved', 'ok');
  await expectAnswer(pager, `truncate ${pageCount}`, 'ok');
  await expectAnswer(pager, 'commit', 'ok');
  await expectAnswer(pager, 'end', 'ok');
  await expectAnswer(sqlite, 'PRAGMA page_count;', `${pageCount}`);
  await expectNotes(sqlite, OLD_TEXT);
};

const checkNewDatabase = async (bench, autoVacuum) =>
{
  const pager = await bench.startPager();
  await expectAnswer(pager, 'begin reserved', 'ok');
  await expectAnswer(pager, `create ${PAGE_SIZE} 32 ${autoVacuum}`, 'ok');
  // The page header of an empty leaf of a table, whose content begins at the end of the usable bytes.
  const contentStart = (PAGE_SIZE - 32).toString(16).padStart(4, '0');
  await expectAnswer(pager, `write 1 100 0d00000000${contentStart}00`, 'ok');
  await expectAnswer(pager, 'commit', 'ok');
  await expectAnswer(pager, 'end', 'ok');

  const sqlite = bench.startSqlite();
  await expectAnswer(
    sqlite,
    'PRAGMA integrity_check; PRAGMA page_size; PRAGMA auto_vacuum; PRAGMA encoding;',
    `ok\n${PAGE_SIZE}\n${autoVacuumModes.indexOf(autoVacuum)}\nUTF-8`,
  );
  await createNotes(sqlite);
  await expectNotes(sqlite, OLD_TEXT);
  await expectAnswer(pager, 'begin read', 'ok');
  await expectPagerPages(pager, await loadFilePages(bench, PAGE_SIZE));
};

const layouts = pageSizes.flatMap((pageSize) =>
  reservedByteCounts.flatMap((reserved) =>
    autoVacuumModes.map((autoVacuum) => ({ pageSize: pageSize, reserved: reserved, autoVacuum: autoVacuum })),
  ),
);

export const pageCases = [
  ...layouts.map((layout) => ({
    name: `pages: ${layout.pageSize} bytes, ${layout.reserved} of them reserved, auto-vacuum ${layout.autoVacuum}`,
    run: (bench) => checkLayout(bench, layout),
  })),
  ...journalModes.map((journalMode) => ({
    name: `pages: sqlite3 reads a commit of the pager in the journal mode ${journalMode}`,
    run: (bench) => checkCommit(bench, journalMode),
  })),
  { name: 'pages: sqlite3 reads what a savepoint and a rollback of the pager left', run: checkSavepoints },
  { name: 'pages: sqlite3 sees a page the pager adds and cuts off', run: checkLength },
  ...autoVacuumModes.map((autoVacuum) => ({
    name: `pages: sqlite3 fills a database the pager made, auto-vacuum ${autoVacuum}`,
    run: (bench) => checkNewDatabase(bench, autoVacuum),
  })),
];
