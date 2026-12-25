import { repeatByWeight } from '../random.mjs';
import { collations } from '../values.mjs';
import { writeExpression, writeLiteral, writeRow } from './expressions.mjs';

// The conditions of WHERE, made from a seed over a scope as statements.mjs builds it. A condition is one or more terms
// that hold together. Half of the terms ask for a value that a tree of the table is ordered by: a new form of such a
// term is a function and its entry in searches.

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

const writeComparison = (random, scope) =>
{
  const sides = [writeSearched(random, scope), writeSought(random, scope)];
  const [left, right] = random.pickBelow(4) === 0 ? sides.toReversed() : sides;

  return `${left} ${random.pickFrom(comparisons)} ${right}`;
};

const writeRange = (random, scope) =>
{
  return `${writeSearched(random, scope)} BETWEEN ${writeSought(random, scope)} AND ${writeSought(random, scope)}`;
};

const writeList = (random, scope) =>
{
  const values = Array.from({ length: random.pickBelow(5) }, () => writeSought(random, scope));

  return `${writeSearched(random, scope)} ${random.pickFrom(['IN', 'IN', 'IN', 'NOT IN'])} (${values.join(', ')})`;
};

const writeNullTest = (random, scope) =>
{
  return `${writeSearched(random, scope)} ${random.pickFrom(['IS NULL', 'IS NOT NULL'])}`;
};

const writeRowSearch = (random, scope) =>
{
  const count = 2 + random.pickBelow(2);
  const searched = writeRow(count, () => writeSearched(random, scope));

  return `${searched} ${random.pickFrom(rowComparisons)} ${writeRow(count, () => writeSought(random, scope))}`;
};

// What a partial index asks for, so that it can serve.
const writeFilter = (random, scope) =>
{
  return scope.filters.length === 0 ? writeComparison(random, scope) : random.pickFrom(scope.filters);
};

// A pattern with a fixed beginning, as a rule, of which some fit the values of the tables.
const writePatternSearch = (random, scope) =>
{
  const beginning = random.pickFrom(['a', 'A', 'b', 'aB', 'é', 'int', 'te', '1', '1x', '-', 'i', '@', '']);
  const [operator, wildcards] = random.pickFrom([['LIKE', '%_'], ['LIKE', '%_'], ['GLOB', '*?'], ['NOT LIKE', '%_']]);
  const [anyText, anyCharacter] = wildcards;
  const end = random.pickFrom([anyText, anyText, anyText, `${anyCharacter}${anyText}`, `${anyText}a`, 'b']);

  return `${writeSearched(random, scope)} ${operator} '${beginning}${end}'`;
};

const searches = [
  [6, writeComparison],
  [2, writeRange],
  [2, writeList],
  [1, writeNullTest],
  [1, writeRowSearch],
  [2, writeFilter],
  [2, writePatternSearch],
];

const weightedSearches = repeatByWeight(searches);

const writeSearch = (random, scope) => random.pickFrom(weightedSearches)(random, scope);

// A side of an OR: a search as a rule, at times beside another term, which can hold an OR again.
const writeSide = (random, scope) =>
{
  return random.pickFrom([
    () => writeSearch(random, scope),
    () => writeSearch(random, scope),
    () => writeSearch(random, scope),
    () => `(${writeSearch(random, scope)} AND ${writeTerm(random, scope)})`,
  ])();
};

// Several comparisons of one value come together often, since SQLite makes one term of them where it can.
const writeAlternatives = (random, scope) =>
{
  const count = 2 + random.pickBelow(2);
  const value = writeSearched(random, scope);
  const writeOfValue = () => `${value} ${random.pickFrom(comparisons)} ${writeSought(random, scope)}`;
  const write = random.pickBelow(3) === 0 ? writeOfValue : () => writeSide(random, scope);

  return Array.from({ length: count }, write).join(' OR ');
};

const writeTerm = (random, scope) =>
{
  if (scope.columns.length === 0 || random.pickBelow(2) === 0)
  {
    return `(${writeExpression(random, scope)})`;
  }

  const write = random.pickBelow(4) === 0 ? writeAlternatives : writeSearch;

  return `(${write(random, scope)})`;
};

export const writeCondition = (random, { scope }) =>
{
  return Array.from({ length: 1 + random.pickBelow(3) }, () => writeTerm(random, scope)).join(' AND ');
};
