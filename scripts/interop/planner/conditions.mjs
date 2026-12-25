import { repeatByWeight } from '../random.mjs';
import { collations } from '../values.mjs';
import { writeExpression, writeLiteral, writeRow } from './expressions.mjs';

// The conditions of WHERE, made from a seed over a scope as statements.mjs builds it. A condition is one or more terms
// that hold together. Half of the terms ask for a value that a tree of the table is ordered by: a new form of such a
// term is its entry in searches and a function, which gets the random numbers, the scope, and writeValue, which gives
// the other side.

const comparisons = ['=', '=', '==', 'IS', 'IS NOT DISTINCT FROM', '<', '<=', '>', '>=', '<>', 'IS NOT'];
const rowComparisons = ['=', 'IS', '<', '<=', '>', '>=', '<>'];

// A value that a tree is ordered by, or one of the columns, at times with marks that a search looks through.
export const writeSearched = (random, { searched, columns }) =>
{
  const isAnyColumn = random.pickBelow(5) === 0 || searched.length === 0;
  const value = random.pickFrom(isAnyColumn ? columns : searched);

  return random.pickFrom([
    ...Array.from({ length: 12 }, () => value),
    `${value} COLLATE ${random.pickFrom(collations)}`,
    `likely(${value})`,
    `+${value}`,
  ]);
};

// Small values are the ones that stand in several rows.
const writeSought = (random, scope) =>
{
  return random.pickFrom([
    () => `${random.pickBelow(5)}`,
    () => `${random.pickBelow(5)}`,
    () => random.pickFrom(["'a'", "'A'", "'b'", "'1'", "'1x'", "'integer'", "'text'", 'NULL', '1.5']),
    () => writeLiteral(random, scope),
    () => random.pickFrom(scope.columns),
  ])();
};

const writeComparison = (random, scope, writeValue) =>
{
  const sides = [writeSearched(random, scope), writeValue()];
  const [left, right] = random.pickBelow(4) === 0 ? sides.toReversed() : sides;

  return `${left} ${random.pickFrom(comparisons)} ${right}`;
};

const writeRange = (random, scope, writeValue) =>
{
  return `${writeSearched(random, scope)} BETWEEN ${writeValue()} AND ${writeValue()}`;
};

const writeList = (random, scope, writeValue) =>
{
  const values = Array.from({ length: random.pickBelow(5) }, () => writeValue());

  return `${writeSearched(random, scope)} ${random.pickFrom(['IN', 'IN', 'IN', 'NOT IN'])} (${values.join(', ')})`;
};

const writeNullTest = (random, scope) =>
{
  return `${writeSearched(random, scope)} ${random.pickFrom(['IS NULL', 'IS NOT NULL'])}`;
};

const writeRowSearch = (random, scope, writeValue) =>
{
  const count = 2 + random.pickBelow(2);
  const searched = writeRow(count, () => writeSearched(random, scope));

  return `${searched} ${random.pickFrom(rowComparisons)} ${writeRow(count, () => writeValue())}`;
};

// What a partial index asks for, so that it can serve.
const writeFilter = (random, scope, writeValue) =>
{
  return scope.filters.length === 0 ? writeComparison(random, scope, writeValue) : random.pickFrom(scope.filters);
};

// A value that is a condition by itself, such as one that an index holds.
const writeTruthTest = (random, scope) =>
{
  return `${random.pickFrom(['', 'NOT '])}${writeSearched(random, scope)}`;
};

// They begin with a wildcard, so that no range of an index serves them, but their length counts.
const likePatterns = ["'%'", "'%1%'", "'_a%'", "'%integer'", "'%abcdefgh'"];
const globPatterns = ["'*'", "'*1*'", "'[a-c]*'", "'[^a][b][c][d][e]'", "'[]]*'", "'*abcdefgh'"];

const writePatternTest = (random, scope) =>
{
  const value = writeSearched(random, scope);
  const [name, patterns] = random.pickFrom([['like', likePatterns], ['glob', globPatterns]]);
  const pattern = random.pickFrom(patterns);

  return random.pickFrom([`${value} ${name.toUpperCase()} ${pattern}`, `${name}(${pattern}, ${value})`]);
};

const searches = [
  [6, writeComparison],
  [2, writeRange],
  [2, writeList],
  [1, writeNullTest],
  [1, writeRowSearch],
  [2, writeFilter],
  [1, writeTruthTest],
  [1, writePatternTest],
];

const weightedSearches = repeatByWeight(searches);

// A term that asks for a value of the scope, whose other side comes from writeValue.
export const writeSearchTerm = (random, scope, writeValue) =>
{
  return random.pickFrom(weightedSearches)(random, scope, writeValue);
};

// Left out until the planner takes several loops for OR, and a range for LIKE and GLOB: behind a plus, SQLite does not
// look into a term.
const servesLaterLoops = (term) => / OR |LIKE|GLOB|like\(|glob\(/u.test(term);

const writeTerm = (random, scope) =>
{
  if (scope.columns.length > 0 && random.pickBelow(2) === 0)
  {
    return `(${writeSearchTerm(random, scope, () => writeSought(random, scope))})`;
  }

  const term = writeExpression(random, scope);

  return servesLaterLoops(term) ? `+(${term})` : `(${term})`;
};

export const writeCondition = (random, { scope }) =>
{
  return Array.from({ length: 1 + random.pickBelow(3) }, () => writeTerm(random, scope)).join(' AND ');
};
