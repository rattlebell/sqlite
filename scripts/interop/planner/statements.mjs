import { repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { collations } from '../values.mjs';
import { takeFault, writeExpression, writeLiteral, writeRow } from './expressions.mjs';
import { collate, writeStoredValue } from './tables.mjs';

// Statements made from a seed over a table of tables.mjs. A clause is a function that gets the random numbers and the
// query so far, { scope, results, where }, and gives its text, or an empty one. A new clause is a function and its entry
// in clauses, a new kind of statement one in statementKinds, or in changeKinds for one that changes the table.
//
// Nothing here orders by the key of the table, since the rows then need no sorter: the cases by hand hold that.

const MOST_RESULTS = 4;

const maybe = (random, text) =>
{
  return random.pickBelow(2) === 0 ? text() : '';
};

// { sql, expression, name, isSortable }: name is an alias, if it has one, and expression what stands before it. No result
// that is a key alone can be sorted by.
const buildResult = (random, scope, place) =>
{
  const plainKey = random.pickBelow(6) === 0 && scope.keys.length > 0 ? random.pickFrom(scope.keys) : null;
  const name = random.pickBelow(3) === 0 ? `r${place}` : null;
  const expression = plainKey ?? writeExpression(random, scope);

  return {
    sql: name === null ? expression : `${expression} AS ${name}`,
    expression: expression,
    name: name,
    isSortable: plainKey === null,
  };
};

const buildResults = (random, scope) =>
{
  if (scope.columns.length > 0 && random.pickBelow(6) === 0)
  {
    const every = random.pickFrom(['*', `${scope.table}.*`]);

    return [{ sql: every, expression: every, name: null, isSortable: false }];
  }

  return Array.from({ length: 1 + random.pickBelow(MOST_RESULTS) }, (_, i) => buildResult(random, scope, i + 1));
};

const writeFrom = (scope) =>
{
  return scope.table === null ? '' : ` FROM ${scope.source}`;
};

// The only condition that looks a key up: an equality of the rowid. A table WITHOUT ROWID has none.
const writeKeySearch = (random, { scope }) =>
{
  const value = random.pickFrom([`${random.pickBelow(40) - 20}`, writeLiteral(random, scope)]);

  return scope.keys.includes('rowid') ? `rowid = ${value}` : null;
};

const equalityPattern = /(?<![<>!=])==?(?!=)/u;
const failingCallPattern = /json|->|ESCAPE|like\(|abs\(/u;

const equalRowsPattern = /, .*(?:=|IS|IS NOT DISTINCT FROM) \(.*, /u;

// Left out until the planner searches the terms of a row value: SQLite asks for rows that are equal behind the other
// terms, by one term for each column. exprAnalyze in whereexpr.c.
// Left out until the planner puts the constants of equalities into the other terms, where a call can then fail that no
// row reaches, as in rowid = 1 AND json_extract(+oid, 'bad'). propagateConstants in select.c.
const canFailInOtherOrder = (condition) =>
{
  const canMove = / AND /u.test(condition) && equalityPattern.test(condition);

  return failingCallPattern.test(condition) && (canMove || equalRowsPattern.test(condition));
};

const writeCondition = (random, query) =>
{
  const { statement } = query.scope;
  const { hasFault } = statement;
  const term = () => `(${writeExpression(random, query.scope)})`;
  const first = random.pickBelow(5) === 0 ? writeKeySearch(random, query) ?? term() : term();
  const condition = random.pickBelow(3) === 0 ? `${first} AND ${term()}` : first;

  if (canFailInOtherOrder(condition))
  {
    statement.hasFault = hasFault;

    return writeCondition(random, query);
  }

  return condition;
};

const writeWhere = (random, query) =>
{
  return maybe(random, () => ` WHERE ${writeCondition(random, query)}`);
};

// ORDER BY reads a number or a column through all of these. sqlite3ExprSkipCollateAndLikely in expr.c.
const removeMarks = (expression) =>
{
  return expression.replaceAll(/ COLLATE \w+|(?:un)?likely\(|[()]/gu, '');
};

// Left out until the planner drops a fixed column from ORDER BY: a column alone that WHERE sets equal to a constant, by
// which SQLite does not order. wherePathSatisfiesOrderBy in where.c.
const canBeFixed = (expression, { scope, where }) =>
{
  // IN with one value is an equality.
  const canFix = equalityPattern.test(where) || / IS |NULL| IN /u.test(where);

  return canFix && scope.columns.includes(removeMarks(expression));
};

// A number alone would be the place of a result, which can be a key.
const writeOrderExpression = (random, query) =>
{
  const { scope } = query;
  const expression = writeExpression(random, scope, 1 + random.pickBelow(2));
  const bare = removeMarks(expression);

  const isPlace = /^[-+\s]*\w+$/u.test(bare) && !scope.columns.includes(bare);

  return isPlace || canBeFixed(expression, query) ? `${expression} || ''` : expression;
};

const writeOrderTerm = (random, query) =>
{
  const { scope, results } = query;
  const isSortable = (result) => result.isSortable && !canBeFixed(result.expression, query);
  const places = results.flatMap((result, i) => (isSortable(result) ? [`${i + 1}`] : []));
  const names = results.flatMap((result) => (isSortable(result) && result.name !== null ? [result.name] : []));
  const term = random.pickFrom([
    () => writeOrderExpression(random, query),
    () => writeOrderExpression(random, query),
    ...(places.length > 0 ? [() => random.pickFrom(places)] : []),
    ...(names.length > 0 ? [() => random.pickFrom(names)] : []),
  ])();
  const collation = collate(random);

  return [
    takeFault(random, scope, 30) ? '99' : term,
    collation,
    random.pickFrom(['', '', ' ASC', ' DESC', ' DESC']),
    random.pickFrom(['', '', ' NULLS FIRST', ' NULLS LAST']),
  ].join('');
};

const writeOrderBy = (random, query) =>
{
  return maybe(random, () =>
  {
    const terms = Array.from({ length: 1 + random.pickBelow(3) }, () => writeOrderTerm(random, query));

    return ` ORDER BY ${terms.join(', ')}`;
  });
};

const writeCount = (random, scope) =>
{
  if (takeFault(random, scope, 20))
  {
    return 'a';
  }

  return random.pickFrom([
    () => `${random.pickBelow(6)}`,
    () => `${random.pickBelow(6)}`,
    () => random.pickFrom(['-1', '0', '1 + 1', '2.0', "'3'", "'x'", 'NULL', '1.5', '9223372036854775807']),
    () => writeLiteral(random, scope),
  ])();
};

const writeLimit = (random, { scope }) =>
{
  return maybe(random, () =>
  {
    const count = writeCount(random, scope);
    const offset = writeCount(random, scope);

    return ` LIMIT ${random.pickFrom([count, `${count} OFFSET ${offset}`, `${offset}, ${count}`])}`;
  });
};

// Those behind WHERE.
const clauses = [writeOrderBy, writeLimit];

const writeSelect = (random, scope) =>
{
  const source = { scope: scope, results: buildResults(random, scope) };
  const query = { ...source, where: writeWhere(random, source) };
  const results = query.results.map((result) => result.sql).join(', ');
  const written = clauses.map((write) => write(random, query)).join('');

  return `SELECT ${results}${writeFrom(scope)}${query.where}${written}`;
};

const withoutTable = (scope) =>
{
  return { ...scope, table: null, columns: [], keys: [] };
};

// A constant without a collation, and by its || without the affinity of a CAST. No row with an IS is constant for
// SQLite, since a TRUE behind it could still be the name of a column.
const writeConstant = (random, scope) =>
{
  const value = writeExpression(random, scope, 2).replaceAll(/ COLLATE \w+/gu, '');

  return `(${/ IS /u.test(value) ? writeLiteral(random, scope) : value}) || ''`;
};

// Either every row is constant, or every row has a COLLATE, by which it counts as one that is not. Left out until the
// planner plans a compound query: rows of both kinds, which are one for SQLite too. sqlite3MultiValues in insert.c.
const writeValues = (random, scope) =>
{
  const inner = withoutTable(scope);
  const columnCount = 1 + random.pickBelow(3);
  const writeValue = random.pickFrom([
    () => writeConstant(random, inner),
    () => `(${writeExpression(random, inner, 2)}) COLLATE ${random.pickFrom(collations)}`,
  ]);
  const rows = Array.from({ length: 1 + random.pickBelow(4) }, () => writeRow(columnCount, writeValue));

  return `VALUES ${rows.join(', ')}`;
};

// The kinds of statements with how often each is taken.
const statementKinds = [
  [8, writeSelect],
  [1, (random, scope) => writeSelect(random, withoutTable(scope))],
  [1, writeValues],
];

const weightedKinds = repeatByWeight(statementKinds);

const buildScope = (table, encoding) =>
{
  return {
    table: table.name,
    source: table.source,
    columns: table.columns.map((column) => column.name),
    keys: table.keys,
    encoding: encoding,
    statement: { hasFault: false },
  };
};

// A statement over the table, with one character for each of its bytes.
export const buildStatement = (random, table, encoding) =>
{
  return encodeStatement(random.pickFrom(weightedKinds)(random, buildScope(table, encoding)));
};

const MOST_INSERTED_ROWS = 4;

const writeConflictClause = (random) =>
{
  return random.pickFrom(['', '', ' OR ABORT', ' OR ROLLBACK', ' OR FAIL', ' OR IGNORE', ' OR REPLACE', ' OR REPLACE']);
};

const pickGivenColumns = (random, table) =>
{
  const given = table.columns.filter((column) => !column.isGenerated);
  const some = random.pickBelow(3) === 0 ? given.filter(() => random.pickBelow(3) > 0) : given;

  return some.length === 0 ? given : some;
};

const writeRowValue = (random, { scope, table }, column) =>
{
  const kind = random.pickBelow(12);

  if (kind === 0)
  {
    return 'NULL';
  }

  return kind <= 3 ? writeLiteral(random, scope) : writeStoredValue(random, table, column, scope.encoding);
};

const writeInsertedRows = (random, target, columns) =>
{
  const rowCount = 1 + random.pickBelow(MOST_INSERTED_ROWS);
  const [first, ...others] = Array.from({ length: rowCount }, () =>
    writeRow(columns.length, (_, i) => writeRowValue(random, target, columns[i])));

  // Behind a first row with a CAST the rows are a compound query, which the package does not plan yet.
  return ` VALUES ${(first.includes('CAST') ? [first] : [first, ...others]).join(', ')}`;
};

// The rows of the table itself, each value from its column or from an expression over all of them.
const writeInsertedQuery = (random, { scope }, columns) =>
{
  const results = columns.map((column) =>
    (random.pickBelow(3) === 0 ? `(${writeExpression(random, scope, 2)})` : column.name));
  const where = writeWhere(random, { scope: scope });
  const limit = random.pickFrom([' LIMIT 3', ' LIMIT 5', ' LIMIT 2 OFFSET 2']);

  return ` SELECT ${results.join(', ')}${writeFrom(scope)}${where}${limit}`;
};

const writeInsert = (random, target) =>
{
  const { table } = target;
  const into = `INSERT${writeConflictClause(random)} INTO ${table.name}`;

  if (random.pickBelow(12) === 0)
  {
    return `${into} DEFAULT VALUES`;
  }

  const columns = pickGivenColumns(random, table);
  const names = `(${columns.map((column) => column.name).join(', ')})`;
  const writeRows = random.pickFrom([writeInsertedRows, writeInsertedRows, writeInsertedQuery]);

  return `${into}${names}${writeRows(random, target, columns)}`;
};

const writeAssignedValue = (random, target, column) =>
{
  const { scope } = target;

  return random.pickFrom([
    () => writeRowValue(random, target, column),
    () => `${column.name} + ${random.pickBelow(5) - 2}`,
    () => random.pickFrom(scope.columns),
    ...(column.isRowid ? [] : [() => writeExpression(random, scope, 2)]),
  ])();
};

const writeUpdate = (random, target) =>
{
  const { scope, table } = target;
  const columns = table.columns.filter((column) => !column.isGenerated);
  const assignments = Array.from({ length: 1 + random.pickBelow(3) }, () =>
  {
    const column = random.pickFrom(columns);

    return `${column.name} = ${writeAssignedValue(random, target, column)}`;
  });
  const where = writeWhere(random, { scope: scope });

  return `UPDATE${writeConflictClause(random)} ${scope.source} SET ${assignments.join(', ')}${where}`;
};

const writeDelete = (random, { scope }) =>
{
  // Without a condition the table is empty from then on, which leaves little to see.
  const where = random.pickBelow(8) === 0 ? '' : ` WHERE ${writeCondition(random, { scope: scope })}`;

  return `DELETE${writeFrom(scope)}${where}`;
};

const changeKinds = [writeInsert, writeInsert, writeInsert, writeUpdate, writeUpdate, writeDelete];

// A statement that changes the table.
export const buildChange = (random, table, encoding) =>
{
  const target = { scope: buildScope(table, encoding), table: table };

  return encodeStatement(random.pickFrom(changeKinds)(random, target));
};
