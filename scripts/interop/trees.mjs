import { toOrderSql, toWordsSql } from './values.mjs';

// A tree is { name, table, type, kind, columns, sql }: what sqlite_schema says of it, kind for the kind of its pages,
// table or index, and the columns of its records. One of keys has order besides, for the commands of the test program,
// and sqlOrder, which is the same in SQL.

const createTable = (name, columns) =>
{
  return {
    name: name,
    table: name,
    type: 'table',
    kind: 'table',
    columns: columns,
    sql: `CREATE TABLE ${name}(${columns.join(', ')})`,
  };
};

export const createIndex = (name, table, columns, order) =>
{
  const sqlTerms = toOrderSql(order, columns);

  return {
    name: name,
    table: table,
    type: 'index',
    kind: 'index',
    columns: [...columns, 'rowid'],
    sql: `CREATE INDEX ${name} ON ${table}(${sqlTerms})`,
    order: `${order},binary:asc`,
    sqlOrder: `${sqlTerms}, rowid`,
  };
};

export const itemTable = createTable('item', ['a', 'b', 'c']);

export const itemIndexes = [
  createIndex('item_pair', 'item', ['a', 'b'], 'binary:asc,binary:desc'),
  createIndex('item_nocase', 'item', ['c'], 'nocase:asc'),
  createIndex('item_rtrim', 'item', ['c'], 'rtrim:asc'),
];

export const keyedTable = {
  name: 'keyed',
  table: 'keyed',
  type: 'table',
  kind: 'index',
  columns: ['k', 'v'],
  sql: 'CREATE TABLE keyed(k PRIMARY KEY, v) WITHOUT ROWID',
  order: 'binary:asc',
  sqlOrder: 'k',
};

export const lastingTrees = [itemTable, ...itemIndexes, keyedTable];

export const schemaTree = createTable('sqlite_schema', ['type', 'name', 'tbl_name', 'rootpage', 'sql']);

export const createExtraTable = (number) =>
{
  return createTable(`extra_${number}`, ['a']);
};

// One line for each entry of the tree in its order, as the command rows of the test program describes it.
export const toEntriesSql = (tree) =>
{
  const values = toWordsSql(tree.columns);

  if (tree.kind === 'table')
  {
    return `SELECT rowid || '=' || ${values} FROM ${tree.name} ORDER BY rowid;`;
  }

  const source = tree.type === 'index' ? `${tree.table} INDEXED BY ${tree.name}` : tree.name;

  return `SELECT ${values} FROM ${source} ORDER BY ${tree.sqlOrder};`;
};
