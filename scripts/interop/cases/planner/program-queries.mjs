import { LOG, clauses, createChangeCases, noteBy, queriedTables, takeBack } from '../../planner/change-topics.mjs';

// Queries within the programs of triggers, on both sides: in the condition, in each kind of step, and behind the FROM of
// an UPDATE. The rows of each table are compared behind each change that sets the triggers off.

const source = [
  ...queriedTables,
  'CREATE TABLE goal(a INTEGER PRIMARY KEY, b, c)',
  'INSERT INTO goal VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3), (4, 4, 4)',
];

const TARGET = 'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)';
const FIRST_ROWS = 'INSERT INTO t VALUES (1, 10, 1), (2, 20, 2), (3, 30, 3)';

// What sets the triggers of each event off, by one row, by several, and by none.
const changesOf = {
  INSERT: [
    'INSERT INTO t VALUES (7, 2, 4)',
    'INSERT INTO t VALUES (7, 1, 1), (8, 2, 2), (9, NULL, 9)',
    'INSERT INTO t SELECT a + 10, b / 10, c FROM t',
    'INSERT INTO t SELECT a + 10, b, c FROM t WHERE 0',
  ],
  UPDATE: [
    'UPDATE t SET b = 2 WHERE a = 2',
    'UPDATE t SET b = a, c = c + 1',
    'UPDATE t SET b = NULL, a = a + 10 WHERE a > 1',
    'UPDATE t SET b = x FROM u WHERE x = a',
  ],
  DELETE: ['DELETE FROM t WHERE a = 2', 'DELETE FROM t', 'DELETE FROM t WHERE a IN (SELECT x FROM u)'],
};

// {row} in a condition or a step is what a trigger for an event calls the row by.
const nameRow = (sql, event) => sql.replaceAll('{row}', event === 'DELETE' ? 'old' : 'new');

// Each step in a trigger of its own, which is gone before the next one comes.
const stepTopic = ({ name, steps, event = 'INSERT', time = 'AFTER', condition = '' }) =>
{
  return {
    name: name,
    setup: [...source, TARGET, FIRST_ROWS, LOG],
    tables: ['t', 'goal', 'log'],
    statements: steps.flatMap((step) => [
      `CREATE TRIGGER x ${time} ${event} ON t${condition} BEGIN ${nameRow(step, event)}; END`,
      ...takeBack(changesOf[event]),
      'DROP TRIGGER x',
    ]),
  };
};

const conditions = [
  'EXISTS (SELECT 1 FROM u WHERE x = {row}.b)',
  '{row}.b IN (SELECT x FROM u)',
  '{row}.b NOT IN (SELECT x FROM u WHERE x IS NOT NULL)',
  '({row}.b, {row}.c) IN (SELECT x, x FROM u)',
  '(SELECT count(*) FROM t) > 3',
  '(SELECT n FROM sums WHERE x = {row}.b) = 2 AND {row}.a > 0',
  '{row}.c < (SELECT max(c) FROM t AS other WHERE other.a <> {row}.a)',
  '(WITH w(m) AS (SELECT {row}.b UNION ALL SELECT 5) SELECT sum(m) FROM w) > 6',
];

const noteWhen = (event, time) =>
{
  const values = nameRow('{row}.a, {row}.b, {row}.c', event);

  return conditions.map((condition, i) =>
    noteBy(`when_${i}`, `${time} ${event}`, values, 't', nameRow(condition, event)));
};

const conditionTopics = ['INSERT', 'UPDATE', 'DELETE'].flatMap((event) =>
  ['BEFORE', 'AFTER'].map((time) => ({
    name: `queries in WHEN of a trigger ${time} ${event}`,
    setup: [...source, TARGET, FIRST_ROWS, LOG, ...noteWhen(event, time)],
    tables: ['t', 'log'],
    statements: takeBack(changesOf[event]),
  })));

const insertSteps = [
  'INSERT INTO log(a, b) VALUES ((SELECT max(a) FROM t), (SELECT y FROM u WHERE x = {row}.b))',
  `INSERT INTO log(a, b) VALUES ((SELECT count(*) FROM log), EXISTS (SELECT 1 FROM u WHERE x = {row}.b)),
    ((SELECT count(*) FROM log), {row}.b IN (SELECT x FROM u))`,
  'INSERT INTO log(a, b, c) SELECT x, y, {row}.a FROM u WHERE x = {row}.b ORDER BY y',
  'INSERT INTO log(a, b) SELECT x, (SELECT s FROM sums WHERE sums.x = u.x) FROM u WHERE x <= {row}.b',
  'INSERT INTO log(a, b) SELECT n, s FROM sums WHERE x = {row}.b',
  'INSERT INTO log(a, b) SELECT o.x, sums.n FROM u AS o LEFT JOIN sums ON sums.x = o.x AND o.x = {row}.b',
  'INSERT INTO log(a) SELECT q.m FROM (SELECT max(x) + {row}.a AS m FROM u GROUP BY y) AS q WHERE q.m > 3',
  'INSERT INTO log(a) SELECT {row}.a UNION SELECT x FROM u UNION ALL SELECT {row}.b ORDER BY 1 LIMIT 4',
  'INSERT INTO log(a) SELECT count(*) FROM u WHERE x = {row}.b GROUP BY y HAVING count(*) >= (SELECT 1)',
  'INSERT INTO log(a) SELECT DISTINCT x FROM u WHERE z > {row}.a',
  `INSERT INTO log(a) WITH RECURSIVE r(i) AS (SELECT {row}.b UNION ALL SELECT i + 1 FROM r WHERE i < 5)
    SELECT i FROM r`,
  // The rows of a query over the table itself are gathered first.
  'INSERT INTO log(a) SELECT id FROM log UNION ALL SELECT {row}.a',
  'INSERT INTO goal SELECT a + 10 * {row}.a, b, (SELECT count(*) FROM goal) FROM goal',
  'INSERT OR IGNORE INTO goal SELECT x, y, z FROM u WHERE x IS NOT NULL',
  'INSERT OR REPLACE INTO goal SELECT x, y, (SELECT count(*) FROM goal) FROM u WHERE x IS NOT NULL',
  `INSERT INTO goal SELECT x, y, z FROM u WHERE x = {row}.b
    ON CONFLICT DO UPDATE SET b = (SELECT max(y) FROM u WHERE u.x = excluded.a), c = {row}.a`,
  `INSERT INTO goal VALUES (2, 0, 0) ON CONFLICT(a) DO UPDATE SET b = excluded.b + {row}.a
    WHERE goal.b < (SELECT max(b) FROM goal)`,
  'INSERT INTO goal SELECT * FROM missing',
  'INSERT INTO goal(b) SELECT (SELECT missing FROM u)',
];

const changeSteps = [
  'UPDATE goal SET b = (SELECT y FROM u WHERE x = goal.a) WHERE a <= {row}.b',
  'UPDATE goal SET (b, c) = (SELECT y, z FROM u WHERE x = goal.a AND x = {row}.b)',
  'UPDATE goal SET c = (SELECT sum(c) FROM goal)',
  'UPDATE goal SET b = {row}.a WHERE a IN (SELECT x FROM u)',
  'UPDATE goal SET a = a + (SELECT max(a) FROM goal) WHERE EXISTS (SELECT 1 FROM u WHERE x = goal.a)',
  'UPDATE goal SET b = (SELECT count(*) FROM t WHERE t.a > goal.a)',
  'DELETE FROM goal WHERE a = (SELECT max(x) FROM u WHERE x < {row}.b)',
  'DELETE FROM goal WHERE a IN (SELECT x FROM u) AND b < {row}.a',
  'DELETE FROM goal WHERE NOT EXISTS (SELECT 1 FROM sums WHERE x = goal.a)',
  'DELETE FROM goal WHERE c > (SELECT avg(c) FROM goal)',
  'SELECT x, (SELECT RAISE(IGNORE) FROM sums WHERE sums.x = {row}.b AND n = 2) FROM u',
  "SELECT RAISE(ABORT, 'refused') WHERE {row}.b IN (SELECT x FROM u WHERE z IS NULL)",
  "SELECT (SELECT CASE count(*) WHEN 2 THEN RAISE(FAIL, 'two') END FROM u WHERE x = {row}.b)",
  // A set of the row of the trigger alone, over a table and over an index whose column has the same place.
  'UPDATE goal SET c = 0 WHERE a IN (SELECT {row}.a - 5 FROM goal)',
  'UPDATE goal SET c = 0 WHERE a IN (SELECT {row}.a FROM t)',
  'UPDATE goal SET c = 0 WHERE a IN (SELECT DISTINCT {row}.a FROM u ORDER BY x)',
  'DELETE FROM goal WHERE a NOT IN (SELECT {row}.a FROM goal)',
  "SELECT RAISE(ABORT, 'refused') WHERE 3 IN (SELECT {row}.a FROM goal)",
  "SELECT RAISE(ABORT, 'refused') WHERE 4 IN (SELECT {row}.a FROM u)",
];

const updateFromSteps = [
  'UPDATE goal SET b = y FROM u WHERE x = goal.a',
  'UPDATE goal SET b = y, c = {row}.a FROM u WHERE x = goal.a AND x = {row}.b',
  'UPDATE goal SET a = a + 10 FROM u WHERE x = goal.a',
  'UPDATE goal SET b = other.c FROM goal AS other WHERE other.a = goal.a + 1',
  'UPDATE goal SET b = n, c = s FROM sums WHERE sums.x = goal.a',
  'UPDATE goal SET b = u.y || sums.n FROM u, sums WHERE u.x = goal.a AND sums.x = u.x',
  'UPDATE goal SET b = u.y FROM u LEFT JOIN sums ON sums.x = u.x + {row}.b WHERE u.x = goal.a AND sums.x IS NULL',
  'UPDATE goal SET b = q.m FROM (SELECT x, max(z) + {row}.a AS m FROM u GROUP BY x) AS q WHERE q.x = goal.a',
  'UPDATE goal SET b = column2 FROM (VALUES (1, {row}.b), ({row}.b, 5)) WHERE column1 = goal.a',
  'UPDATE goal SET b = max(y) FROM u WHERE x = goal.a AND x = {row}.b',
  'UPDATE goal SET b = (SELECT max(n) FROM sums WHERE sums.x <= o.x) FROM u AS o WHERE o.x = goal.a',
  'UPDATE t SET c = c + n FROM sums WHERE sums.x = t.a AND t.a <> {row}.a',
];

const topics = [
  ...conditionTopics,
  ...['INSERT', 'UPDATE', 'DELETE'].flatMap((event) => [
    stepTopic({ name: `a query in an INSERT behind ${event}`, steps: insertSteps, event: event }),
    stepTopic({ name: `a query in another step behind ${event}`, steps: changeSteps, event: event }),
    stepTopic({ name: `UPDATE FROM in a step behind ${event}`, steps: updateFromSteps, event: event }),
  ]),
  stepTopic({ name: 'a query in a step before INSERT', steps: changeSteps, time: 'BEFORE' }),
  stepTopic({
    name: 'queries in the condition and the step',
    steps: ['INSERT INTO log(a) SELECT x FROM u WHERE x = {row}.b'],
    condition: ' WHEN new.b IN (SELECT x FROM u WHERE x > 1)',
  }),
  {
    name: 'queries within triggers that set each other off',
    setup: [
      ...source, TARGET, FIRST_ROWS, LOG,
      `CREATE TRIGGER one AFTER INSERT ON t WHEN (SELECT count(*) FROM t) < 12
        BEGIN INSERT INTO goal SELECT max(a) + 1, new.a, (SELECT count(*) FROM t) FROM goal; END`,
      `CREATE TRIGGER two AFTER INSERT ON goal WHEN new.b < (SELECT max(b) FROM t)
        BEGIN INSERT INTO t SELECT max(a) + 1, new.b + 1, (SELECT max(c) FROM goal) FROM t; END`,
      `CREATE TRIGGER three AFTER UPDATE ON goal WHEN EXISTS (SELECT 1 FROM goal WHERE b > 3)
        BEGIN UPDATE goal SET b = b - 1 FROM sums WHERE goal.a >= sums.x AND goal.b > 3; END`,
      noteBy('notes', 'AFTER INSERT', '(SELECT count(*) FROM goal), (SELECT sum(b) FROM goal), new.a'),
    ],
    tables: ['t', 'goal', 'log'],
    statements: ['PRAGMA recursive_triggers = 1', 'PRAGMA recursive_triggers = 0'].flatMap((setting) => [
      setting,
      ...takeBack([
        'INSERT INTO t VALUES (9, 1, 1)', 'INSERT INTO t VALUES (9, 1, 1), (20, 2, 2)', 'UPDATE goal SET b = 5',
      ]),
    ]),
  },
  {
    // What a change of one row writes goes with it where the third fails, by the clause of the statement.
    name: 'a constraint that fails behind queries of a trigger',
    setup: [
      ...source, TARGET, LOG, 'CREATE UNIQUE INDEX by_c ON goal(c)',
      `CREATE TRIGGER x AFTER INSERT ON t BEGIN
        INSERT INTO log(a, b) SELECT new.a, count(*) FROM goal;
        UPDATE goal SET c = (SELECT max(c) FROM goal) + CASE new.a WHEN 3 THEN 0 ELSE 1 END WHERE a = new.a;
        INSERT INTO log(a, b) SELECT new.a, sum(c) FROM goal; END`,
    ],
    tables: ['t', 'goal', 'log'],
    statements: clauses.flatMap((clause) =>
    {
      const insert = `INSERT${clause} INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3), (4, 4, 4)`;

      return ['BEGIN', insert, 'ROLLBACK', insert, 'DELETE FROM t', 'DELETE FROM log', 'UPDATE goal SET c = -a',
        'UPDATE goal SET c = a'];
    }),
  },
  {
    name: 'queries in the triggers of a table WITHOUT ROWID',
    setup: [
      ...source, 'CREATE TABLE t(a, b, c, PRIMARY KEY (b, a)) WITHOUT ROWID', FIRST_ROWS, LOG,
      noteBy('inserted', 'BEFORE INSERT', '(SELECT count(*) FROM t), (SELECT max(y) FROM u WHERE x = new.b), new.a'),
      noteBy('updated', 'AFTER UPDATE', '(SELECT count(*) FROM t WHERE b = old.b), new.b IN (SELECT x FROM u), new.a'),
      `CREATE TRIGGER deleted AFTER DELETE ON t WHEN old.b > (SELECT min(b) FROM t)
        BEGIN UPDATE t SET c = q.n FROM (SELECT count(*) AS n, old.a AS a FROM t) AS q WHERE q.a <> t.a; END`,
    ],
    tables: ['t', 'log'],
    statements: takeBack([...changesOf.INSERT, ...changesOf.UPDATE, ...changesOf.DELETE]),
  },
];

export const plannerProgramQueryCases = createChangeCases(topics);
