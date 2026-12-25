import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { collations } from '../values.mjs';
import { writeCondition, writeSearched } from './conditions.mjs';
import { takeFault, writeExpression, writeLiteral, writeRow } from './expressions.mjs';
import { buildScope, buildSource, mergeScopes, writeSource } from './scopes.mjs';
import { collate, writeStoredValue } from './tables.mjs';
import { writeUpserts } from './upserts.mjs';

// Statements made from a seed over a table of tables.mjs. A clause is a function that gets the random numbers and the
// query so far, { scope, results }, and gives its text, or an empty one. A new clause is a function and its entry in
// clauses, a new kind of statement one in statementKinds, or in changeKinds for one that changes the table.

const MOST_RESULTS = 4;

// { sql, name }: name is an alias, if it has one. Every third one can come from an index alone.
const buildResult = (random, scope, place) =>
{
  const isSearched = random.pickBelow(3) === 0 && scope.columns.length > 0;
  const expression = isSearched ? writeSearched(random, scope) : writeExpression(random, scope);
  const name = random.pickBelow(3) === 0 ? `r${place}` : null;

  return { sql: name === null ? expression : `${expression} AS ${name}`, name: name };
};

const buildResults = (random, scope) =>
{
  if (scope.columns.length > 0 && random.pickBelow(6) === 0)
  {
    return [{ sql: random.pickFrom(['*', `${scope.table}.*`]), name: null }];
  }

  return Array.from({ length: 1 + random.pickBelow(MOST_RESULTS) }, (_, i) => buildResult(random, scope, i + 1));
};

const writeFrom = (random, scope) =>
{
  return scope.table === null ? '' : ` FROM ${writeSource(random, scope)}`;
};

const writeWhere = (random, query) =>
{
  return maybe(random, 2, () => ` WHERE ${writeCondition(random, query)}`);
};

const writeOrderTerm = (random, { scope, results }) =>
{
  const names = results.flatMap((result) => (result.name === null ? [] : [result.name]));
  const term = random.pickFrom([
    () => writeExpression(random, scope, 1 + random.pickBelow(2)),
    () => `${1 + random.pickBelow(results.length)}`,
    ...(names.length > 0 ? [() => random.pickFrom(names)] : []),
    ...(scope.columns.length > 0 ? Array.from({ length: 4 }, () => () => writeSearched(random, scope)) : []),
  ])();
  const collation = random.pickBelow(3) === 0 ? collate(random) : '';

  return [
    takeFault(random, scope, 30) ? '99' : term,
    collation,
    random.pickFrom(['', '', ' ASC', ' DESC', ' DESC']),
    random.pickFrom(['', '', ' NULLS FIRST', ' NULLS LAST']),
  ].join('');
};

const writeOrderBy = (random, query) =>
{
  return maybe(random, 2, () =>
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
  return maybe(random, 2, () =>
  {
    const count = writeCount(random, scope);
    const offset = writeCount(random, scope);

    return ` LIMIT ${random.pickFrom([count, `${count} OFFSET ${offset}`, `${offset}, ${count}`])}`;
  });
};

const clauses = [writeWhere, writeOrderBy, writeLimit];

// A query over what from holds, whose columns are those of the scope.
export const writeQuery = (random, scope, from) =>
{
  const query = { scope: scope, results: buildResults(random, scope) };
  const results = query.results.map((result) => result.sql).join(', ');
  const written = clauses.map((write) => write(random, query)).join('');

  return `SELECT ${results}${from}${written}`;
};

const writeSelect = (random, scope) =>
{
  return writeQuery(random, scope, writeFrom(random, scope));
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
// planner plans a compound query: rows of both kinds, which are one for SQLite too, and a fault with rows behind it,
// since SQLite can find it before it has read them. sqlite3MultiValues in insert.c.
const writeValues = (random, scope) =>
{
  const inner = withoutTable(scope);
  const columnCount = 1 + random.pickBelow(3);
  const writeValue = random.pickFrom([
    () => writeConstant(random, inner),
    () => `(${writeExpression(random, inner, 2)}) COLLATE ${random.pickFrom(collations)}`,
  ]);
  const rows = Array.from({ length: 1 + random.pickBelow(4) }, () => writeRow(columnCount, writeValue));

  return `VALUES ${(scope.statement.hasFault ? rows.slice(0, 1) : rows).join(', ')}`;
};

// The kinds of statements with how often each is taken.
const statementKinds = [
  [8, writeSelect],
  [1, (random, scope) => writeSelect(random, withoutTable(scope))],
  [1, writeValues],
];

const weightedKinds = repeatByWeight(statementKinds);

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

  return ` SELECT ${results.join(', ')}${writeFrom(random, scope)}${where}${limit}`;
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
  const rows = writeRows(random, target, columns);

  return `${into}${names}${rows}${maybe(random, 2, () => writeUpsertsOf(random, target))}`;
};

const writeUpsertsOf = (random, target) =>
{
  const { scope, table } = target;
  // A name alone means the row in the table.
  const excluded = scope.columns.map((name) => `excluded.${name}`);
  const updated = { scope: { ...scope, columns: [...scope.columns, ...excluded] }, table: table };

  return writeUpserts(random, {
    targets: table.conflictTargets,
    writeAssignments: () => writeAssignments(random, updated),
    writeFilter: () => writeWhere(random, updated),
  });
};

const writeAssignedValue = (random, target, column) =>
{
  const { scope, table } = target;
  // The columns of the table stand first in the scope, whatever stands in front of their names.
  const old = scope.columns[table.columns.indexOf(column)];

  return random.pickFrom([
    () => writeRowValue(random, target, column),
    () => `${old} + ${random.pickBelow(5) - 2}`,
    () => random.pickFrom(scope.columns),
    ...(column.isRowid ? [] : [() => writeExpression(random, scope, 2)]),
  ])();
};

const writeAssignments = (random, target) =>
{
  const columns = target.table.columns.filter((column) => !column.isGenerated);

  return Array.from({ length: 1 + random.pickBelow(3) }, () =>
  {
    const column = random.pickFrom(columns);

    return `${column.name} = ${writeAssignedValue(random, target, column)}`;
  }).join(', ');
};

const writeUpdate = (random, target) =>
{
  const { scope } = target;
  const assignments = writeAssignments(random, target);
  const where = writeWhere(random, { scope: scope });

  return `UPDATE${writeConflictClause(random)} ${writeSource(random, scope)} SET ${assignments}${where}`;
};

// The table joined to itself, most often by a value of each, so that a row can meet none, one, or several.
const writeUpdateFrom = (random, { scope, table }) =>
{
  const [updated, joined] = ['s1', 's2'].map((alias) =>
    buildSource(random, { table: table, alias: alias, encoding: scope.encoding, statement: scope.statement }));
  const both = mergeScopes(random, [updated.scope, joined.scope]);
  const assignments = writeAssignments(random, { scope: both, table: table });
  const sides = [joined, updated].map((source) => writeSearched(random, source.scope));
  const operator = random.pickFrom(['=', '=', '=', 'IS', '<']);
  const link = random.pickBelow(6) === 0 ? '1' : `${sides[0]} ${operator} ${sides[1]}`;
  const rest = maybe(random, 2, () => ` AND ${writeCondition(random, { scope: both })}`);
  const update = `UPDATE${writeConflictClause(random)} ${updated.written}`;

  return `${update} SET ${assignments} FROM ${joined.written} WHERE ${link}${rest}`;
};

const writeDelete = (random, { scope }) =>
{
  // Without a condition the table is empty from then on, which leaves little to see.
  const where = random.pickBelow(8) === 0 ? '' : ` WHERE ${writeCondition(random, { scope: scope })}`;

  return `DELETE${writeFrom(random, scope)}${where}`;
};

const changeKinds = [writeInsert, writeInsert, writeInsert, writeUpdate, writeUpdate, writeUpdateFrom, writeDelete];

const writeReturning = (random, { scope }) =>
{
  const results = isPicked(random, 3) ? [{ sql: '*' }] : buildResults(random, scope);

  return ` RETURNING ${results.map((result) => result.sql).join(', ')}`;
};

// A statement that changes the table.
export const buildChange = (random, table, encoding) =>
{
  const target = { scope: buildScope(table, encoding), table: table };
  const change = random.pickFrom(changeKinds)(random, target);

  return encodeStatement(`${change}${maybe(random, 3, () => writeReturning(random, target))}`);
};
