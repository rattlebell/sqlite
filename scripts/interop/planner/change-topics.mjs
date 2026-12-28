import { createPlannerCases } from './sessions.mjs';
import { conflictActions, COUNTERS } from './sql-parts.mjs';

// Topics of changes written by hand, each { name, setup, statements }, with the rows of the tables compared behind each
// change. tables names them, t alone where it is left out. columns, or shown by the name of a table, says what is read
// of one. isPlanLeftOut is whether the plans are not compared, for a topic that shows changes(), and toComparedPlan
// gives what of them is, as compareStatement has it.

// Each conflict clause of an INSERT or an UPDATE, and none.
export const clauses = ['', ...conflictActions.map((action) => ` OR ${action}`)];

export const LOG = 'CREATE TABLE log(id INTEGER PRIMARY KEY, what, a, b, c)';

// A table u with an index, and a view over it, for the queries within a change of another table.
export const queriedTables = [
  'CREATE TABLE u(x INT, y TEXT, z)',
  "INSERT INTO u VALUES (1, 'one', 10), (2, 'two', 20), (2, 'again', NULL), (4, '4', 40), (NULL, 'none', 50)",
  'CREATE INDEX by_x ON u(x)',
  'CREATE VIEW sums AS SELECT x, count(*) AS n, total(z) AS s FROM u GROUP BY x',
];

// A trigger that notes its name and three values, for each row or for those that fulfill a condition.
export const noteBy = (name, event, values, table = 't', condition = null) =>
{
  return `CREATE TRIGGER ${name} ${event} ON ${table}${condition === null ? '' : ` WHEN ${condition}`} BEGIN
    INSERT INTO log(what, a, b, c) VALUES ('${name}', ${values}); END`;
};

// Each statement behind the others and taken back, so that it finds the rows of the setup.
export const takeBack = (statements) => statements.flatMap((sql) => ['BEGIN', sql, 'ROLLBACK']);

// Each statement with the counters behind it.
export const withCounters = (statements) => statements.flatMap((sql) => [sql, COUNTERS]);

// The setup of a shape { creation, columns, filling }: what makes the table t and its indexes, the columns that an
// INSERT gives, and the rows of them that fill it. base keeps these rows.
export const setUp = ({ creation, columns, filling }) =>
{
  return [
    ...creation,
    `INSERT INTO t(${columns}) VALUES ${filling.join(', ')}`,
    `CREATE TABLE base AS SELECT ${columns} FROM t`,
  ];
};

// Gives the table of a shape its first rows again, so that the next statement finds it as the one before.
export const restore = ({ columns }) =>
{
  return ['DELETE FROM t', `INSERT INTO t(${columns}) SELECT * FROM base`];
};

const readTable = ({ columns = '*', shown = {} }, table) =>
{
  return `SELECT ${shown[table] ?? columns} FROM ${table}`;
};

// The statements of a topic, with the rows behind each change. A query shows its rows itself.
const showTables = (topic) =>
{
  const reads = (topic.tables ?? ['t']).map((table) => readTable(topic, table));

  return topic.statements.flatMap((sql) => (sql.startsWith('SELECT') ? [sql] : [sql, ...reads]));
};

export const createChangeCases = (topics) =>
{
  return createPlannerCases(topics.map((topic) =>
  {
    const { name, setup, isPlanLeftOut, toComparedPlan } = topic;
    const statements = showTables(topic).map((sql) => ({ sql, isPlanLeftOut, toComparedPlan }));

    return { name, setup, statements };
  }));
};
