import { repeatByWeight } from '../random.mjs';
import { collations } from '../values.mjs';
import { pickCalled, writeExpression, writeLiteral, writeRow, writeSetQuery, writeSubquery } from './expressions.mjs';

// The conditions of WHERE, made from a seed over a scope as statements.mjs builds it. A condition is one or more terms
// that hold together. Half of the terms ask for a value that a tree of the table is ordered by: a new form of such a
// term is its entry in searches and a function, which gets the random numbers, the scope, and writeValue, which gives
// the other side.

const comparisons = ['=', '=', '==', 'IS', 'IS NOT DISTINCT FROM', '<', '<=', '>', '>=', '<>', 'IS NOT'];
const rowComparisons = ['=', 'IS', '<', '<=', '>', '>=', '<>'];

// A value that a tree is ordered by, or one of the columns, at times with marks that a search looks through.
export const writeSearched = (random, scope) =>
{
  const { searched, columns } = scope;
  const isAnyColumn = random.pickBelow(5) === 0 || searched.length === 0;
  const value = random.pickFrom(isAnyColumn ? columns : searched);

  return random.pickFrom([
    ...Array.from({ length: 12 }, () => value),
    `${value} COLLATE ${random.pickFrom(collations)}`,
    `likely(${pickCalled(scope, value)})`,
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
    ...(scope.writeInnerQuery === null ? [] : [() => writeSubquery(random, scope), () => writeSubquery(random, scope)]),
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

const pickMembership = (random) => random.pickFrom(['IN', 'IN', 'IN', 'NOT IN']);

const writeList = (random, scope, writeValue) =>
{
  const values = Array.from({ length: random.pickBelow(5) }, () => writeValue());

  return `${writeSearched(random, scope)} ${pickMembership(random)} (${values.join(', ')})`;
};

// The values of one column, or of several at once.
const writeSetSearch = (random, scope) =>
{
  const count = random.pickFrom([1, 1, 1, 2, 3]);
  const searched = count === 1 ? writeSearched(random, scope) : writeRow(count, () => writeSearched(random, scope));

  const operator = pickMembership(random);

  return `${searched} ${operator} ${writeSetQuery(random, scope, operator, count)}`;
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

const exchangedOperators = { '=': '=', '<': '>', '<=': '>=', '>': '<', '>=': '<=' };

// The same with half of the comparisons of a column and a digit the other way round.
const exchangeSides = (random, sql) =>
{
  const column = String.raw`(?:\w+\.)?(?:"[cd] [de]"|[a-z]\w*)`;
  // The names of a collation and of a function and the x of a BLOB look like the name of a column, and that of a table
  // stands before one.
  const beginning = String.raw`(?<![\w."]|COLLATE )`;
  const end = String.raw`${column}(?![\w(.'])|\d\b(?!\.)`;
  const comparison = new RegExp(String.raw`${beginning}(${column}|\d) ([<>]=?|=) (${end})`, 'gu');

  return sql.replaceAll(comparison, (whole, left, operator, right) =>
    (random.pickBelow(2) === 0 ? whole : `${right} ${exchangedOperators[operator]} ${left}`));
};

// What a partial index asks for, so that it can serve.
const writeFilter = (random, scope, writeValue) =>
{
  return scope.filters.length === 0
    ? writeComparison(random, scope, writeValue)
    : exchangeSides(random, random.pickFrom(scope.filters));
};

// A value that is a condition by itself, such as one that an index holds.
const writeTruthTest = (random, scope) =>
{
  return `${random.pickFrom(['', 'NOT '])}${exchangeSides(random, writeSearched(random, scope))}`;
};

// Those of openPatterns begin with a wildcard, so that no range of an index serves them, but their length counts.
const patternOperators = [
  { name: 'like', anyText: '%', anyCharacter: '_', openPatterns: ['%', '%1%', '_a%', '%integer', '%abcdefgh'] },
  {
    name: 'glob',
    anyText: '*',
    anyCharacter: '?',
    openPatterns: ['*', '*1*', '[a-c]*', '[^a][b][c][d][e]', '[]]*', '*abcdefgh'],
  },
];

// Some of these beginnings fit the values of the tables.
const writePatternWithBeginning = (random, { anyText, anyCharacter }) =>
{
  const beginning = random.pickFrom(['a', 'A', 'b', 'aB', 'é', 'int', 'te', '1', '1x', '-', 'i', '@', '']);
  const end = random.pickFrom([anyText, anyText, anyText, `${anyCharacter}${anyText}`, `${anyText}a`, 'b']);

  return `${beginning}${end}`;
};

const writePatternTest = (random, scope) =>
{
  const value = writeSearched(random, scope);
  const operator = random.pickFrom(patternOperators);
  const isOpen = random.pickBelow(3) === 0;
  const pattern = isOpen ? random.pickFrom(operator.openPatterns) : writePatternWithBeginning(random, operator);
  const word = operator.name.toUpperCase();

  return random.pickFrom([
    `${value} ${word} '${pattern}'`,
    `${value} ${word} '${pattern}'`,
    `${value} NOT ${word} '${pattern}'`,
    `${operator.name}('${pattern}', ${value})`,
  ]);
};

const searches = [
  [6, writeComparison],
  [2, writeRange],
  [2, writeList],
  [1, writeNullTest],
  [1, writeRowSearch],
  [2, writeFilter],
  [1, writeTruthTest],
  [3, writePatternTest],
];

const weightedSearches = repeatByWeight(searches);
const weightedSearchesWithQueries = repeatByWeight([...searches, [5, writeSetSearch]]);

// A term that asks for a value of the scope, whose other side comes from writeValue.
export const writeSearchTerm = (random, scope, writeValue) =>
{
  const possibleSearches = scope.writeInnerQuery === null ? weightedSearches : weightedSearchesWithQueries;

  return random.pickFrom(possibleSearches)(random, scope, writeValue);
};

const writeSearch = (random, scope) => writeSearchTerm(random, scope, () => writeSought(random, scope));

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
