import assert from 'node:assert/strict';

import { expectAnswer } from './bench.mjs';
import { itemIndexes, itemTable, keyedTable } from './trees.mjs';
import { decodeText, encodeText, toSqlLiteral } from './values.mjs';

// A store applies a batch in one transaction, through sqlite3 or through the trees, which leaves the same rows.

const operationsToSql = {
  createTree: ({ tree }) => `${tree.sql};`,
  dropTable: ({ table }) => `DROP TABLE ${table.name};`,
  clearTable: ({ table }) => `DELETE FROM ${table.name};`,
  putRow: ({ table, rowid, values }) =>
    `REPLACE INTO ${table.name}(rowid, ${table.columns.join(', ')}) ` +
    `VALUES (${rowid}, ${values.map(toSqlLiteral).join(', ')});`,
  takeRow: ({ table, rowid }) => `DELETE FROM ${table.name} WHERE rowid = ${rowid};`,
  putKeyed: ({ key, value }) =>
    `REPLACE INTO ${keyedTable.name} VALUES (${toSqlLiteral(key)}, ${toSqlLiteral(value)});`,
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

// The value of an answer that is ok, which may be empty.
const askForValue = async (trees, command) =>
{
  const answer = await trees.ask(command);
  assert.match(answer, /^ok(?: |$)/u, `the answer of ${trees.name} to "${command}"`);

  return answer.slice('ok '.length);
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

  // Only the table item has indexes. command is insert_key or delete_key.
  const changeIndexes = async (schema, command, operation, values) =>
  {
    for (const index of operation.table === itemTable && values !== null ? itemIndexes : [])
    {
      const key = index.columns.map((column) =>
        column === 'rowid' ? `i:${operation.rowid}` : values[itemTable.columns.indexOf(column)],
      );
      await expectAnswer(trees, `${command} ${schema.get(index.name).root} ${index.order} ${key.join(',')}`, 'ok');
    }
  };

  const operationsToCalls = {
    createTree: async (schema, { tree }) =>
    {
      const [type, name, table, sql] = [tree.type, tree.name, tree.table, tree.sql].map((text) =>
        encodeText(text, encoding),
      );
      const rowid = Math.max(0, ...Array.from(schema.values(), (entry) => entry.rowid)) + 1;
      const root = await askForValue(trees, `create ${tree.kind}`);
      const entry = { rowid: rowid, type: type, name: name, table: table, root: root, sql: sql };
      schema.set(tree.name, entry);
      await saveSchemaEntry(entry);
    },

    dropTable: async (schema, { table }) =>
    {
      const { rowid, root } = schema.get(table.name);
      schema.delete(table.name);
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
      await expectAnswer(trees, `insert_row ${schema.get(table.name).root} ${rowid} ${values.join(',')}`, 'ok');
      await changeIndexes(schema, 'insert_key', operation, values);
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
    // sqlite3 reads the schema again where schemaCookie is not the one it knows. The batch is applied, rolled back, and
    // applied once more, so a rollback that leaves something behind shows too.
    applyBatch: async (operations, schemaCookie) =>
    {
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
