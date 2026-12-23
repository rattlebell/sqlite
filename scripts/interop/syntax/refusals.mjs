import { parseMarkdownTable } from '../../rules/markdown-table.mjs';

const PARSER_MESSAGE_COLUMN = 'Message';
const SHARED_MESSAGE_COLUMN = 'What `parse` takes and SQLite refuses in the same words';
const SCHEMA_MESSAGE_COLUMN = 'Message of SQLite alone';

// In a message … stands for any text, and pattern matches it.
const parseMessageCell = (cell) =>
{
  const message = cell.replaceAll('`', '');
  const parts = message.split('…').map((part) => RegExp.escape(part));

  return { message: message, pattern: new RegExp(`^${parts.join('[^]*')}$`, 'u') };
};

// The two tables of the section "What parse refuses" in the README of sqlite_syntax: the messages of parse, each with
// whether SQLite gives it too for what parse leaves to the schema, and those SQLite alone gives.
export const parseRefusalTables = (readme) =>
{
  return {
    ofParser: parseMarkdownTable(readme, [PARSER_MESSAGE_COLUMN, SHARED_MESSAGE_COLUMN]).map((row) => ({
      ...parseMessageCell(row[PARSER_MESSAGE_COLUMN]),
      isAlsoOfSchema: row[SHARED_MESSAGE_COLUMN] !== '',
    })),
    ofSchema: parseMarkdownTable(readme, [SCHEMA_MESSAGE_COLUMN]).map((row) =>
      parseMessageCell(row[SCHEMA_MESSAGE_COLUMN]),
    ),
  };
};

export const findRefusal = (refusals, message) =>
{
  return refusals.find((refusal) => refusal.pattern.test(message)) ?? null;
};

const isLeftToSchema = (refusalTables, message) =>
{
  const parserRefusal = findRefusal(refusalTables.ofParser, message);

  return parserRefusal === null
    ? findRefusal(refusalTables.ofSchema, message) !== null
    : parserRefusal.isAlsoOfSchema;
};

const buildFault = (reason) =>
{
  return { verdict: 'fault', reason: reason };
};

// Holds the answer of parse to that of sqlite3 for one statement. An answer is { isTaken: true } or
// { isTaken: false, message, place }.
export const judgeAnswers = (refusalTables, parserAnswer, sqliteAnswer) =>
{
  if (!parserAnswer.isTaken && findRefusal(refusalTables.ofParser, parserAnswer.message) === null)
  {
    return buildFault('the README has no row for the message of parse');
  }

  if (sqliteAnswer.isTaken)
  {
    return parserAnswer.isTaken ? { verdict: 'taken' } : buildFault('only parse refuses it');
  }

  if (parserAnswer.message === sqliteAnswer.message)
  {
    return parserAnswer.place === sqliteAnswer.place
      ? { verdict: 'refused' }
      : buildFault('the places of the error differ');
  }

  if (!isLeftToSchema(refusalTables, sqliteAnswer.message))
  {
    return buildFault(
      findRefusal(refusalTables.ofParser, sqliteAnswer.message) === null
        ? 'the README has no row for the message of sqlite3'
        : 'sqlite3 refuses it for a reason that parse knows',
    );
  }

  // sqlite3 looks names up while it still parses, so it may name a wrong one before the fault parse finds.
  return { verdict: parserAnswer.isTaken ? 'left to the schema' : 'refused for another fault' };
};

// Which of both programs refuses a statement with the message of a limit. Any answer but 'both' and 'neither' is a
// fault that judgeAnswers cannot see, since sqlite3 may refuse the statement for the schema as well.
export const findLimitedPrograms = (refusalTables, message, parserAnswer, sqliteAnswer) =>
{
  const { pattern } = findRefusal(refusalTables.ofParser, message);
  const isLimited = (answer) => !answer.isTaken && pattern.test(answer.message);

  if (isLimited(parserAnswer))
  {
    return isLimited(sqliteAnswer) ? 'both' : 'parse alone';
  }

  return isLimited(sqliteAnswer) ? 'sqlite3 alone' : 'neither';
};
