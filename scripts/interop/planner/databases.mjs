import { readFile } from 'node:fs/promises';

import { buildObjectsSelect, parseObject } from '../schema/changes.mjs';
import { quoteName } from '../schema/writing.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { HEADER_LENGTH } from '../tree-pages.mjs';
import { wordToText } from '../values.mjs';
import {
  askSqlite, compareStatement, findDamage, findDifferences, isInTransaction, openSession, PACKAGE_DATABASE,
  toSessionPath, withoutPlans,
} from './sessions.mjs';

// Whole databases of a session, that of sqlite3 beside that of the package: the schema with the root of each tree, the
// header, the rows of every table, and what the integrity check of sqlite3 finds in the file of the package.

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

const loadHeaders = ({ bench }) =>
  Promise.all([bench.databasePath, toSessionPath(bench, PACKAGE_DATABASE)].map(loadHeader));

// The schema format that each side's file states, sqlite3 first, such as "schema format 4".
export const loadSchemaFormats = async (session) =>
{
  return (await loadHeaders(session)).map((header) => header.find((field) => field.startsWith('schema format ')));
};

const findHeaderDifferences = async (session) =>
{
  const [sqliteHeader, packageHeader] = await loadHeaders(session);

  return sqliteHeader.flatMap((field, i) =>
    field === packageHeader[i] ? [] : [`the header: sqlite3 ${field}, the package ${packageHeader[i]}`],
  );
};

const parseSchemaRow = (row) =>
{
  const [, type, name, , root, sql] = row.split(',');

  return { type: wordToText(type), name: wordToText(name), hasTree: root !== 'i:0', sql: wordToText(sql) };
};

// The rowid is read by itself, since a table WITHOUT ROWID has none.
const buildTableQueries = (database, { name, sql }) =>
{
  const source = encodeStatement(`${database}.${quoteName(name)}`);
  const rowid = /without\s+rowid/iu.test(sql) ? [] : [`SELECT rowid FROM ${source} NOT INDEXED`];

  return [`SELECT * FROM ${source} NOT INDEXED`, ...rowid];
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

  // SQLite looks for rows that forbid the new column before it reads the new text, in which the type is unknown.
  const isFaultOfRows = sqliteFailure.stage === 'running' && /^cannot add a /iu.test(sqliteFailure.message);

  if (isFaultOfRows && /\bunknown datatype for /u.test(packageFailure.message))
  {
    return packageFailure;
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
export const compareSchemaStatement = (session, statement, { isPlanLeftOut = false } = {}) =>
{
  return compareStatement(session, statement, {
    isPlanLeftOut: isPlanLeftOut,
    adaptFailure: (sqliteFailure, packageFailure) => adaptFailure(statement, sqliteFailure, packageFailure),
  });
};

// inspector is a second sqlite3, which looks at the files while the session goes on.
export const openInspectedSession = async (bench, commandSet) =>
{
  return { ...(await openSession(bench, commandSet)), inspector: bench.startSqlite({ databaseName: ':memory:' }) };
};

// The objects of the main and of the temporary database as sqlite3 has them, as parseObject gives them.
export const loadObjects = async (session) =>
{
  const { rows } = await askSqlite(session, buildObjectsSelect(databases));

  return rows.map(parseObject);
};

const buildSchemaQuery = (database) =>
  `SELECT rowid, type, name, tbl_name, rootpage, sql FROM ${database}.sqlite_schema`;

// The queries that read a database whole: of the schema, and of every table, for which the sqlite3 of the session is
// asked.
export const loadDatabaseQueries = async (session, database) =>
{
  const query = buildSchemaQuery(database);
  const { rows } = await askSqlite(session, query);
  const tables = rows.map(parseSchemaRow).filter(({ type, hasTree }) => type === 'table' && hasTree);

  return [query, ...tables.flatMap((table) => buildTableQueries(database, table))];
};

// The differences in the schema of one database and in the rows of its tables.
export const findDatabaseDifferences = async (session, database) =>
{
  return findDifferences(session, withoutPlans(await loadDatabaseQueries(session, database)));
};

// The differences of the two files by themselves: in their headers, and in what the integrity check finds. No program
// may have changes of its own open.
export const findFileDifferences = async (session) =>
{
  return [...(await findHeaderDifferences(session)), ...(await findDamage({ sqlite: session.inspector }))];
};

// Whether a transaction is open, and every difference of the main and of the temporary database of the two sides, as
// texts. Within a transaction the files hold nothing of it, so they are left out.
export const compareDatabases = async (session) =>
{
  const differences = [];
  const isOpen = await isInTransaction(session);

  for (const database of databases)
  {
    differences.push(...(await findDatabaseDifferences(session, database)));
  }

  if (!isOpen)
  {
    differences.push(...(await findFileDifferences(session)));
  }

  return { isInTransaction: isOpen, differences: differences };
};
