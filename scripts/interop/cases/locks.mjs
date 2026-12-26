import { expectAnswer, expectPagerPages, expectPagesInTransaction, loadFilePages } from '../bench.mjs';
import { createLockCases } from '../locks.mjs';
import {
  expectNotes,
  NEW_TEXT,
  OLD_TEXT,
  replaceText,
  replaceTextBySql,
  startSqliteWithNotes,
} from '../notes.mjs';
import { createPagerParty } from '../parties.mjs';
import { createSharedLogCases } from '../shared-logs.mjs';

const PAGE_SIZE = 1024;

// Both programs keep pages in memory between their transactions, and have to see that these are old.
const checkSeenCommits = async (bench) =>
{
  const sqlite = await startSqliteWithNotes(bench, PAGE_SIZE);
  const pager = await bench.startPager();
  await expectPagesInTransaction(pager, await loadFilePages(bench, PAGE_SIZE));

  await replaceTextBySql(sqlite, NEW_TEXT);
  await expectAnswer(pager, 'begin reserved', 'ok');
  await expectPagerPages(pager, await loadFilePages(bench, PAGE_SIZE));

  await expectNotes(sqlite, NEW_TEXT);
  await replaceText({ pager: pager, oldText: NEW_TEXT, newText: OLD_TEXT });
  await expectAnswer(pager, 'commit', 'ok');
  await expectAnswer(pager, 'end', 'ok');
  await expectNotes(sqlite, OLD_TEXT);
};

const parties = { subject: 'locks', packageParty: 'the pager', createPackageParty: createPagerParty };

export const lockCases = [
  ...createLockCases(parties),
  ...createSharedLogCases(parties),
  { name: 'locks: each program sees the pages the other committed', run: checkSeenCommits },
];
