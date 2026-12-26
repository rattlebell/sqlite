import assert from 'node:assert/strict';

import {
  AMOUNT_DIGITS,
  AMOUNT_LABEL,
  amountDigitsSql,
  createBank,
  expectSoundBank,
  PAGE_SIZE,
  START_AMOUNT,
} from './bank.mjs';
import { DATABASE_NAME, expectAnswer, loadFilePages } from './bench.mjs';

// A pager that dies right before each call to its file system in turn, over the log of a bank: it opens the log, moves
// an amount in one commit, copies the log back, moves another one into the log that starts anew, and leaves.

// The first byte of a leaf page of a table with rowids.
const TABLE_LEAF = 0x0d;

// More than any run makes, so that one that never comes to its end is a failure.
const MOST_CALLS = 1000;

// Where the pager finds the digits of the first two rows of the bank. The root of the table, which was a leaf page once,
// still has the bytes of a row in its unused space.
const findDigits = async (bench) =>
{
  const pages = await loadFilePages(bench, PAGE_SIZE);
  const places = pages.flatMap((page, i) =>
  {
    const image = Buffer.from(page, 'hex');
    const offset = image.indexOf(AMOUNT_LABEL);

    return image[0] !== TABLE_LEAF || offset === -1 ? [] : [{ page: i + 1, offset: offset + AMOUNT_LABEL.length }];
  });

  return places.slice(0, 2);
};

const toDigits = (amount) => Buffer.from(String(amount).padStart(AMOUNT_DIGITS, '0')).toString('hex');

// Commits that the second of the two rows has moved more than at the start, and the first one as much less.
const buildCommit = (digits, moved) =>
{
  const amounts = [START_AMOUNT - moved, START_AMOUNT + moved];

  return [
    'begin reserved',
    ...digits.map(({ page, offset }, i) => `write ${page} ${offset} ${toDigits(amounts[i])}`),
    'commit',
    'end',
  ];
};

// What the rows may have moved behind a death: what a commit that the pager answered moved, or one that it had begun.
export const findPossibleMoves = (commands, answerCount, { before, first, second }) =>
{
  const answered = commands.slice(0, answerCount).filter((command) => command === 'commit').length;

  return [[before, first], [first, second], [second]][answered];
};

const loadMoved = async (sqlite) =>
{
  const sql = `SELECT ${amountDigitsSql} - ${START_AMOUNT} FROM bank WHERE ${amountDigitsSql} + 0 <> ${START_AMOUNT};`;
  const rows = (await sqlite.ask(sql)).split('\n').filter((row) => row !== '').map(Number);
  assert.ok(rows.length === 0 || (rows.length === 2 && rows[0] === -rows[1]), `both rows of a commit: ${rows}`);

  return rows.length === 0 ? 0 : Math.abs(rows[0]);
};

// With isWatched a sqlite3 has the database open all along, so that the index stays and the pager is never the last one.
// Else one opens it behind each death, so that the pager recovers what the one before left, and deletes the log.
export const checkDeaths = async (bench, { isWatched, checkpointMode }) =>
{
  await createBank(bench, 1);
  const digits = await findDigits(bench);
  const watcher = isWatched ? bench.startSqlite() : null;
  let moved = 0;
  let isThrough = false;

  for (let call = 1; !isThrough; call += 1)
  {
    assert.ok(call < MOST_CALLS, 'the pager comes to its end');
    bench.restartSteps(`the pager dies before its call ${call}`);
    const moves = { before: moved, first: 2 * call - 1, second: 2 * call };
    const commands = [
      `open ${DATABASE_NAME} delete 1 ${call}`,
      ...buildCommit(digits, moves.first),
      `checkpoint ${checkpointMode}`,
      ...buildCommit(digits, moves.second),
      // Has the pager leave the bank before its last answer.
      'open left.db delete 1',
    ];
    const answers = [];

    for await (const line of bench.startTestProgram('pager').runThrough(
      `${commands.map((command) => `pager ${command}`).join('\n')}\n`,
    ))
    {
      assert.match(line, /^ok\b/u, `the answer to "${commands[answers.length]}"`);
      answers.push(line);
    }

    isThrough = answers.length === commands.length;
    const sqlite = watcher ?? bench.startSqlite();
    moved = await loadMoved(sqlite);
    const possible = findPossibleMoves(commands, answers.length, moves);
    assert.ok(possible.includes(moved), `${moved} is moved behind ${answers.length} answers, not ${possible}`);
    // It goes on at once, whatever the pager held.
    await expectAnswer(sqlite, `INSERT INTO history VALUES (${call}, NULL);`, '');

    if (watcher === null)
    {
      // Now and then the log stays for the next pager.
      await (call % 2 === 0 ? sqlite.kill() : sqlite.finish());
    }
  }

  await watcher?.finish();
  await expectSoundBank(bench.startSqlite());
};
