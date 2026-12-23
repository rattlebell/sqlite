import { parseMarkdownTable } from '../rules/markdown-table.mjs';

const MESSAGE_COLUMN = 'Message';
const SCHEMA_COLUMN = 'What `parse` takes and SQLite refuses in the same words';

const toMessagePattern = (message) =>
{
  const parts = message.split('…').map((part) => RegExp.escape(part));

  return new RegExp(`^${parts.join('[^]*')}$`, 'u');
};

// The rows of the table "What parse refuses" in the README of sqlite_syntax: each message, in which … stands for any
// text, the pattern for it, and whether SQLite gives it too for what parse leaves to the schema.
export const parseRefusalTable = (readme) =>
{
  return parseMarkdownTable(readme, [MESSAGE_COLUMN, SCHEMA_COLUMN]).map((row) =>
  {
    const message = row[MESSAGE_COLUMN].replaceAll('`', '');

    return { message: message, pattern: toMessagePattern(message), isAlsoOfSchema: row[SCHEMA_COLUMN] !== '' };
  });
};

export const findRefusal = (refusals, message) =>
{
  return refusals.find((refusal) => refusal.pattern.test(message)) ?? null;
};

// Holds the answer of parse to that of sqlite3 for one statement. An answer is { isTaken: true } or
// { isTaken: false, message, place }. The verdict is 'taken', 'refused', 'left to the schema' for a statement that only
// sqlite3 refuses, 'refused for another fault' where sqlite3 looked at a name first and so says something else, or
// 'fault', with the reason.
export const judgeAnswers = (refusals, parserAnswer, sqliteAnswer) =>
{
  const sqliteRefusal = sqliteAnswer.isTaken ? null : findRefusal(refusals, sqliteAnswer.message);

  if (parserAnswer.isTaken)
  {
    if (sqliteAnswer.isTaken)
    {
      return { verdict: 'taken' };
    }

    return sqliteRefusal === null || sqliteRefusal.isAlsoOfSchema
      ? { verdict: 'left to the schema' }
      : { verdict: 'fault', reason: 'only sqlite3 refuses it, for a reason that parse knows' };
  }

  if (findRefusal(refusals, parserAnswer.message) === null)
  {
    return { verdict: 'fault', reason: 'the README has no row for the message of parse' };
  }

  if (sqliteAnswer.isTaken)
  {
    return { verdict: 'fault', reason: 'only parse refuses it' };
  }

  if (parserAnswer.message === sqliteAnswer.message)
  {
    return parserAnswer.place === sqliteAnswer.place
      ? { verdict: 'refused' }
      : { verdict: 'fault', reason: 'the places of the error differ' };
  }

  return sqliteRefusal === null || sqliteRefusal.isAlsoOfSchema
    ? { verdict: 'refused for another fault' }
    : { verdict: 'fault', reason: 'the messages differ' };
};
