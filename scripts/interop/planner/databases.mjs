import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { encodeStatement } from '../syntax/questions.mjs';
import { decodeText } from '../values.mjs';
import {
  askSqlite, compareStatement, findDamage, isInTransaction, openPlannerSession, PACKAGE_DATABASE,
} from './sessions.mjs';

// Whole databases of a session, that of sqlite3 beside that of the package: the schema with the root of each tree, the
// header, the rows of every table, and what the integrity check of sqlite3 finds in the file of the package.

const HEADER_LENGTH = 100;

// The place of each number of the header that a change of the schema can reach.
const headerPlaces = {
  page_count: 28,
  freelist_count: 36,
  schema_version: 40,
  'schema format': 44,
  'largest root': 52,
  encoding: 56,
  user_version: 60,
};

const databases = ['main', 'temp'];

const loadHeader = async (path) =>
{
  const bytes = await readFile(path);
  const header = bytes.subarray(0, HEADER_LENGTH);

  return Object.entries(headerPlaces).map(([name, place]) =>
    `${name} ${header.length < HEADER_LENGTH ? 0 : header.readUInt32BE(place)}`);
};

const findHeaderDifferences = async ({ bench }) =>
{
  const [sqliteHeader, packageHeader] = await Promise.all(
    [bench.databasePath, join(dirname(bench.databasePath), PACKAGE_DATABASE)].map(loadHeader),
  );

  return sqliteHeader.flatMap((field, i) =>
    field === packageHeader[i] ? [] : [`the header: sqlite3 ${field}, the package ${packageHeader[i]}`],
  );
};

const readObject = (database, row) =>
{
  const [, type, name, tableName, root, sql] = row.split(',');
  const read = (word) => (word === 'null' ? '' : decodeText(word, 'UTF-8'));

  return {
    database: database,
    type: read(type),
    name: read(name),
    tableName: read(tableName),
    hasTree: root !== 'i:0',
    sql: read(sql),
  };
};

// The rowid is read by itself, since a table WITHOUT ROWID has none.
const buildTableQueries = ({ database, name, sql }) =>
{
  const source = encodeStatement(`${database}."${name.replaceAll('"', '""')}"`);
  const rowid = /without\s+rowid/iu.test(sql) ? [] : [`SELECT rowid FROM ${source} NOT INDEXED`];

  return [`SELECT * FROM ${source} NOT INDEXED`, ...rowid];
};

const findQueryDifferences = async (session, queries) =>
{
  const differences = [];

  for (const query of queries)
  {
    const { difference } = await compareStatement(session, query, { isPlanLeftOut: true });
    differences.push(...(difference === null ? [] : [difference]));
  }

  return differences;
};

// ALTER TABLE changes a text of the schema as it is prepared, so what is wrong with that shows then, where SQLite finds
// it as the statement runs. For a new CHECK it can also give a place within a query of its own, which nobody wrote.
const adaptAlterationFailure = (statement, sqliteFailure, packageFailure) =>
{
  // SQLite loses the message of a fault that computing a new column for a row raises.
  if (packageFailure?.stage === 'running' && sqliteFailure.message === 'SQL logic error')
  {
    return { ...sqliteFailure, message: packageFailure.message };
  }

  if (packageFailure?.stage !== 'preparing')
  {
    return sqliteFailure;
  }

  const place = /\bcheck\b/iu.test(statement) ? packageFailure.place : sqliteFailure.place;

  return { ...sqliteFailure, stage: 'preparing', code: null, place: place };
};

const adaptFailure = (statement, sqliteFailure, packageFailure) =>
{
  // Of two faults a syntax error goes first in the package, which parses the whole statement before it looks at a name.
  const isParsedFirst = sqliteFailure.stage === 'preparing' && / syntax error$/u.test(packageFailure?.message ?? '');

  if (isParsedFirst)
  {
    return packageFailure;
  }

  return /^alter\b/iu.test(statement)
    ? adaptAlterationFailure(statement, sqliteFailure, packageFailure)
    : sqliteFailure;
};

// The differences behind a statement that may change the schema, as compareStatement finds them.
export const compareSchemaStatement = (session, statement, options = {}) =>
{
  return compareStatement(session, statement, {
    ...options,
    adaptFailure: (sqliteFailure, packageFailure) => adaptFailure(statement, sqliteFailure, packageFailure),
  });
};

// inspector is a second sqlite3, which looks at the files while the session goes on.
export const openInspectedSession = async (bench) =>
{
  return { ...(await openPlannerSession(bench)), inspector: bench.startSqlite({ databaseName: ':memory:' }) };
};

const columnsQuery = databases
  .map((database) =>
    [
      `SELECT '${database}', schema_row.name, table_column.name`,
      `FROM ${database}.sqlite_schema AS schema_row,`,
      `pragma_table_xinfo(schema_row.name, '${database}') AS table_column`,
      "WHERE schema_row.type = 'table' AND schema_row.rootpage > 0",
    ].join(' '))
  .join(' UNION ALL ');

// The objects with the names of the columns of each table, the generated ones too. Another object has one empty name,
// as scripts/interop/schema/changes.mjs has it.
export const addColumns = async (session, objects) =>
{
  const { rows } = await askSqlite(session, columnsQuery);
  const columns = rows.map((row) =>
  {
    const [database, table, name] = row.split(',').map((word) => decodeText(word, 'UTF-8'));

    return { database: database, table: table, name: name };
  });

  return objects.map((object) =>
  {
    const own = columns.filter(({ database, table }) => database === object.database && table === object.name);

    return { ...object, columns: object.type !== 'table' || own.length === 0 ? [''] : own.map(({ name }) => name) };
  });
};

// The schema of one database and the rows of its tables.
const compareDatabase = async (session, database) =>
{
  const query = `SELECT rowid, type, name, tbl_name, rootpage, sql FROM ${database}.sqlite_schema`;
  const { rows, difference } = await compareStatement(session, query, { isPlanLeftOut: true });
  const objects = rows.map((row) => readObject(database, row));
  const tables = objects.filter(({ type, hasTree }) => type === 'table' && hasTree);
  const rowDifferences = await findQueryDifferences(session, tables.flatMap(buildTableQueries));

  return { objects: objects, differences: [...(difference === null ? [] : [difference]), ...rowDifferences] };
};

// The objects of the main and of the temporary database as sqlite3 has them, each { database, type, name, tableName,
// hasTree, sql }, whether a transaction is open, and every difference of the two sides, as texts. Within a transaction
// the files hold nothing of it, so they are left out.
export const compareDatabases = async (session) =>
{
  const objects = [];
  const differences = [];
  const isOpen = await isInTransaction(session);

  for (const database of databases)
  {
    const compared = await compareDatabase(session, database);
    objects.push(...compared.objects);
    differences.push(...compared.differences);
  }

  if (!isOpen)
  {
    const damage = await findDamage({ sqlite: session.inspector });
    differences.push(...(await findHeaderDifferences(session)), ...damage);
  }

  return { objects: objects, isInTransaction: isOpen, differences: differences };
};
