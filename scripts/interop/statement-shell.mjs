// How sqlite3 is asked about statements, as shell.c of SQLite reads them: a file for the command .read, in which each
// statement stands in a heredoc of its own, since the shell takes what is left at the end of that as it is, also an
// incomplete one. A statement is a string of bytes, as statements.mjs has it.

import { decodeStatement } from './statements.mjs';

const HEREDOC_END = '%%end-of-heredoc%%';
const SCHEMA_START = '%%schema%%';
const ANSWER_END = '%%end-of-answer%%';

const formatHeredoc = (lines) =>
{
  return [`.read <<${HEREDOC_END}`, ...lines, HEREDOC_END];
};

// The shell drops a carriage return at the end of a line, which the last one has in the file too.
export const normalizeLineEnds = (statement) =>
{
  return statement.replaceAll(/\r+(?=\n|$)/gu, '');
};

// Where a line ends behind a semicolon, the shell may run what stands before as a statement of its own.
export const joinLinesBehindSemicolon = (statement) =>
{
  return statement.replace(/;[^]*$/u, (rest) => rest.replaceAll('\n', ' '));
};

// What reading an answer by lines makes of a text: every line end is a line feed. How many replacement characters stand
// for damaged bytes depends on where a pipe cut them.
export const normalizeShownText = (text) =>
{
  return text.replaceAll(/\r\n|[\r\u2028\u2029]/gu, '\n').replaceAll(/\ufffd+/gu, '\ufffd');
};

const placePattern = /\n {2}[^\n]*\n +(?:\^--- error here|error here ---\^)$/u;

// The shell writes an error in one piece, but behind or before the rows of the same statement. The first row of EXPLAIN
// is there once the statement was taken.
const parseStatementAnswer = (answer) =>
{
  const shown = /^Parse error near line \d+ of <heredoc>: (?<error>[^]*)\n$/mu.exec(answer)?.groups.error;

  if (shown === undefined || /^0\|Init\|/mu.test(answer))
  {
    return { isTaken: true };
  }

  const error = normalizeShownText(shown);
  const place = placePattern.exec(error)?.[0] ?? '';

  return { isTaken: false, message: error.slice(0, error.length - place.length), place: place };
};

// A question is { script, parseAnswer }: the lines sqlite3 reads, and what makes a value of what it prints. This one
// has the value { isTaken: true } or { isTaken: false, message, place }, where place is what formatErrorPlace gives.
export const buildStatementQuestion = (statement) =>
{
  return { script: formatHeredoc([statement]), parseAnswer: parseStatementAnswer };
};

// Runs a CREATE statement and takes it back. The value has schemaTexts too, the column sql of the schema tables in hex.
export const buildCreateQuestion = (statement) =>
{
  return {
    script: [
      'BEGIN;',
      ...formatHeredoc([statement]),
      `.print ${SCHEMA_START}`,
      'SELECT lower(hex(sql)) FROM sqlite_schema UNION ALL SELECT lower(hex(sql)) FROM sqlite_temp_schema;',
      'ROLLBACK;',
      // Reads the schema again, since an error found while that is read has no place.
      'SELECT 1 FROM sqlite_schema WHERE 0;',
    ],
    parseAnswer: (answer) =>
    {
      const [statementAnswer, schemaAnswer] = answer.split(`${SCHEMA_START}\n`);

      return { ...parseStatementAnswer(statementAnswer), schemaTexts: schemaAnswer.match(/^[0-9a-f]+$/gmu) ?? [] };
    },
  };
};

// Whether the shell, which reads on until a statement is complete, takes the .endif behind it for a part of it. Nothing
// runs inside an .if that is false. The value is null where a line of the statement could be a command of the shell.
export const buildCompletenessQuestion = (statement) =>
{
  const hasCommandLine = /^[.#]/mu.test(statement);

  return {
    script: hasCommandLine ? [] : formatHeredoc(['.if 0', statement, '.endif']),
    parseAnswer: (answer) => (hasCommandLine ? null : !answer.includes('unterminated .if')),
  };
};

// The bytes of the file for .read.
export const formatShellFile = (questions) =>
{
  const lines = questions.flatMap((question) => [...question.script, `.print ${ANSWER_END}`]);

  return Buffer.from(`${lines.join('\n')}\n`, 'latin1');
};

export const parseShellAnswers = (questions, shown) =>
{
  const answers = `${shown}\n`.split(`${ANSWER_END}\n`).slice(0, -1);

  if (answers.length !== questions.length)
  {
    throw new Error(`sqlite3 answered ${answers.length} of ${questions.length} questions: ${shown.slice(-500)}`);
  }

  return questions.map((question, i) => question.parseAnswer(answers[i]));
};

const isInsideCharacter = (bytes, place) =>
{
  return (bytes[place] & 0xc0) === 0x80;
};

// The lines the shell prints below an error at offset, or nothing where it has no place to show, as shell_error_context
// in shell.c does: the statement around the place, from 50 bytes before it on and of 78 bytes at most, and a mark.
export const formatErrorPlace = (statement, offset) =>
{
  if (offset === null || offset >= statement.length)
  {
    return '';
  }

  const bytes = Buffer.from(statement, 'latin1');
  let start = 0;

  while (offset - start > 50)
  {
    start += 1;

    while (isInsideCharacter(bytes, start))
    {
      start += 1;
    }
  }

  let end = Math.min(bytes.length, start + 78);

  while (end > start && isInsideCharacter(bytes, end))
  {
    end -= 1;
  }

  const shown = decodeStatement(statement.slice(start, end).replaceAll(/[\t\n\v\f\r]/gu, ' '));
  const column = offset - start;
  const mark = column < 25 ? `${' '.repeat(column)}^--- error here` : `${' '.repeat(column - 14)}error here ---^`;

  return normalizeShownText(`\n  ${shown}\n  ${mark}`);
};
