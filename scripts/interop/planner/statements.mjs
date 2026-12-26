import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { collations } from '../values.mjs';
import { writeAggregate } from './aggregates.mjs';
import { writeCondition, writeSearched } from './conditions.mjs';
import { takeFault, writeDirection, writeExpression, writeLiteral, writeRow } from './expressions.mjs';
import { buildScope, buildSource, mergeScopes, pickTable, writeSource } from './scopes.mjs';
import { writeAlternative } from './sql-parts.mjs';
import { collate, writeStoredValue } from './tables.mjs';
import { writeUpserts } from './upserts.mjs';

// Statements made from a seed over a table of tables.mjs. A clause is a function that gets the random numbers and the
// query so far, and gives its text, or an empty one. A query is { scope, given, terms, results, isGathered }: scope is
// that of the rows, given that of the results and of what stands behind them, and terms are those of GROUP BY. A new
// clause is a function and its entry in clauses, a new kind of query one in queryKinds, a new kind of statement one in
// statementKinds, or in changeKinds for one that changes the table.

const MOST_RESULTS = 4;

// { expression, name }: name is an alias, if it has one. Every third one can come from an index alone.
const buildResult = (random, scope, place) =>
{
  const isSearched = random.pickBelow(3) === 0 && scope.columns.length > 0;
  const expression = isSearched ? writeSearched(random, scope) : writeExpression(random, scope);

  return { expression: expression, name: random.pickBelow(3) === 0 ? `r${place}` : null };
};

// As many as wanted, or as the random numbers say for null.
const buildResults = (random, scope, count) =>
{
  if (count === null && scope.table !== null && random.pickBelow(6) === 0)
  {
    return [{ expression: random.pickFrom(['*', `${scope.table}.*`]), name: null }];
  }

  const length = count ?? 1 + random.pickBelow(MOST_RESULTS);

  return Array.from({ length: length }, (_, i) => buildResult(random, scope, i + 1));
};

const writeFrom = (random, scope) =>
{
  return scope.table === null ? '' : ` FROM ${writeSource(random, scope)}`;
};

const writeWhere = (random, query) =>
{
  return maybe(random, 2, () => ` WHERE ${writeCondition(random, query)}`);
};

// A term as it is, or by the number or the name of a result that is the same.
const writeGroupTerm = (random, term, results) =>
{
  const place = results.findIndex((result) => result.expression === term);

  if (place < 0)
  {
    return term;
  }

  return random.pickFrom([term, `${place + 1}`, results[place].name ?? term]);
};

const writeGroupBy = (random, { terms, results }) =>
{
  const written = terms.map((term) => writeGroupTerm(random, term, results));

  return terms.length === 0 ? '' : ` GROUP BY ${written.join(', ')}`;
};

const writeHaving = (random, { isGathered, given }) =>
{
  return isGathered ? maybe(random, 3, () => ` HAVING ${writeCondition(random, { scope: given })}`) : '';
};

const writeOrderTerm = (random, { given: scope, results }) =>
{
  const names = results.flatMap((result) => (result.name === null ? [] : [result.name]));
  const term = random.pickFrom([
    () => writeExpression(random, scope, 1 + random.pickBelow(2)),
    () => `${1 + random.pickBelow(results.length)}`,
    ...(names.length > 0 ? [() => random.pickFrom(names)] : []),
    ...(scope.columns.length > 0 ? Array.from({ length: 4 }, () => () => writeSearched(random, scope)) : []),
  ])();
  const collation = random.pickBelow(3) === 0 ? collate(random) : '';

  return `${takeFault(random, scope, 30) ? '99' : term}${collation}${writeDirection(random)}`;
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

const writeLimit = (random, { scope, isDistinctRow }) =>
{
  return maybe(random, 2, () =>
  {
    const count = writeCount(random, scope);
    const offset = writeCount(random, scope);
    // Where OFFSET leaves no row of a distinct row of values, sqlite3 can keep some of another one, as the README of
    // sqlite_planner says.
    const limits = isDistinctRow ? [count] : [count, `${count} OFFSET ${offset}`, `${offset}, ${count}`];

    return ` LIMIT ${random.pickFrom(limits)}`;
  });
};

const clauses = [writeWhere, writeGroupBy, writeHaving, writeOrderBy, writeLimit];

// What stands in several places of a query. It has no fault, since the package can name another place for that.
const withoutFault = (scope) =>
{
  return { ...scope, statement: { hasFault: true } };
};

// The scope behind rows that are gathered, where a call stands as one more column. A few calls and terms are enough,
// so that one stands in several places of the query.
const gatherScope = (random, scope, terms) =>
{
  const calls = Array.from({ length: 1 + random.pickBelow(3) }, () => writeAggregate(random, withoutFault(scope)));

  return { ...scope, columns: [...scope.columns, ...terms, ...calls], searched: [...terms, ...calls], calls: calls };
};

const buildPlainQuery = (random, scope, resultCount) =>
{
  const results = buildResults(random, scope, resultCount);

  return { scope: scope, given: scope, terms: [], results: results, isGathered: false };
};

// The call that is always there makes the query one over all rows. Alone it can be read off one end of an index.
const buildQueryOverAllRows = (random, scope, resultCount) =>
{
  const given = gatherScope(random, scope, []);
  const call = { expression: random.pickFrom(given.calls), name: null };
  const isAlone = resultCount === null ? random.pickBelow(2) === 0 : resultCount === 1;
  const others = isAlone ? [] : buildResults(random, given, resultCount === null ? null : resultCount - 1);

  return { scope: scope, given: given, terms: [], results: [call, ...others], isGathered: true };
};

const writeGroupKey = (random, scope) =>
{
  const isSearched = scope.columns.length > 0 && random.pickBelow(4) > 0;

  return isSearched ? writeSearched(random, scope) : writeExpression(random, scope, 1 + random.pickBelow(2));
};

const buildQueryOverGroups = (random, scope, resultCount) =>
{
  const count = random.pickFrom([1, 1, 2, 2, 3]);
  const terms = Array.from({ length: count }, () => writeGroupKey(random, withoutFault(scope)));
  const given = gatherScope(random, scope, terms);
  const results = buildResults(random, given, resultCount);

  return { scope: scope, given: given, terms: terms, results: results, isGathered: true };
};

// The kinds of queries with how often each is taken.
const queryKinds = repeatByWeight([
  [5, buildPlainQuery],
  [2, buildQueryOverAllRows],
  [3, buildQueryOverGroups],
]);

const writeResult = ({ expression, name }) =>
{
  return name === null ? expression : `${expression} AS ${name}`;
};

// A query over what from holds, whose columns are those of the scope, with as many results as wanted.
export const writeQuery = (random, scope, from, resultCount = null) =>
{
  const query = random.pickFrom(queryKinds)(random, scope, resultCount);
  const distinct = maybe(random, 4, () => 'DISTINCT ');
  const results = query.results.map(writeResult).join(', ');
  const isDistinctRow = distinct !== '' && resultCount > 1;
  const written = clauses.map((write) => write(random, { ...query, isDistinctRow: isDistinctRow })).join('');

  return `SELECT ${distinct}${results}${from}${written}`;
};

const writeSelect = (random, scope) =>
{
  return writeQuery(random, scope, writeFrom(random, scope));
};

const withoutTable = (scope) =>
{
  return { ...scope, table: null, columns: [], searched: [], filters: [] };
};

// How many queries stand in each other below a statement.
const MOST_LEVELS = 2;

// The writeInnerQuery of a scope whose queries are over a source of pickSource each, which is as pickTable of
// scopes.mjs. Half of the queries also read a few columns of the rows around them, whose names have an alias in front.
export const innerQueriesOver = (tables, pickSource = pickTable, levels = MOST_LEVELS) =>
{
  const writeInnerQuery = levels === 1 ? null : innerQueriesOver(tables, pickSource, levels - 1);

  return (random, outer, resultCount) =>
  {
    const isCorrelated = outer.columns.length > 0 && random.pickBelow(2) === 0;
    const read = Array.from({ length: isCorrelated ? 1 + random.pickBelow(3) : 0 }, () =>
      random.pickFrom(outer.columns));

    if (random.pickBelow(10) === 0)
    {
      const scope = { ...withoutTable(outer), columns: read, writeInnerQuery: writeInnerQuery };

      return writeQuery(random, scope, '', resultCount);
    }

    // sqlite3 never plans a query whose value a constant decides without it, as in 0 AND (SELECT …), so it takes an
    // INDEXED BY in it that does not serve, for which the package refuses the statement.
    const { encoding, statement } = outer;
    const inner = { encoding: encoding, statement: statement, writeInnerQuery: writeInnerQuery, canNameIndex: false };
    const around = read.length === 0 ? [] : [{ scope: { columns: read } }];
    const source = { ...inner, tables: tables, alias: `q${levels}`, earlier: around };
    const { scope, written } = pickSource(random, source);

    return writeQuery(random, { ...scope, columns: [...scope.columns, ...read] }, ` FROM ${written}`, resultCount);
  };
};

// The table under an alias, by which the queries within the statement can tell it from their own.
const writeSelectWithQueries = (random, { encoding, statement }, table) =>
{
  const inner = { encoding: encoding, statement: statement, writeInnerQuery: innerQueriesOver([table]) };
  const { scope, written } = buildSource(random, { ...inner, table: table, alias: 's1' });

  return random.pickBelow(8) === 0
    ? writeSelect(random, withoutTable(scope))
    : writeQuery(random, scope, ` FROM ${written}`);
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

// The kinds of statements with how often each is taken. Each gets the random numbers, the scope, and the table.
const statementKinds = [
  [8, writeSelect],
  [5, writeSelectWithQueries],
  [1, (random, scope) => writeSelect(random, withoutTable(scope))],
  [1, writeValues],
];

const weightedKinds = repeatByWeight(statementKinds);

// A statement over the table, with one character for each of its bytes.
export const buildStatement = (random, table, encoding) =>
{
  return encodeStatement(random.pickFrom(weightedKinds)(random, buildScope(table, encoding), table));
};

// How many rows one INSERT writes.
const MOST_INSERTED_ROWS = 4;

const HIGHEST_ROWID = 9223372036854775807n;

// Every row of a table, behind its rowid where it has one.
export const readTable = ({ name, keys }) =>
{
  return `SELECT ${keys.includes('rowid') ? 'rowid, ' : ''}* FROM ${name}`;
};

// Whether an INSERT can come to the highest rowid and go on behind it, where the next one is random. rows are those of
// readTable, as compareStatement gives them.
export const canGiveRandomRowid = ({ keys }, rows) =>
{
  const isNearHighest = (word) => HIGHEST_ROWID - BigInt(word.slice('i:'.length)) < MOST_INSERTED_ROWS;

  return keys.includes('rowid') && rows.some((row) => isNearHighest(row.split(',')[0]));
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
  const limit = random.pickFrom([' LIMIT 3', ` LIMIT ${MOST_INSERTED_ROWS}`, ' LIMIT 2 OFFSET 2']);

  return ` SELECT ${results.join(', ')}${writeFrom(random, scope)}${where}${limit}`;
};

const writeInsert = (random, target) =>
{
  const { table } = target;
  const into = `INSERT${writeAlternative(random, 2)} INTO ${table.name}`;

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

  return `UPDATE${writeAlternative(random, 2)} ${writeSource(random, scope)} SET ${assignments}${where}`;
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
  const update = `UPDATE${writeAlternative(random, 2)} ${updated.written}`;

  return `${update} SET ${assignments} FROM ${joined.written} WHERE ${link}${rest}`;
};

const writeDelete = (random, { scope }) =>
{
  // Without a condition the table is empty from then on, which leaves little to see.
  const where = random.pickBelow(8) === 0 ? '' : ` WHERE ${writeCondition(random, { scope: scope })}`;

  return `DELETE${writeFrom(random, scope)}${where}`;
};

const changeKinds = [writeInsert, writeInsert, writeInsert, writeUpdate, writeUpdate, writeUpdateFrom, writeDelete];

const buildReturned = (random, scope) =>
{
  return isPicked(random, 3) ? [{ expression: '*', name: null }] : buildResults(random, scope, null);
};

// A statement that changes the table.
export const buildChange = (random, table, encoding) =>
{
  const scope = buildScope(table, encoding);
  const change = random.pickFrom(changeKinds)(random, { scope: scope, table: table });
  const returned = isPicked(random, 3) ? buildReturned(random, scope) : [];
  const returning = returned.length === 0 ? '' : ` RETURNING ${returned.map(writeResult).join(', ')}`;

  return encodeStatement(`${change}${returning}`);
};
