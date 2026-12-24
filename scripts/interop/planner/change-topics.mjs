import { createPlannerCases } from './sessions.mjs';

// Topics of changes written by hand, each { name, setup, statements }, with the rows of the tables compared behind each
// change. tables names them, t alone where it is left out. columns, or shown by the name of a table, says what is read
// of one. isPlanLeftOut is that of compareStatement, for a topic that shows changes().

// Each conflict clause of an INSERT or an UPDATE, and none.
export const clauses = ['', ' OR ABORT', ' OR ROLLBACK', ' OR FAIL', ' OR IGNORE', ' OR REPLACE'];

const readTable = ({ columns = '*', shown = {} }, table) =>
{
  return `SELECT ${shown[table] ?? columns} FROM ${table}`;
};

// The statements of a topic, with the rows behind each change. A query shows its rows itself.
const showTables = (topic) =>
{
  const reads = (topic.tables ?? ['t']).map((table) => readTable(topic, table));
  const statements = topic.statements.flatMap((sql) => (sql.startsWith('SELECT') ? [sql] : [sql, ...reads]));

  return statements.map((sql) => ({ sql: sql, isPlanLeftOut: topic.isPlanLeftOut }));
};

export const createChangeCases = (topics) =>
{
  return createPlannerCases(0, topics.map((topic) => ({
    name: topic.name,
    statements: showTables(topic),
    buildSetup: () => topic.setup,
  })));
};
