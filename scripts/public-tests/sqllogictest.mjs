import { createHash } from 'node:crypto';

import { formatFixedReal } from './numbers.mjs';
import { decodeReal, toHex } from '../interop/values.mjs';

// The test files of sqllogictest, as sqllogictest.c and slt_sqlite.c of it read them for the engine SQLite.

const ENGINE = 'sqlite';
const DEFAULT_HASH_THRESHOLD = 8;
const RESULT_START = '----';

const sortModes = ['nosort', 'rowsort', 'valuesort'];

const failAt = (line, fault) =>
{
  throw new Error(`line ${line}: ${fault}`);
};

// Each blank line ends a record, and a line of a comment is as if it were not there.
const splitRecords = (text) =>
{
  const records = [];
  let lines = [];

  for (const [i, given] of text.split('\n').entries())
  {
    const line = given.replace(/\r$/u, '');

    if (/^\s*$/u.test(line))
    {
      records.push(lines);
      lines = [];
    }
    else if (!line.startsWith('#'))
    {
      lines.push({ number: i + 1, text: line });
    }
  }

  return [...records, lines].filter((record) => record.length > 0);
};

const joinLines = (lines) => lines.map((line) => line.text).join('\n');

const parseStatement = (line, [expected, ...others], body) =>
{
  if (!['ok', 'error'].includes(expected) || others.length > 0)
  {
    failAt(line, 'a statement is ok or error');
  }

  const expectation = { type: 'statement', isTaken: expected === 'ok' };

  return { type: 'record', line: line, sql: joinLines(body), expectation: expectation };
};

const parseQuery = (line, [types = '', sortMode = 'nosort', label = null, ...others], body, hashThreshold) =>
{
  if (!/^[TIR]+$/u.test(types))
  {
    failAt(line, `no types of columns: ${types}`);
  }

  if (!sortModes.includes(sortMode) || others.length > 0)
  {
    failAt(line, `no way to sort: ${[sortMode, ...others].join(' ')}`);
  }

  const start = body.findIndex(({ text }) => text === RESULT_START);
  const [sql, values] = start === -1 ? [body, []] : [body.slice(0, start), body.slice(start + 1)];
  const expectation = {
    type: 'query',
    types: types,
    sortMode: sortMode,
    label: label,
    hashThreshold: hashThreshold,
    values: values.map(({ text }) => text),
  };

  return { type: 'record', line: line, sql: joinLines(sql), expectation: expectation };
};

// Whether the conditions at the head of a record leave it to SQLite, and the lines behind them.
const readConditions = (lines) =>
{
  const count = lines.findIndex(({ text }) => !/^(?:skipif|onlyif)\s/u.test(text));
  const end = count === -1 ? lines.length : count;
  const isMeant = lines.slice(0, end).every(({ text }) =>
  {
    const [condition, engine = ''] = text.trim().split(/\s+/u);

    return (condition === 'onlyif') === (engine.toLowerCase() === ENGINE);
  });

  return { isMeant: isMeant, rest: lines.slice(end) };
};

// The records of a file that are meant for SQLite, in their order.
export const readSqllogictest = (text) =>
{
  const records = [];
  let hashThreshold = DEFAULT_HASH_THRESHOLD;

  for (const lines of splitRecords(text))
  {
    const { isMeant, rest } = readConditions(lines);

    if (rest.length === 0)
    {
      failAt(lines[0].number, 'a condition without a record');
    }

    const [{ number, text: head }, ...body] = rest;
    const [type, ...words] = head.trim().split(/\s+/u);

    if (!['statement', 'query', 'hash-threshold', 'halt'].includes(type))
    {
      failAt(number, `no such record: ${head}`);
    }

    if (isMeant && type === 'halt')
    {
      return records;
    }

    if (isMeant && type === 'hash-threshold')
    {
      hashThreshold = /^\d+$/u.test(words.join(' ')) ? Number(words[0]) : failAt(number, `no threshold: ${head}`);
    }
    else if (isMeant)
    {
      records.push(
        type === 'statement'
          ? parseStatement(number, words, body)
          : parseQuery(number, words, body, hashThreshold),
      );
    }
  }

  return records;
};

const LARGEST_INTEGER = 2n ** 63n - 1n;

const clampInteger = (number) =>
{
  if (number > LARGEST_INTEGER)
  {
    return LARGEST_INTEGER;
  }

  return number < -LARGEST_INTEGER - 1n ? -LARGEST_INTEGER - 1n : number;
};

const wordToBytes = (word) => Buffer.from(toHex(word), 'hex').toString('latin1').replace(/\0[^]*$/u, '');

const wordToInteger = (word) =>
{
  if (word.startsWith('i:'))
  {
    return BigInt(toHex(word));
  }

  if (word.startsWith('r:'))
  {
    const real = decodeReal(word);

    return clampInteger(BigInt(Math.trunc(Math.min(Math.max(real, -(2 ** 64)), 2 ** 64))));
  }

  return clampInteger(BigInt(/^\s*(?<digits>[+-]?\d+)/u.exec(wordToBytes(word))?.groups.digits.replace('+', '') ?? 0));
};

const wordToReal = (word) =>
{
  if (word.startsWith('i:'))
  {
    return Number(toHex(word));
  }

  if (word.startsWith('r:'))
  {
    return decodeReal(word);
  }

  return Number(/^\s*(?<number>[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iu.exec(wordToBytes(word))?.groups.number ?? 0);
};

const wordToShownText = (word) =>
{
  if (word.startsWith('i:'))
  {
    return toHex(word);
  }

  if (word.startsWith('r:'))
  {
    throw new Error('a real in a column of texts, whose spelling this runner does not know');
  }

  const bytes = wordToBytes(word);

  return bytes === '' ? '(empty)' : bytes.replaceAll(/[^ -~]/gu, '@');
};

const valueFormats = {
  I: (word) => `${BigInt.asIntN(32, wordToInteger(word))}`,
  R: (word) => formatFixedReal(wordToReal(word), 3),
  T: wordToShownText,
};

const compareTexts = (left, right) =>
{
  if (left === right)
  {
    return 0;
  }

  return left < right ? -1 : 1;
};

const compareRows = (left, right) =>
{
  return left.map((value, i) => compareTexts(value, right[i])).find((order) => order !== 0) ?? 0;
};

const sortValues = (rows, sortMode) =>
{
  const sorted = sortMode === 'rowsort' ? rows.toSorted(compareRows) : rows;

  return sortMode === 'valuesort' ? sorted.flat().toSorted(compareTexts) : sorted.flat();
};

// The values that a file compares, of rows of words as tests/src/interop/words.rt has them.
export const rowsToValues = (rows, { types, sortMode }) =>
{
  const shownRows = rows.map((row) =>
    row.map((word, i) => (word === 'null' ? 'NULL' : valueFormats[types[i]](word))));

  return sortValues(shownRows, sortMode);
};

export const hashValues = (values) =>
{
  const hash = createHash('md5').update(values.map((value) => `${value}\n`).join('')).digest('hex');

  return `${values.length} values hashing to ${hash}`;
};

// Gives the fault of an answer to a record, or null. Records with one label have to have one result, so labels, which
// begins empty for a file, keeps the hash of each.
export const judgeSqllogictest = ({ expectation }, { rows, failure }, labels) =>
{
  if (expectation.type === 'statement')
  {
    const isTaken = failure === null;

    if (isTaken === expectation.isTaken)
    {
      return null;
    }

    return isTaken ? 'takes what is an error' : `fails: ${failure.message}`;
  }

  // sqliteQuery in slt_sqlite.c takes a fault of the run for the end of the rows.
  if (failure !== null && failure.stage !== 'running')
  {
    return `fails: ${failure.message}`;
  }

  const { types, label, hashThreshold, values: expected } = expectation;

  if (rows.some((row) => row.length !== types.length))
  {
    return 'gives another number of columns';
  }

  const values = rowsToValues(rows, expectation);
  const isHashed = hashThreshold > 0 && values.length > hashThreshold;

  if (label !== null)
  {
    const hash = hashValues(values);

    if (labels.has(label) && labels.get(label) !== hash)
    {
      return `gives another result than the records before with the label ${label}`;
    }

    labels.set(label, hash);
  }

  const shown = isHashed ? [hashValues(values)] : values;

  return shown.length === expected.length && shown.every((value, i) => value === expected[i])
    ? null
    : 'gives other rows';
};
