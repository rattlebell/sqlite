import assert from 'node:assert/strict';

import { expectAnswer, expectPagerPages, expectPagesInTransaction, loadFilePages } from '../bench.mjs';
import { BUSY, createLockCases, createSqliteParty, DONE } from '../locks.mjs';
import { createWalNotes } from '../logs.mjs';
import {
  createNotes,
  expectNotes,
  NEW_TEXT,
  OLD_TEXT,
  replaceText,
  replaceTextBySql,
  startSqliteWithNotes,
} from '../notes.mjs';

const PAGE_SIZE = 1024;

// The version of the parties is the user_version of the header.
const versionSql = {
  readsVersion: 'PRAGMA user_version;',
  writeVersion: (version) => `PRAGMA user_version = ${version};`,
};

const createPagerParty = async (bench) =>
{
  const pager = await bench.startPager();
  const ask = async (command) =>
  {
    const answer = await pager.ask(command);

    if (answer === 'error the database is locked')
    {
      return BUSY;
    }

    assert.match(answer, /^ok\b/u, `the answer of the pager to "${command}"`);

    return DONE;
  };
  const readOn = async () =>
  {
    return /user_version=(-?\d+)/u.exec(await pager.ask('header'))?.[1];
  };
  const change = (version) => ask(`set user_version ${version}`);
  const leave = () => ask('end');
  // The pager goes on reading after a commit, where sqlite3 has no transaction left.
  const commit = async () => ((await ask('commit')) === BUSY ? BUSY : await leave());
  const begins = { shared: 'begin read', reserved: 'begin reserved', exclusive: 'begin exclusive' };

  return {
    name: 'the pager',
    hold: (lock) => ask(begins[lock]),
    readOn: readOn,
    change: change,
    commit: commit,
    leave: leave,

    read: async () =>
    {
      if ((await ask('begin read')) === BUSY)
      {
        return BUSY;
      }

      const version = await readOn();
      await leave();

      return version;
    },

    write: async (version) =>
    {
      if ((await ask('begin reserved')) === BUSY)
      {
        return BUSY;
      }

      await change(version);
      const outcome = await commit();
      await leave();

      return outcome;
    },

    finish: () => pager.finish(),
  };
};

const createParties = async (bench, isWalMode) =>
{
  await (isWalMode ? createWalNotes(bench, PAGE_SIZE) : createNotes(bench.startSqlite()));

  return [await createPagerParty(bench), createSqliteParty(bench, versionSql)];
};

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

export const lockCases = [
  ...createLockCases({ subject: 'locks', packageParty: 'the pager', createParties: createParties }),
  { name: 'locks: each program sees the pages the other committed', run: checkSeenCommits },
];
