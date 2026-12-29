import { cutTokens, isQuoted } from './tokens.mjs';

// How sqlite3 is asked about a statement, as shell.c of SQLite reads it: in a heredoc of its own, since the shell takes
// what is left at the end of that as it is, also an incomplete one.

const HEREDOC_END = '%%end-of-heredoc%%';
const SCHEMA_START = '%%schema%%';

// Everywhere here a statement is a string with one character for each of its bytes, as latin1 reads them, since a
// change of one byte can leave what is no UTF-8. This gives the text it stands for.
export const decodeStatement = (statement) =>
{
  return Buffer.from(statement, 'latin1').toString();
};

export const encodeStatement = (text) =>
{
  return Buffer.from(text).toString('latin1');
};

export const encodeStatements = (texts) => texts.map(encodeStatement);

export const decodeHex = (hex) =>
{
  return Buffer.from(hex, 'hex').toString();
};

export const hexToStatement = (hex) =>
{
  return Buffer.from(hex, 'hex').toString('latin1');
};

export const statementToHex = (statement) =>
{
  return Buffer.from(statement, 'latin1').toString('hex');
};

export const formatHeredoc = (lines) =>
{
  return [`.read <<${HEREDOC_END}`, ...lines, HEREDOC_END].join('\n');
};

// The shell drops a carriage return at the end of a line, which the last one of a heredoc has too.
export const normalizeLineEnds = (statement) =>
{
  return statement.replaceAll(/\r+(?=\n|$)/gu, '');
};

const joinTokenLines = (token) =>
{
  if (isQuoted(token))
  {
    return token;
  }

  // On one line it would go on through all that stands behind it.
  return token.startsWith('--') ? ' ' : token.replaceAll('\n', ' ');
};

// The same statements with no line end behind the first semicolon but within quotes. Where a line ends behind a
// semicolon, the shell may run what stands before as a statement of its own, and go on behind one that fails.
export const joinLinesBehindSemicolon = (statement) =>
{
  const tokens = cutTokens(statement);
  const start = tokens.indexOf(';');

  return start === -1 ? statement : [...tokens.slice(0, start), ...tokens.slice(start).map(joinTokenLines)].join('');
};

// What reading an answer by lines makes of a text: every line end is a line feed. How many replacement characters stand
// for damaged bytes depends on where a pipe cut them.
export const normalizeShownText = (text) =>
{
  return text.replaceAll(/\r\n|[\r\u2028\u2029]/gu, '\n').replaceAll(/\ufffd+/gu, '\ufffd');
};

const placePattern = /\n {2}[^\n]*\n +(?:\^--- error here|error here ---\^)$/u;
// The result code, which save_err_msg in shell.c puts behind the message where it is above 1.
const codePattern = / \((?:[2-9]|[1-9]\d+)\)$/u;

const parseShownError = (shown) =>
{
  const error = normalizeShownText(shown);
  const place = placePattern.exec(error)?.[0] ?? '';
  const message = error.slice(0, error.length - place.length).replace(codePattern, '');

  return { isTaken: false, message: message, place: place };
};

// The shell writes an error in one piece, but behind or before the rows of the same statement. The first row of EXPLAIN
// is there once the statement was taken.
const parseStatementAnswer = (answer) =>
{
  const shown = /^Parse error near line \d+ of <heredoc>: (?<error>[^]*)\n$/mu.exec(answer)?.groups.error;

  return shown === undefined || /^0\|Init\|/mu.test(answer) ? { isTaken: true } : parseShownError(shown);
};

// A question is { command, parseAnswer }: what sqlite3 reads, and what makes a value of what it prints. This one has
// the value { isTaken: true } or { isTaken: false, message, place }, where place is what formatErrorPlace gives.
export const buildStatementQuestion = (statement) =>
{
  return { command: formatHeredoc([statement]), parseAnswer: parseStatementAnswer };
};

// The same for a statement that is carried out, which can fail while it runs too. The value of one that is taken has its
// rows, for which each has to stand on one line.
export const buildRunQuestion = (statement) =>
{
  return {
    command: formatHeredoc([statement]),
    parseAnswer: (answer) =>
    {
      const pattern = /^(?:Parse e|Runtime e|E)rror near line \d+ of <heredoc>: (?<error>[^]*)\n$/mu;
      const shown = pattern.exec(answer)?.groups.error;

      return shown === undefined
        ? { isTaken: true, rows: answer.split('\n').filter((row) => row !== '') }
        : parseShownError(shown);
    },
  };
};

const heardAccessPattern = /^authorizer: (?<access>.*?) -> (?:OK|IGNORE|DENY)\n/gmsu;

// The same question, whose value has accesses too: what the authorizer of the shell hears of until it is answered. It
// allows every access but ignored, the one that it ignores, and denied, the one that it denies.
export const addAccesses = ({ command, parseAnswer }, { ignored = '', denied = '' } = {}) =>
{
  return {
    // Without these two the shell keeps what the .auth before named.
    command: `.auth on --ignore "${ignored}" --deny "${denied}"\n${command}\n.auth off`,
    // An error stands before or behind these lines.
    parseAnswer: (answer) => ({
      ...parseAnswer(answer.replaceAll(heardAccessPattern, '')),
      accesses: Array.from(answer.matchAll(heardAccessPattern), (match) => normalizeShownText(match.groups.access)),
    }),
  };
};

// The accesses of an answer of the test program, in the form that the shell shows them in.
export const parseAccesses = (words) =>
{
  return words.split(',').filter((access) => access !== '').map((access) => normalizeShownText(decodeHex(access)));
};

// Runs a CREATE statement and takes it back. The value has schemaTexts too, the column sql of the schema tables in hex.
export const buildCreateQuestion = (statement) =>
{
  return {
    command: [
      'BEGIN;',
      formatHeredoc([statement]),
      `.print ${SCHEMA_START}`,
      'SELECT lower(hex(sql)) FROM sqlite_schema UNION ALL SELECT lower(hex(sql)) FROM sqlite_temp_schema;',
      'ROLLBACK;',
      // Reads the schema again, since an error found while that is read has no place.
      'SELECT 1 FROM sqlite_schema WHERE 0;',
    ].join('\n'),
    parseAnswer: (answer) =>
    {
      const [statementAnswer, schemaAnswer] = answer.split(`${SCHEMA_START}\n`);

      return { ...parseStatementAnswer(statementAnswer), schemaTexts: schemaAnswer.match(/^[0-9a-f]+$/gmu) ?? [] };
    },
  };
};

// Whether the shell, which reads on until a statement is complete, takes the .endif behind it for a part of it. Nothing
// runs inside an .if that is false. No question where a line of the statement could be a command of the shell.
export const buildCompletenessQuestion = (statement) =>
{
  if (/^[.#]/mu.test(statement))
  {
    return null;
  }

  return {
    command: formatHeredoc(['.if 0', statement, '.endif']),
    parseAnswer: (answer) => !answer.includes('unterminated .if'),
  };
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
