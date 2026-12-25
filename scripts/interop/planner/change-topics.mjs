import { createPlannerCases, withOtherPlan } from './sessions.mjs';

// Topics of changes written by hand, each { name, setup, statements }, with the rows of the tables compared behind each
// change. tables names them, t alone where it is left out. columns, or shown by the name of a table, says what is read
// of one. otherPlan says what the package lacks for the plans of sqlite3, where it lacks something.

// Each conflict clause of an INSERT or an UPDATE, and none.
export const clauses = ['', ' OR ABORT', ' OR ROLLBACK', ' OR FAIL', ' OR IGNORE', ' OR REPLACE'];

const readTable = ({ columns = '*', shown = {} }, table) =>
{
  return `SELECT ${shown[table] ?? columns} FROM ${table} NOT INDEXED`;
};

// The statements of a topic, with the rows behind each change. A query shows its rows itself.
const showTables = (topic) =>
{
  const reads = (topic.tables ?? ['t']).map((table) => readTable(topic, table));

  return topic.statements.flatMap((sql) => (sql.startsWith('SELECT') ? [sql] : [sql, ...reads]));
};

export const createChangeCases = (topics) =>
{
  return createPlannerCases(0, topics.map((topic) => ({
    name: topic.name,
    statements: topic.otherPlan === undefined ? showTables(topic) : withOtherPlan(topic.otherPlan, showTables(topic)),
    buildSetup: () => topic.setup,
  })));
};
