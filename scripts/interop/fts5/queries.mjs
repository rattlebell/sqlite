import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { pickWord } from './changes.mjs';

// Queries over the table ft(a, b, c), made from a seed: the right side of MATCH, and the statements around it.

const quote = (text) => `"${text.replaceAll('"', '""')}"`;

const writeColumns = (random) =>
{
  const names = random.pickFrom(['a', 'b', 'c', '{a c}', '{b}', '{c b a}', '"a"']);

  return `${maybe(random, 5, () => '- ')}${names} : `;
};

const writeToken = (random) =>
{
  const word = pickWord(random);

  return /^[a-z][a-z0-9]*$/iu.test(word) && !isPicked(random, 4) ? word : quote(word);
};

const writePhrase = (random) =>
{
  const text = random.pickFrom([
    () => writeToken(random),
    () => writeToken(random),
    () => `${writeToken(random)} + ${writeToken(random)}`,
    () => quote(`${pickWord(random)} ${pickWord(random)}`),
    () => quote(pickWord(random).slice(0, 2)),
  ])();

  return `${maybe(random, 9, () => '^ ')}${text}${maybe(random, 4, () => ' *')}`;
};

const writeNear = (random) =>
{
  const phrases = Array.from({ length: random.pickFrom([2, 2, 3]) }, () => writePhrase(random).replace('^ ', ''));

  return `NEAR(${phrases.join(' ')}${maybe(random, 2, () => `, ${random.pickFrom([0, 1, 2, 5, 100])}`)})`;
};

const writeExpression = (random, depth) =>
{
  const leaf = repeatByWeight([[5, writePhrase], [1, writeNear]]);

  if (depth === 0 || isPicked(random, 4))
  {
    return `${maybe(random, 5, () => writeColumns(random))}${random.pickFrom(leaf)(random)}`;
  }

  const operator = random.pickFrom([' AND ', ' OR ', ' OR ', ' NOT ', ' ']);
  const [left, right] = [writeExpression(random, depth - 1), writeExpression(random, depth - 1)];

  // Two operands beside each other take no parentheses in the grammar.
  if (operator === ' ')
  {
    return `${writePhrase(random)} ${writePhrase(random)}`;
  }

  return `${maybe(random, 8, () => writeColumns(random))}(${left}${operator}${right})`;
};

const marks = ['(', ')', '"', '+', '*', '^', ':', '-', '{', '}', ',', ' ', 'AND', 'NOT', 'NEAR', 'NEAR(', 'd :', '.', '\\'];

// Puts a mark into a query, or takes a piece out, which most of the time leaves none that can be read.
const damageQuery = (random, query) =>
{
  const start = random.pickBelow(query.length + 1);
  const end = Math.min(query.length, start + random.pickBelow(4));

  return `${query.slice(0, start)}${maybe(random, 2, () => random.pickFrom(marks))}${query.slice(end)}`;
};

// The text of a query, one of 6 with a fault.
export const buildQuery = (random) =>
{
  const query = writeExpression(random, random.pickFrom([0, 1, 1, 2, 3]));

  return isPicked(random, 6) ? damageQuery(random, query) : query;
};

const outputs = [
  'rowid',
  'rowid, bm25(ft)',
  'rowid, bm25(ft, 10.0, 0.5)',
  'rowid, rank',
  "rowid, highlight(ft, 0, '[', ']')",
  "rowid, highlight(ft, 2, '<b>', '</b>')",
  "rowid, snippet(ft, -1, '[', ']', '...', 8)",
  "rowid, snippet(ft, 1, '', '|', '~', 3), bm25(ft)",
  "highlight(ft, 7, '[', ']'), snippet(ft, 0, NULL, ']', '...', 64)",
  '*',
];

const orders = ['', '', ' ORDER BY rowid', ' ORDER BY rowid DESC', ' ORDER BY rank', ' ORDER BY rank DESC'];

// A SELECT with a query, or one that passes over the rows of the table.
export const buildSelect = (random) =>
{
  const query = `'${buildQuery(random).replaceAll("'", "''")}'`;
  const match = random.pickFrom([
    ...['', '', '', ''].map(() => `ft MATCH ${query}`),
    ...[`ft = ${query}`, `a MATCH ${query}`, `c MATCH ${query}`, `ft MATCH ${query} AND b MATCH 'one OR t*'`],
    `ft MATCH ${query} AND rank MATCH 'bm25(5, 1)'`,
  ]);
  const range = maybe(random, 5, () => ` AND rowid ${random.pickFrom(['>', '<', '>=', '<=', '='])} ${random.pickBelow(60)}`);

  return `SELECT ${random.pickFrom(outputs)} FROM ft WHERE ${match}${range}${random.pickFrom(orders)}`;
};
