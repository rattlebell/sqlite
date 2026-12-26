import { decodeStatement, statementToHex } from '../syntax/questions.mjs';
import { encodeBlob, encodeReal, toHex } from '../values.mjs';

// What the shell of SQLite prints in the mode quote, as words of scripts/interop/values.mjs with texts in UTF-8. The
// mode keeps the type of each value, writes a control character as \u000a in the argument of unistr, prints a real with
// 17 digits, which is every bit of it, and leaves damaged bytes as they are. It loses two things, which
// normalizeRow takes from the rows of the package too: a text ends at its first NUL, and -0.0 is 0.0.

const valuePatterns = [
  /(?<null>NULL)/u,
  /x'(?<blob>[0-9a-f]*)'/u,
  /unistr\('(?<escaped>(?:[^']|'')*)'\)/u,
  /'(?<text>(?:[^']|'')*)'/u,
  /(?<number>-?[0-9.]+(?:e[+-]?\d+)?)/u,
];
const valuePattern = new RegExp(valuePatterns.map((pattern) => pattern.source).join('|'), 'iuy');
const escapePattern = /\\(?:\\|u([0-9a-f]{4}))/giu;

const NEGATIVE_ZERO = encodeReal(-0);

const decodeQuoted = (quoted) =>
{
  return quoted.replaceAll("''", "'");
};

const toWord = ({ null: isNull, blob, escaped, text, number }) =>
{
  if (isNull !== undefined)
  {
    return 'null';
  }

  if (blob !== undefined)
  {
    return encodeBlob(Buffer.from(blob, 'hex'));
  }

  if (number !== undefined)
  {
    return /^-?\d+$/u.test(number) ? `i:${number}` : encodeReal(Number(number));
  }

  // The shell escapes no character above U+001F, so each one is a byte.
  const bytes = escaped === undefined
    ? decodeQuoted(text)
    : decodeQuoted(escaped).replaceAll(escapePattern, (escape, code) =>
      code === undefined ? '\\' : String.fromCodePoint(Number.parseInt(code, 16)),
    );

  return `t:${statementToHex(bytes)}`;
};

// The rows of an output with one character for each of its bytes, each as words parted by commas. A row without a
// column, which shows as an empty line, is left out: PRAGMA incremental_vacuum has one for each page in sqlite3, and
// none in the package.
export const parseQuotedRows = (output) =>
{
  const rows = [];
  let words = [];
  let place = 0;

  while (place < output.length)
  {
    if (words.length === 0 && output[place] === '\n')
    {
      place += 1;
      continue;
    }

    valuePattern.lastIndex = place;
    const match = valuePattern.exec(output);
    const end = output[valuePattern.lastIndex];

    if (match === null || (end !== ',' && end !== '\n'))
    {
      throw new Error(`no value of the mode quote: ${decodeStatement(output.slice(place, place + 80))}`);
    }

    words.push(toWord(match.groups));
    place = valuePattern.lastIndex + 1;

    if (end === '\n')
    {
      rows.push(words.join(','));
      words = [];
    }
  }

  return rows;
};

const normalizeWord = (word) =>
{
  if (word === NEGATIVE_ZERO)
  {
    return encodeReal(0);
  }

  return word.startsWith('t:') ? `t:${/^(?:(?!00)..)*/u.exec(toHex(word))[0]}` : word;
};

// A row of words without what the mode quote does not show.
export const normalizeRow = (row) =>
{
  return row.split(',').map(normalizeWord).join(',');
};
