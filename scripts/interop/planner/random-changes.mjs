import { isPicked, maybe } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { writeCondition, writeSearched } from './conditions.mjs';
import { pickSource, writeNamedTables } from './derived-sources.mjs';
import { writeExpression, writeLiteral, writeRow, writeSubquery } from './expressions.mjs';
import { joinSources } from './joins.mjs';
import { buildScope, buildSource, mergeScopes, pickTable, writeSource } from './scopes.mjs';
import { writeAlternative } from './sql-parts.mjs';
import {
  buildResults, innerQueriesOver, withoutTable, writeFrom, writeQuery, writeResult, writeWhere,
} from './statements.mjs';
import { writeStoredValue } from './tables.mjs';
import { writeUpserts } from './upserts.mjs';
import { withoutLongTexts } from './windows.mjs';

// Changes made from a seed over a table of tables.mjs. The target of one is
// { table, scope, written, writeRead, pickJoined }: scope is that of the rows that change, written names the table as an
// UPDATE and a DELETE do, writeRead gives an INSERT its query for so many values, and pickJoined an UPDATE the source of
// scopes.mjs behind its FROM. A new kind of change is a function that gets the random numbers and the target, and its
// entry in changeKinds.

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

  if (kind >= 9 && scope.writeInnerQuery !== null)
  {
    return writeSubquery(random, scope);
  }

  return kind <= 3 ? writeLiteral(random, scope) : writeStoredValue(random, table, column, scope.encoding);
};

const writeInsertedRows = (random, { scope, table }, columns) =>
{
  const target = { scope: withoutTable(scope), table: table };
  const rowCount = 1 + random.pickBelow(MOST_INSERTED_ROWS);
  const rows = Array.from({ length: rowCount }, () =>
    writeRow(columns.length, (_, i) => writeRowValue(random, target, columns[i])));

  return ` VALUES ${rows.join(', ')}`;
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
  const rows = isPicked(random, 3)
    ? ` ${target.writeRead(random, target, columns)}`
    : writeInsertedRows(random, target, columns);

  return `${into}${names}${rows}${maybe(random, 2, () => writeUpsertsOf(random, target))}`;
};

const writeUpsertsOf = (random, target) =>
{
  const { scope, table } = target;
  // A name alone means the row in the table.
  const excluded = table.columns.map((column) => `excluded.${column.name}`);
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

const writeAssignment = (random, target, columns) =>
{
  const column = random.pickFrom(columns);

  if (target.scope.writeInnerQuery !== null && isPicked(random, 4))
  {
    const names = Array.from({ length: 1 + random.pickBelow(3) }, () => random.pickFrom(columns).name);

    return `(${names.join(', ')}) = ${writeSubquery(random, target.scope, names.length)}`;
  }

  return `${column.name} = ${writeAssignedValue(random, target, column)}`;
};

const writeAssignments = (random, target) =>
{
  const columns = target.table.columns.filter((column) => !column.isGenerated);

  return Array.from({ length: 1 + random.pickBelow(3) }, () => writeAssignment(random, target, columns)).join(', ');
};

const writeUpdate = (random, target) =>
{
  const { scope, written } = target;
  const assignments = writeAssignments(random, target);

  return `UPDATE${writeAlternative(random, 2)} ${written} SET ${assignments}${writeWhere(random, { scope: scope })}`;
};

// The table joined to what pickJoined gives, most often by a value of each, so that a row can meet none, one, or
// several.
const writeUpdateFrom = (random, { scope, table, pickJoined }) =>
{
  const { encoding, statement, writeInnerQuery } = scope;
  const shared = { encoding: encoding, statement: statement, writeInnerQuery: writeInnerQuery };
  const updated = buildSource(random, { ...shared, table: table, alias: 's1' });
  const joined = pickJoined(random, shared);
  const both = mergeScopes(random, [updated.scope, joined.scope]);
  const assignments = writeAssignments(random, { scope: both, table: table });
  const sides = [joined, updated].map((source) => writeSearched(random, source.scope));
  const operator = random.pickFrom(['=', '=', '=', 'IS', '<']);
  const link = random.pickBelow(6) === 0 ? '1' : `${sides[0]} ${operator} ${sides[1]}`;
  const rest = maybe(random, 2, () => ` AND ${writeCondition(random, { scope: both })}`);
  const update = `UPDATE${writeAlternative(random, 2)} ${updated.written}`;

  return `${update} SET ${assignments} FROM ${joined.written} WHERE ${link}${rest}`;
};

const writeDelete = (random, { scope, written }) =>
{
  // Without a condition the table is empty from then on, which leaves little to see.
  const where = random.pickBelow(8) === 0 ? '' : ` WHERE ${writeCondition(random, { scope: scope })}`;

  return `DELETE FROM ${written}${where}`;
};

const changeKinds = [writeInsert, writeInsert, writeInsert, writeUpdate, writeUpdate, writeUpdateFrom, writeDelete];

const buildReturned = (random, scope) =>
{
  return isPicked(random, 3) ? [{ expression: '*', name: null }] : buildResults(random, scope, null);
};

const writeChange = (random, target) =>
{
  const change = random.pickFrom(changeKinds)(random, target);
  const returned = isPicked(random, 3) ? buildReturned(random, target.scope) : [];
  const returning = returned.length === 0 ? '' : ` RETURNING ${returned.map(writeResult).join(', ')}`;

  return `${change}${returning}`;
};

const pickRowLimit = (random) => random.pickFrom([' LIMIT 3', ` LIMIT ${MOST_INSERTED_ROWS}`, ' LIMIT 2 OFFSET 2']);

// The rows of the table itself, each value from its column or from an expression over all of them.
const readOwnRows = (random, { scope }, columns) =>
{
  const results = columns.map((column) =>
    (random.pickBelow(3) === 0 ? `(${writeExpression(random, scope, 2)})` : column.name));
  const where = writeWhere(random, { scope: scope });

  return `SELECT ${results.join(', ')}${writeFrom(random, scope)}${where}${pickRowLimit(random)}`;
};

// A statement that changes the table.
export const buildChange = (random, table, encoding) =>
{
  const scope = buildScope(table, encoding);
  const target = {
    table: table,
    scope: scope,
    written: writeSource(random, scope),
    writeRead: readOwnRows,
    pickJoined: (numbers, source) => buildSource(numbers, { ...source, table: table, alias: 's2' }),
  };

  return encodeStatement(writeChange(random, target));
};

// A query over the tables as writeRead of a target gives it. Some have rows of VALUES at their end, behind which no
// LIMIT can stand, so both sides refuse them.
const readOver = (tables) => (random, { scope }, columns) =>
{
  const { encoding, statement, writeInnerQuery } = scope;
  const source = {
    tables: tables, earlier: [], encoding: encoding, statement: statement, writeInnerQuery: writeInnerQuery,
  };
  const read = isPicked(random, 3)
    ? joinSources(random, { ...source, alias: 's', sourceCount: 2 }, pickSource)
    : random.pickFrom([pickSource, pickTableOf])(random, { ...source, alias: 's1' });
  const query = writeQuery(random, read.scope, ` FROM ${read.written}`, { resultCount: columns.length });

  return / LIMIT [^()]*$/u.test(query) ? query : `${query}${pickRowLimit(random)}`;
};

// One to three sources over the tables, as pickJoined of a target gives them.
const joinOver = (tables) => (random, shared) =>
{
  const source = { ...shared, tables: tables, earlier: [] };

  return isPicked(random, 3)
    ? joinSources(random, { ...source, alias: 'j', sourceCount: 3 }, pickSource)
    : pickSource(random, { ...source, alias: 's2' });
};

// The tables that hold rows of their own.
export const listStoredTables = (tables) => tables.filter((table) => !table.isQuery);

// Leaves the views to the others, so that a change reads its own table more often.
const pickTableOf = (random, { tables, ...source }) =>
{
  return pickTable(random, { ...source, tables: listStoredTables(tables) });
};

const buildChangeOver = (traits) => (random, database, encoding) =>
{
  const table = random.pickFrom(listStoredTables(database.tables));
  const statement = { ...traits, hasFault: !isPicked(random, 4), takesCompounds: isPicked(random, 4) };
  const count = isPicked(random, 3) ? 1 + random.pickBelow(2) : 0;
  const { written: named, tables } = writeNamedTables(random, database.tables, encoding, { statement, count });
  // By its own name, which RETURNING knows alone, and which no query within the statement has.
  const { scope } = buildSource(random, {
    table: table,
    alias: table.name,
    encoding: encoding,
    statement: statement,
    writeInnerQuery: innerQueriesOver(tables, pickSource),
  });
  const change = writeChange(random, {
    table: table,
    scope: scope,
    written: writeSource(random, scope),
    writeRead: readOver(tables),
    pickJoined: joinOver(tables),
  });

  return encodeStatement(`${named}${change}`);
};

// A statement that changes one of the tables of buildViewedTables, whose expressions hold queries over all of them. A
// third has common tables in front.
export const buildChangeWithQueries = buildChangeOver({});

// The same, where many of the queries have calls over windows.
export const buildChangeWithWindows = withoutLongTexts(buildChangeOver({ takesWindows: true }));
