import assert from 'node:assert/strict';

import { askForValue } from '../bench.mjs';
import { buildRunQuestion, decodeHex, decodeStatement, formatErrorPlace, normalizeShownText } from './questions.mjs';

// What the cases share that hold statements against sqlite3. A session is an object with the live program sqlite, and an
// answer is { isTaken: true } or { isTaken: false, message, place }, with more of what the question asks for. A
// judgement is a verdict with the text that shows it.

const SHOWN_FAULTS = 10;

export const askSqlite = async (session, question) =>
{
  return question.parseAnswer(`${await session.sqlite.ask(question.command)}\n`);
};

// The rows of a query that sqlite3 has to take.
export const loadRows = async (session, query) =>
{
  const answer = await askSqlite(session, buildRunQuestion(query));
  assert.ok(answer.isTaken, `sqlite3 refuses ${query}: ${answer.message}`);

  return answer.rows;
};

// The answer of the test program to a command about a statement, with the words behind state, which is what it says of
// one it takes.
export const askPackage = async (program, command, { statement, state }) =>
{
  const [answerState, ...words] = (await askForValue(program, command)).split(' ');

  if (answerState === 'refused')
  {
    const [offset, message] = words;

    return {
      isTaken: false,
      message: normalizeShownText(decodeHex(message)),
      place: formatErrorPlace(statement, offset === '-' ? null : Number(offset)),
    };
  }

  const subject = `what the package says of ${decodeStatement(statement)}: ${decodeHex(words[0] ?? '')}`;
  assert.equal(answerState, state, subject);

  return { isTaken: true, words: words };
};

export const formatAnswer = (answer) =>
{
  return answer.isTaken ? 'takes it' : `${answer.message}${answer.place}`;
};

export const formatAnswers = (sqliteAnswer, packageAnswer) =>
{
  return [`sqlite3: ${formatAnswer(sqliteAnswer)}`, `package: ${formatAnswer(packageAnswer)}`];
};

const buildFault = (reason) =>
{
  return { verdict: 'fault', reasons: [reason] };
};

// The verdict is 'taken', 'refused', 'refused for another fault', 'left' where the package leaves the fault to a later
// part, or 'fault' with the reasons. findRefusalFault gets both answers where sqlite3 refuses a statement and the package
// does not say the same. It gives the reason why that is a fault, or null.
export const compareAnswers = (sqliteAnswer, packageAnswer, findRefusalFault) =>
{
  if (sqliteAnswer.isTaken)
  {
    return packageAnswer.isTaken ? { verdict: 'taken', reasons: [] } : buildFault('only the package refuses it');
  }

  if (sqliteAnswer.message === packageAnswer.message)
  {
    return sqliteAnswer.place === packageAnswer.place
      ? { verdict: 'refused', reasons: [] }
      : buildFault('the places of the error differ');
  }

  const refusalFault = findRefusalFault(sqliteAnswer, packageAnswer);

  if (refusalFault !== null)
  {
    return buildFault(refusalFault);
  }

  return packageAnswer.isTaken
    ? { verdict: 'left', reasons: [] }
    : { verdict: 'refused for another fault', reasons: ['the messages differ'] };
};

export const pickTexts = (judgements, verdict) =>
{
  return judgements.filter((judgement) => judgement.verdict === verdict).map((judgement) => judgement.text);
};

export const expectNoFaults = (faults) =>
{
  assert.equal(faults.length, 0, `${faults.length} faults:\n\n${faults.slice(0, SHOWN_FAULTS).join('\n\n')}`);
};

// No judgement has a fault, and of what both programs refuse, sqlite3 names another fault for the share mostShare at
// most.
export const expectSameVerdicts = (judgements, mostShare) =>
{
  expectNoFaults(pickTexts(judgements, 'fault'));
  const others = pickTexts(judgements, 'refused for another fault');
  const refusedCount = others.length + pickTexts(judgements, 'refused').length;
  assert.ok(
    others.length <= mostShare * refusedCount,
    [
      `sqlite3 names another fault for ${others.length} of ${refusedCount} it refuses too`,
      ...others.slice(0, SHOWN_FAULTS),
    ].join('\n\n'),
  );
};
