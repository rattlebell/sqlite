import assert from 'node:assert/strict';

import { askForValue, expectAnswer } from './bench.mjs';
import { itemIndexes, itemTable, keyedTable } from './trees.mjs';
import { decodeText, encodeText, toSqlLiteral } from './values.mjs';

// A store applies a batch in one transaction, through sqlite3 or through the trees, which leaves the same rows. The
// trees change in the order in which the program of each statement changes them, so that both take the same pages.

const operationsToSql = {
  createTree: ({ tree }) => `${tree.sql};`,
  dropTree: ({ tree }) => `DROP ${tree.type.toUpperCase()} ${tree.name};`,
  clearTable: ({ table }) => `DELETE FROM ${table.name};`,
  putRow: ({ table, rowid, values }) =>
    `REPLACE INTO ${table.name}(rowid, ${table.columns.join(', ')}) ` +
    `VALUES (${rowid}, ${values.map(toSqlLiteral).join(', ')});`,
  takeRow: ({ table, rowid }) => `DELETE FROM ${table.name} WHERE rowid = ${rowid};`,
  // REPLACE would delete the row before it inserts the new one, which an update puts in its place.
  putKeyed: ({ key, value }) =>
    `INSERT INTO ${keyedTable.name} VALUES (${toSqlLiteral(key)}, ${toSqlLiteral(value)}) ` +
    'ON CONFLICT DO UPDATE SET v = excluded.v;',
  takeKeyed: ({ key }) => `DELETE FROM ${keyedTable.name} WHERE k = ${toSqlLiteral(key)};`,
  vacuum: ({ pageCount }) => `PRAGMA incremental_vacuum(${pageCount});`,
};

export const createSqliteStore = (sqlite) =>
{
  return {
    applyBatch: async (operations) =>
    {
      const statements = operations.map((operation) => operationsToSql[operation.type](operation));
      const answer = await sqlite.ask(['BEGIN;', ...statements, 'COMMIT;'].join(' '));
      // PRAGMA incremental_vacuum prints an empty line for each page it gives back.
      assert.equal(answer.trim(), '', 'the answer of sqlite3 to a batch');
    },
  };
};

// The rows of the first tree by the name of the tree each stands for. The trees need a transaction.
export const loadSchema = async (trees, encoding) =>
{
  const rows = (await askForValue(trees, 'rows table 1')).split(';').filter((row) => row !== '');

  return new Map(
    rows.map((row) =>
    {
      const [rowid, words] = row.split('=');
      const [type, name, table, root, sql] = words.split(',');
      const entry = { rowid: Number(rowid), type: type, name: name, table: table, root: root.slice(2), sql: sql };

      return [decodeText(name, encoding), entry];
    }),
  );
};

export const createTreesStore = (trees, encoding) =>
{
  const saveSchemaEntry = async (entry) =>
  {
    const values = [entry.type, entry.name, entry.table, `i:${entry.root}`, entry.sql].join(',');
    await expectAnswer(trees, `insert_row 1 ${entry.rowid} ${values}`, 'ok');
  };

  // Only the table item has indexes, of which the last one made comes first. command is insert_key or delete_key.
  const changeIndexes = async (schema, command, operation, values) =>
  {
    for (const index of operation.table === itemTable && values !== null ? itemIndexes.toReversed() : [])
    {
      const key = index.columns.map((column) =>
        column === 'rowid' ? `i:${operation.rowid}` : values[itemTable.columns.indexOf(column)],
      );
      await expectAnswer(trees, `${command} ${schema.get(index.name).root} ${index.order} ${key.join(',')}`, 'ok');
    }
  };

  const operationsToCalls = {
    // keys holds the words of each key in the order of the index, for one over rows that are there already.
    createTree: async (schema, { tree, keys = [] }) =>
    {
      const [type, name, table, sql] = [tree.type, tree.name, tree.table, tree.sql].map((text) =>
        encodeText(text, encoding),
      );
      const rowid = Math.max(0, ...Array.from(schema.values(), (entry) => entry.rowid)) + 1;
      const root = await askForValue(trees, `create ${tree.kind}`);
      const entry = { rowid: rowid, type: type, name: name, table: table, root: root, sql: sql };
      schema.set(tree.name, entry);

      // The row of a table is there from the start of its statement on, and gets its values at the end.
      if (tree.type === 'table')
      {
        await expectAnswer(trees, `insert_row 1 ${rowid} null,null,null,null,null`, 'ok');
      }

      await saveSchemaEntry(entry);

      if (keys.length > 0)
      {
        await expectAnswer(trees, `fill_index ${root} ${tree.order} ${keys.join(';')}`, 'ok');
      }
    },

    dropTree: async (schema, { tree }) =>
    {
      const { rowid, root } = schema.get(tree.name);
      schema.delete(tree.name);
      await expectAnswer(trees, `delete_row 1 ${rowid}`, 'ok');
      const movedRoot = await askForValue(trees, `drop ${root}`);

      // The root of another tree moved into the gap, so its row in the schema follows.
      if (movedRoot !== '')
      {
        const [from, to] = movedRoot.split(' ');
        const entry = [...schema.values()].find((other) => other.root === from);
        entry.root = to;
        await saveSchemaEntry(entry);
      }
    },

    clearTable: (schema, { table }) => askForValue(trees, `clear ${schema.get(table.name).root}`),

    putRow: async (schema, operation) =>
    {
      const { table, rowid, values, previousValues } = operation;
      await changeIndexes(schema, 'delete_key', operation, previousValues);
      await changeIndexes(schema, 'insert_key', operation, values);
      await expectAnswer(trees, `insert_row ${schema.get(table.name).root} ${rowid} ${values.join(',')}`, 'ok');
    },

    takeRow: async (schema, operation) =>
    {
      await changeIndexes(schema, 'delete_key', operation, operation.previousValues);
      await expectAnswer(trees, `delete_row ${schema.get(operation.table.name).root} ${operation.rowid}`, 'ok');
    },

    putKeyed: (schema, { key, value }) =>
      expectAnswer(
        trees,
        `insert_key ${schema.get(keyedTable.name).root} ${keyedTable.order} ${key},${value}`,
        'ok',
      ),

    takeKeyed: (schema, { key }) =>
      expectAnswer(trees, `delete_key ${schema.get(keyedTable.name).root} ${keyedTable.order} ${key}`, 'ok'),

    vacuum: (schema, { pageCount }) => askForValue(trees, `vacuum ${pageCount}`),
  };

  return {
    // round counts the batches of the database from 0, whichever store applies them. The batch is applied, rolled back,
    // and applied once more, so a rollback that leaves something behind shows too.
    applyBatch: async (operations, round) =>
    {
      // sqlite3 reads the schema again where the cookie is not the one it knows. It counts the cookie up by one for
      // each change of the schema, so a thousand more is always new.
      const schemaCookie = 1000 * (round + 1);

      for (const ending of ['rollback', 'commit'])
      {
        await expectAnswer(trees, 'begin reserved', 'ok');
        const schema = await loadSchema(trees, encoding);

        for (const operation of operations)
        {
          await operationsToCalls[operation.type](schema, operation);
        }

        await expectAnswer(trees, `set schema_cookie ${schemaCookie}`, 'ok');
        await expectAnswer(trees, ending, 'ok');
        await expectAnswer(trees, 'end', 'ok');
      }
    },
  };
};
