import { repeatByWeight } from '../random.mjs';
import { buildEdgeValues, collations, decodeReal, decodeText, pickOperand, toSqlLiteral } from '../values.mjs';

// Expressions made from a seed over a scope: { columns, searched, encoding, statement, hasSamples, writeInnerQuery },
// the names of the columns, what the trees of the table are ordered by, the encoding of the database, { hasFault } of
// the statement so far, whether the statistics hold samples, and what gives a query of so many results for within an
// expression, or null where none may stand. Each kind of expression is a function in a list, which gets the random
// numbers, the scope, write, which gives an operand, and writeCalled, which gives the first argument of a function.

const comparisons = [
  ...['=', '==', '<', '<=', '>', '>=', '<>', '!='],
  ...['IS', 'IS NOT', 'IS DISTINCT FROM', 'IS NOT DISTINCT FROM'],
];
const operators = ['+', '-', '*', '/', '%', '||', '&', '|', '<<', '>>'];
const castTypes = ['INTEGER', 'TEXT', 'REAL', 'NUMERIC', 'BLOB', 'VARCHAR(3)'];
const patterns = ["'%'", "'a%'", "'_'", "'%1%'", "'A'", "'[a-c]*'", "'*'", "''", 'NULL', "'é'"];

// A real as SQL that both programs take, with the digits that JavaScript needs to tell it from its neighbours.
const writeReal = (word) =>
{
  const number = decodeReal(word);

  if (!Number.isFinite(number))
  {
    return number < 0 ? '-1e999' : '1e999';
  }

  const digits = Object.is(number, -0) ? '-0' : `${number}`;

  return /[.e]/u.test(digits) ? digits : `${digits}.0`;
};

// A word of values.mjs as SQL that both programs take.
export const writeWord = (word, encoding) =>
{
  if (word.startsWith('r:'))
  {
    return writeReal(word);
  }

  const text = word.startsWith('t:') ? decodeText(word, encoding) : null;

  // What can stand in quotes does. Everything else, such as damaged bytes, is cast from its bytes.
  return text !== null && /^[\w .+-]*$/u.test(text) ? `'${text}'` : toSqlLiteral(word);
};

const plainLiterals = [
  'NULL', '0', '-0', '1', '2', '3', '-1', 'TRUE', 'FALSE', '0x1F', '1.0', '.5e1', "'a'", "'A '", "''",
];

export const writeLiteral = (random, { encoding }) =>
{
  const pick = random.pickFrom([
    () => random.pickFrom(plainLiterals),
    () => writeWord(random.pickFrom(buildEdgeValues(encoding)), encoding),
    () => writeWord(pickOperand(random, encoding), encoding),
  ]);

  return pick();
};

// What stands behind a term of an ORDER BY.
export const writeDirection = (random) =>
{
  const direction = random.pickFrom(['', '', ' ASC', ' DESC', ' DESC']);

  return `${direction}${random.pickFrom(['', '', ' NULLS FIRST', ' NULLS LAST'])}`;
};

// Without a table a literal takes the place of a column.
const writeColumn = (random, scope) =>
{
  const { columns, searched } = scope;

  if (columns.length === 0)
  {
    return writeLiteral(random, scope);
  }

  return random.pickFrom([...columns, ...columns, ...searched]);
};

// The value that a call gets where a column could stand. To compare a value with the samples sqlite3 calls a function
// of constants while it plans. The package does not, as its README says, so there each call gets a column. What an
// index holds will not do, since SQLite makes a constant of `a OR 1`, and of `a IS NOT NULL` where a is never NULL.
export const pickCalled = ({ hasSamples, columns }, value) =>
{
  return !hasSamples || columns.length === 0 || columns.includes(value) ? value : columns[0];
};

const writeList = (random, write) =>
{
  return Array.from({ length: random.pickBelow(4) }, write).join(', ');
};

// The calls that take any value for each argument, by how many they take. The README of sqlite_functions names why
// concat and concat_ws differ over a blob in UTF-16, and pow in its last digit, so they are not here.
const functionNames = {
  1: [
    ...['abs', 'length', 'octet_length', 'lower', 'upper', 'typeof', 'hex', 'quote', 'trim', 'ltrim', 'rtrim', 'round'],
    ...['unicode', 'char', 'sign', 'likely', 'unlikely', 'json', 'json_quote', 'json_valid', 'unistr_quote'],
    ...['ceil', 'floor', 'unhex', 'json_array'],
  ],
  2: [
    ...['coalesce', 'ifnull', 'nullif', 'instr', 'round', 'substr', 'trim', 'min', 'max', 'glob', 'like', 'iif'],
    ...['json_extract', 'json_array', 'printf', 'mod'],
  ],
  3: ['coalesce', 'substr', 'replace', 'min', 'max', 'iif', 'json_object', 'like'],
};

const writeCall = (random, scope, write, writeCalled) =>
{
  const count = random.pickFrom([1, 1, 2, 2, 3]);
  const name = random.pickFrom(functionNames[count]);
  const values = Array.from({ length: count }, (_, i) => (i === 0 ? writeCalled() : write()));

  return `${name}(${values.join(', ')})`;
};

export const writeRow = (count, write) =>
{
  return `(${Array.from({ length: count }, write).join(', ')})`;
};

const writeRowComparison = (random, scope, write) =>
{
  const count = 2 + random.pickBelow(2);
  const row = () => writeRow(count, write);

  return random.pickFrom([
    () => `${row()} ${random.pickFrom(comparisons)} ${row()}`,
    () => `${row()} BETWEEN ${row()} AND ${row()}`,
    () => `CASE ${row()} WHEN ${row()} THEN 1 END`,
  ])();
};

const writeCase = (random, scope, write) =>
{
  const base = random.pickBelow(2) === 0 ? '' : ` ${write()}`;
  const branches = Array.from({ length: 1 + random.pickBelow(2) }, () => ` WHEN ${write()} THEN ${write()}`);
  const other = random.pickBelow(2) === 0 ? '' : ` ELSE ${write()}`;

  return `CASE${base}${branches.join('')}${other} END`;
};

const writePattern = (random, scope, write, writeCalled) =>
{
  const pattern = random.pickBelow(4) === 0 ? write() : random.pickFrom(patterns);
  const escape = random.pickFrom(['', '', " ESCAPE 'a'", ` ESCAPE ${write()}`]);

  return random.pickFrom([
    `${writeCalled()} ${random.pickFrom(['LIKE', 'NOT LIKE'])} ${pattern}${escape}`,
    `${writeCalled()} ${random.pickFrom(['GLOB', 'NOT GLOB'])} ${pattern}`,
  ]);
};

// What a statement fails for, wherever it stands. What SQLite only finds once it writes the instructions, such as a row
// value out of place, is left out: sqlite3 takes it where its planner needs no value there, and the README of
// sqlite_schema says so.
const writeFault = (random, scope, write) =>
{
  return random.pickFrom([
    'nosuch',
    'nosuch.a',
    `nosuch(${write()})`,
    `abs(${write()}, 1)`,
    `(${write()}, 1) = (1, 2, 3)`,
    'abs(-9223372036854775807 - 1)',
    `json_extract('[1', ${write()})`,
    `likelihood(${write()}, 2.0)`,
  ]);
};

// Whether a fault stands here. One statement gets one at most, since of two the package can find the other one first.
export const takeFault = (random, scope, share) =>
{
  const isTaken = !scope.statement.hasFault && random.pickBelow(share) === 0;
  scope.statement.hasFault ||= isTaken;

  return isTaken;
};

// The scope for what stands in several places of a query. It has no fault, since the package can name another place for
// that.
export const withoutFault = (scope) =>
{
  return { ...scope, statement: { ...scope.statement, hasFault: true } };
};

// The kinds of expressions with how often each is taken.
const kinds = [
  [4, (random, scope) => writeLiteral(random, scope)],
  [8, (random, scope) => writeColumn(random, scope)],
  [2, (random, scope, write) => `${random.pickFrom(['- ', '+', '~', 'NOT '])}${write()}`],
  [4, (random, scope, write) => `${write()} ${random.pickFrom(operators)} ${write()}`],
  [5, (random, scope, write) => `${write()} ${random.pickFrom(comparisons)} ${write()}`],
  [3, (random, scope, write) => `${write()} ${random.pickFrom(['AND', 'OR'])} ${write()}`],
  [1, (random, scope, write) => `${write()} ${random.pickFrom(['ISNULL', 'NOTNULL', 'NOT NULL', 'IS NULL'])}`],
  [1, (random, scope, write) => `${write()} IS ${random.pickFrom(['', 'NOT '])}${random.pickFrom(['TRUE', 'FALSE'])}`],
  [2, (random, scope, write) => `${write()} ${random.pickFrom(['', 'NOT '])}BETWEEN ${write()} AND ${write()}`],
  [2, (random, scope, write) => `${write()} ${random.pickFrom(['', 'NOT '])}IN (${writeList(random, write)})`],
  [2, writeCase],
  [2, (random, scope, write) => `CAST(${write()} AS ${random.pickFrom(castTypes)})`],
  [2, (random, scope, write) => `${write()} COLLATE ${random.pickFrom(collations)}`],
  [1, (random, scope, write, writeCalled) => `${writeCalled()} ${random.pickFrom(['->', '->>'])} ${write()}`],
  [2, writePattern],
  [5, writeCall],
  [1, writeRowComparison],
];

// A query of so many results in parentheses. The scope takes queries.
export const writeSubquery = (random, scope, resultCount = 1) =>
  `(${scope.writeInnerQuery(random, scope, resultCount)})`;

// The set of an IN or a NOT IN. That of a NOT IN can be rows of VALUES, since no loop searches by it: the package
// gathers those again for a condition behind such a loop, as its README says.
export const writeSetQuery = (random, scope, operator, resultCount = 1) =>
  `(${scope.writeInnerQuery(random, scope, resultCount, { canBeRows: operator === 'NOT IN' })})`;

const writeRowOverQuery = (random, scope, write) =>
{
  const count = 2 + random.pickBelow(2);
  const row = writeRow(count, write);
  const operator = random.pickFrom(['IN', 'IN', 'NOT IN', ...comparisons]);

  return `${row} ${operator} ${writeSubquery(random, scope, count)}`;
};

const writeMembership = (random, scope, write) =>
{
  const operator = random.pickFrom(['IN', 'NOT IN']);

  return `${write()} ${operator} ${writeSetQuery(random, scope, operator)}`;
};

// Those that hold a query, beside the others.
const kindsWithQueries = [
  ...kinds,
  [4, (random, scope) => writeSubquery(random, scope)],
  [2, (random, scope) => `${random.pickFrom(['', 'NOT '])}EXISTS ${writeSubquery(random, scope)}`],
  [3, writeMembership],
  [1, writeRowOverQuery],
];

const weightedKinds = repeatByWeight(kinds);
const weightedKindsWithQueries = repeatByWeight(kindsWithQueries);
const leafKinds = [writeLiteral, writeColumn, writeColumn];

// One expression in FAULT_SHARE has a fault, wherever in a statement it stands.
const FAULT_SHARE = 60;

// An expression of depth operations inside of each other at most. An operand that is more than a name or a number
// stands in parentheses, but for a few, so that the order in which the operators bind counts too. In a text of the
// schema, isInSchema of the statement, each of them does, since some expressions without are none for the grammar.
export const writeExpression = (random, scope, depth = 3) =>
{
  const writeOperand = () =>
  {
    const operand = writeExpression(random, scope, depth - 1 - random.pickBelow(2));

    const isBare = /^[\w.]+$/u.test(operand) || (random.pickBelow(8) === 0 && !scope.statement.isInSchema);

    return isBare ? operand : `(${operand})`;
  };

  const writeCalled = scope.hasSamples ? () => `(${pickCalled(scope, writeColumn(random, scope))})` : writeOperand;

  if (depth <= 0)
  {
    return random.pickFrom(leafKinds)(random, scope);
  }

  const possibleKinds = scope.writeInnerQuery === null ? weightedKinds : weightedKindsWithQueries;
  const kind = takeFault(random, scope, FAULT_SHARE) ? writeFault : random.pickFrom(possibleKinds);

  return kind(random, scope, writeOperand, writeCalled);
};
