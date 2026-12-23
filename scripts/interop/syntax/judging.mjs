import assert from 'node:assert/strict';

import { decodeHex, formatErrorPlace, normalizeShownText } from './questions.mjs';

// What the cases share that hold statements against sqlite3. A session is an object with the live program sqlite, and an
// answer is what questions.mjs makes of one. A judgement is a verdict with the text that shows it.

const SHOWN_FAULTS = 10;

// The messages of the part of SQLite that plans and codes a query, which sqlite_schema leaves to the planner.
const plannerPatterns = [/^no query solution$/u, /^too many RIGHT JOINs/u, /^at most \d+ tables in a join$/u];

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

// The verdict is 'taken', 'refused', 'refused for another fault', 'left to the planner', or 'fault' with the reasons.
// findDifferences gives what is different where both programs take the statement.
export const compareAnswers = (sqliteAnswer, packageAnswer, findDifferences) =>
{
  if (sqliteAnswer.isTaken && packageAnswer.isTaken)
  {
    const reasons = findDifferences(sqliteAnswer, packageAnswer);

    return { verdict: reasons.length === 0 ? 'taken' : 'fault', reasons: reasons };
  }

  if (packageAnswer.isTaken)
  {
    return plannerPatterns.some((pattern) => pattern.test(sqliteAnswer.message))
      ? { verdict: 'left to the planner', reasons: [] }
      : { verdict: 'fault', reasons: ['only sqlite3 refuses it'] };
  }

  if (sqliteAnswer.isTaken)
  {
    return { verdict: 'fault', reasons: ['only the package refuses it'] };
  }

  if (sqliteAnswer.message !== packageAnswer.message)
  {
    return { verdict: 'refused for another fault', reasons: ['the messages differ'] };
  }

  return sqliteAnswer.place === packageAnswer.place
    ? { verdict: 'refused', reasons: [] }
    : { verdict: 'fault', reasons: ['the places of the error differ'] };
};

export const pickTexts = (judgements, verdict) =>
{
  return judgements.filter((judgement) => judgement.verdict === verdict).map((judgement) => judgement.text);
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

export const expectSameVerdicts = (judgements, mostShare) =>
{
  expectNoFaults(pickTexts(judgements, 'fault'));
  const others = pickTexts(judgements, 'refused for another fault');
  expectFewOtherFaults(others, others.length + pickTexts(judgements, 'refused').length, mostShare);
};
