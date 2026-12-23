import assert from 'node:assert/strict';

import { decodeHex, formatErrorPlace, normalizeShownText } from './questions.mjs';

// What the cases share that hold statements against sqlite3. A session is an object with the live program sqlite, and an
// answer is what questions.mjs makes of one.

const SHOWN_FAULTS = 10;

export const askSqlite = async (session, question) =>
{
  return question.parseAnswer(`${await session.sqlite.ask(question.command)}\n`);
};

// The answer behind the word refused of the test program: the offset, '-' for none, and the message in hex.
export const parseRefusal = (statement, offset, message) =>
{
  return {
    isTaken: false,
    message: normalizeShownText(decodeHex(message)),
    place: formatErrorPlace(statement, offset === '-' ? null : Number(offset)),
  };
};

export const formatAnswer = (answer) =>
{
  return answer.isTaken ? 'takes it' : `${answer.message}${answer.place}`;
};

export const expectNoFaults = (faults) =>
{
  assert.equal(faults.length, 0, `${faults.length} faults:\n\n${faults.slice(0, SHOWN_FAULTS).join('\n\n')}`);
};

// Of what both programs refuse, sqlite3 may name another fault for the share mostShare. others holds a text for each.
export const expectFewOtherFaults = (others, refusedCount, mostShare) =>
{
  assert.ok(
    others.length <= mostShare * refusedCount,
    [
      `sqlite3 names another fault for ${others.length} of ${refusedCount} it refuses too`,
      ...others.slice(0, SHOWN_FAULTS),
    ].join('\n\n'),
  );
};
