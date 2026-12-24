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

const searches = [
  [6, writeComparison],
  [2, writeRange],
  [2, writeList],
  [1, writeNullTest],
  [1, writeRowSearch],
  [2, writeFilter],
];

const weightedSearches = repeatByWeight(searches);

// Left out until the planner takes several loops for OR, and a range for LIKE and GLOB: behind a plus, SQLite does not
// look into a term.
const servesLaterLoops = (term) => / OR |LIKE|GLOB|like\(|glob\(/u.test(term);

const writeTerm = (random, scope) =>
{
  const isSearch = scope.columns.length > 0 && random.pickBelow(2) === 0;
  const term = isSearch ? random.pickFrom(weightedSearches)(random, scope) : writeExpression(random, scope);

  return servesLaterLoops(term) ? `+(${term})` : `(${term})`;
};

// IN with one value is an equality.
const equalityPattern = /(?<![<>!=])==?(?!=)| IN \(/u;

// Every name of the rowid is one column.
const findNames = (condition, { columns, keys }) =>
{
  const names = condition.match(/"[^"]*"|\w+/gu) ?? [];
  const known = names.filter((name) => columns.includes(name) || keys.includes(name));

  return known.map((name) => (keys.includes(name) ? keys[0] : name));
};

// Left out until the planner puts the constants of equalities into the other terms, by which SQLite can use another
// index, and a call can fail that no row reaches, as in rowid = 1 AND json_extract(+oid, 'bad'). propagateConstants in
// select.c.
const canMoveConstants = (condition, scope) =>
{
  const names = findNames(condition, scope);

  return / AND /u.test(condition) && equalityPattern.test(condition) && new Set(names).size < names.length;
};

export const writeCondition = (random, { scope }) =>
{
  const { statement } = scope;
  const { hasFault } = statement;
  const terms = Array.from({ length: 1 + random.pickBelow(3) }, () => writeTerm(random, scope));
  const condition = terms.join(' AND ');

  if (canMoveConstants(condition, scope))
  {
    statement.hasFault = hasFault;

    return writeCondition(random, { scope: scope });
  }

  return condition;
};
