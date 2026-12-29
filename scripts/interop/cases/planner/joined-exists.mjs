import { createChangeCases, takeBack } from '../../planner/change-topics.mjs';
import { rewrittenTables } from '../../planner/rewritten-tables.mjs';
import { createPlannerCases } from '../../planner/sessions.mjs';

// EXISTS in WHERE, whose source joins those of the query around it.

const setup = [
  ...rewrittenTables,
  'CREATE VIEW known AS SELECT a, b FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = a)',
];

const hasX = 'EXISTS (SELECT 1 FROM t2 WHERE x = a)';

const joined = [
  // Each way to the rows of the source.
  ...['x = a', "x = a AND y <> '5'", 'x = 5', 'x = 99', 'w = b', 'z = c', 'z > c', 'x = a OR z = c',
    "(x = a OR y = b) AND w <> 'a'", 'x = (SELECT max(q) FROM t3 WHERE q <= a)']
    .map((condition) => `SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE ${condition})`),
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t2)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t3 WHERE p = a)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t3 WHERE p IN (a, c))',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t3 WHERE q IN (a, c) AND r > 1)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t4 WHERE k = b)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t4 WHERE v = a)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t2 INDEXED BY t2y WHERE y = b)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t2 NOT INDEXED WHERE x = a)',
  "SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM json_each('[5, 39]') WHERE value = a)",
  "SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM json_each('[' || a || ', 1]') WHERE value = c)",
  // Beside other conditions, sources, and joins.
  `SELECT * FROM t1 WHERE a = 5 AND ${hasX}`,
  `SELECT * FROM t1, t3 WHERE ${hasX} AND q = a`,
  'SELECT * FROM t1, t3 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = a AND z = q)',
  `SELECT * FROM t1, t3 WHERE ${hasX} AND EXISTS (SELECT 1 FROM t4 WHERE v = q)`,
  'SELECT * FROM t1, t3 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = 5) AND a = p',
  `SELECT * FROM t1 LEFT JOIN t3 ON q = a WHERE ${hasX}`,
  'SELECT * FROM t1 LEFT JOIN t3 ON q = a WHERE EXISTS (SELECT 1 FROM t2 WHERE x = q)',
  'SELECT * FROM t1 RIGHT JOIN t3 ON q = a WHERE EXISTS (SELECT 1 FROM t2 WHERE x = q)',
  'SELECT * FROM t1 FULL JOIN t3 ON q = a WHERE EXISTS (SELECT 1 FROM t2 WHERE x = q OR x = a)',
  `SELECT * FROM t1 CROSS JOIN t3 WHERE ${hasX}`,
  'SELECT * FROM t1 AS t2 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = t2.x)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t1 AS i WHERE i.a = t1.c)',
  // What the query around does with its rows, of which each one still comes once.
  `SELECT * FROM t1 WHERE ${hasX} LIMIT 2`,
  `SELECT count(*) FROM t1 WHERE ${hasX}`,
  'SELECT count(*) WHERE EXISTS (SELECT 1 FROM t2 WHERE x = 5)',
  `SELECT max(a) FROM t1 WHERE ${hasX}`,
  'SELECT min(a) FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE y = b)',
  `SELECT DISTINCT a FROM t1 WHERE ${hasX}`,
  'SELECT DISTINCT a FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE x > a)',
  `SELECT a, count(*) FROM t1 WHERE ${hasX} GROUP BY a`,
  `SELECT a FROM t1 WHERE ${hasX} ORDER BY a`,
  'SELECT a FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE z = c) ORDER BY b DESC',
  `SELECT sum(a) OVER (ORDER BY b) FROM t1 WHERE ${hasX}`,
  ...['UNION ALL', 'UNION'].flatMap((operator) => ['', 'LIMIT 9 OFFSET 1', 'ORDER BY 1 LIMIT 9 OFFSET 1']
    .map((rest) => `SELECT a FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE z = c)
      ${operator} SELECT q FROM t3 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = q) ${rest}`)),
  // A UNION ALL that goes up: SQLite takes the LIMIT away from the halves of a merge, but from no query of a sequence.
  ...['', 'LIMIT 5', 'LIMIT 5 OFFSET 1', 'ORDER BY 1 LIMIT 5', 'ORDER BY 1 LIMIT 5 OFFSET 1'].flatMap((rest) => [
    `SELECT f FROM (SELECT a AS f FROM t1 WHERE ${hasX} UNION ALL SELECT x FROM t2) ${rest}`,
    `SELECT f FROM (SELECT a AS f FROM t1 WHERE ${hasX} UNION ALL SELECT x FROM t2 UNION ALL
      SELECT q FROM t3 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = q)) ${rest}`,
    `SELECT f FROM (SELECT a AS f FROM t1 UNION ALL SELECT x FROM t2)
      WHERE EXISTS (SELECT 1 FROM t3 WHERE q = f) ${rest}`,
    `SELECT p FROM t3 WHERE q IN (SELECT f FROM (SELECT a AS f FROM t1 WHERE ${hasX}
      UNION ALL SELECT x FROM t2) ${rest})`,
  ]),
  // Neither do the queries that read their own common table have its LIMIT, nor those that give its first rows.
  ...['', 'LIMIT 5', 'LIMIT 5 OFFSET 1', 'ORDER BY 1 LIMIT 5', 'ORDER BY 1 LIMIT 5 OFFSET 1'].flatMap((rest) => [
    `WITH c(n) AS (SELECT 4 UNION ALL SELECT n + 1 FROM c WHERE n < 9 AND EXISTS (SELECT 1 FROM t2 WHERE x > n)
      ${rest}) SELECT * FROM c`,
    `WITH c(n) AS (SELECT 5 UNION SELECT n + 1 FROM c WHERE EXISTS (SELECT 1 FROM t2 WHERE x = n)
      UNION SELECT n + 34 FROM c WHERE EXISTS (SELECT 1 FROM t3 WHERE q = n) ${rest}) SELECT * FROM c`,
    `WITH c(n) AS (SELECT a FROM t1 WHERE ${hasX} UNION ALL SELECT q FROM t3
      WHERE EXISTS (SELECT 1 FROM t2 WHERE x = q) UNION ALL SELECT n + 1 FROM c WHERE n < 9 ${rest}) SELECT * FROM c`,
    `WITH c(n) AS (SELECT 5 UNION ALL SELECT n + 1 FROM c, known WHERE a = n ${rest}) SELECT * FROM c`,
  ]),
  // Behind FROM, where the condition that stands for the EXISTS goes in with the others.
  `SELECT * FROM (SELECT DISTINCT a FROM (SELECT * FROM t1 LIMIT 9)) WHERE a = 5 AND ${hasX}`,
  `SELECT * FROM (SELECT DISTINCT a FROM (SELECT * FROM t1 LIMIT 9)) WHERE ${hasX}`,
  'SELECT * FROM (SELECT DISTINCT a FROM (SELECT * FROM t1 LIMIT 9)) WHERE a = 5 AND true',
  `SELECT * FROM (SELECT a, count(*) FROM (SELECT * FROM t1 LIMIT 9) GROUP BY a) WHERE a = 5 AND ${hasX}`,
  // Views and queries around.
  'SELECT * FROM known',
  'SELECT * FROM known WHERE a = 5',
  'SELECT * FROM known, t3 WHERE q = a',
  `SELECT * FROM (SELECT * FROM t1 WHERE ${hasX} LIMIT 9)`,
  `SELECT * FROM (SELECT * FROM t1 WHERE ${hasX} LIMIT 9) LIMIT 2 OFFSET 1`,
  'SELECT * FROM (SELECT * FROM t1 LIMIT 9 OFFSET 1) AS s WHERE EXISTS (SELECT 1 FROM t2 WHERE x = s.a)',
  'SELECT a, (SELECT count(*) FROM t2 WHERE x = a AND EXISTS (SELECT 1 FROM t3 WHERE q = a AND p <> x)) FROM t1',
  'SELECT * FROM t1 WHERE a IN (SELECT q FROM t3 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = q))',
  'SELECT * FROM t1 WHERE a IN (SELECT q FROM t3 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = q AND z = c))',
  // One in another one stays, since SQLite looks for them once.
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = a AND EXISTS (SELECT 1 FROM t3 WHERE q = x))',
  `SELECT * FROM t1 WHERE a = 39 AND EXISTS (SELECT 1 FROM t2 WHERE x = a AND
    EXISTS (SELECT 1 FROM t3 WHERE q = a))`,
  // What it computes makes nothing of whether there is a row.
  'SELECT * FROM t1 WHERE EXISTS (SELECT DISTINCT x FROM t2 WHERE x = a ORDER BY y)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT sum(x) OVER () FROM t2 WHERE x = a)',
];

const kept = [
  // It is no condition by itself, or one of an ON.
  `SELECT * FROM t1 WHERE NOT ${hasX}`,
  `SELECT * FROM t1 WHERE ${hasX} OR a = 6`,
  `SELECT * FROM t1 WHERE (${hasX}) = 1`,
  `SELECT * FROM t1 WHERE +${hasX}`,
  `SELECT * FROM t1 WHERE likely(${hasX})`,
  `SELECT * FROM t1 LEFT JOIN t3 ON q = a AND ${hasX}`,
  `SELECT * FROM t1 JOIN t3 ON q = a AND ${hasX}`,
  // The query around passes over rows.
  `SELECT * FROM t1 WHERE ${hasX} LIMIT 2 OFFSET 1`,
  // Its query has not one table, or more to do than to go over that.
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = a LIMIT 1)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = a LIMIT 0)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t2, t3 WHERE x = a AND q = x)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM (SELECT x FROM t2 LIMIT 9) WHERE x = a)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM (SELECT x FROM t2) WHERE x = a)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT count(*) FROM t2 WHERE x = a)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT x FROM t2 WHERE x = a GROUP BY x)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT x FROM t2 WHERE x = a UNION SELECT q FROM t3 WHERE q = a)',
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 WHERE a = 5)',
  'SELECT * FROM t1 WHERE EXISTS (VALUES (1))',
  // There is nothing around it to join.
  'SELECT 1 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = 5)',
];

// A view that holds an EXISTS, or a constant for a column, goes up into a join before a RIGHT or a FULL JOIN. WHERE can
// make an inner join of that one again.
const beforeRightJoin = [
  'SELECT * FROM (SELECT s11.r FROM known JOIN t2 s10 RIGHT JOIN t3 s11 WHERE s10.w LIMIT 9)',
  ...['RIGHT JOIN', 'FULL JOIN'].flatMap((join) => [
    `SELECT * FROM known JOIN t2 AS o ${join} t3 AS s WHERE o.w`,
    `SELECT * FROM known JOIN t2 AS o ON o.x = known.a ${join} t3 AS s ON s.q = o.x WHERE o.w = 'a'`,
    ...['a > 1', 'q > 1', 'x > 1'].flatMap((condition) => [
      `SELECT * FROM known ${join} t3 ON q = a RIGHT JOIN t2 ON x = q WHERE ${condition}`,
      `SELECT * FROM known LEFT JOIN t3 ON q = a ${join} t2 ON x = q WHERE ${condition}`,
      `SELECT * FROM t3 JOIN known ON q = a ${join} t2 ON x = q WHERE ${condition}`,
    ]),
    `SELECT * FROM fives JOIN t3 ON q = c ${join} t2 ON y = a WHERE b = '5'`,
    `SELECT * FROM fives JOIN grouped ON grouped.q = a ${join} t2 ON x = a WHERE b > '0'`,
    `SELECT * FROM (SELECT a AS x, b FROM known) AS k JOIN (SELECT q AS x, r FROM t3) AS m USING (x)
      ${join} t2 USING (x) WHERE b > '0'`,
  ]),
];

const setupBeforeJoins = [
  ...setup,
  'CREATE VIEW fives AS SELECT a, b, c FROM t1 WHERE a = 5',
  'CREATE VIEW grouped AS SELECT q, count(*) AS n FROM t3 GROUP BY q',
];

// A join has 64 sources at most, and what does not fit stays an EXISTS.
const manySources = [60, 63, 64].map((count) =>
{
  const sources = Array.from({ length: count }, (_, i) => `t3 AS s${i}`).join(', ');
  const isOne = Array.from({ length: count }, (_, i) => `s${i}.p = 5`).join(' AND ');

  return `SELECT count(*) FROM ${sources} WHERE ${isOne} AND EXISTS (SELECT 1 FROM t2 WHERE x = s0.q)
    AND EXISTS (SELECT 1 FROM t2 WHERE x = s1.q)`;
});

// Each condition that comes out of an EXISTS puts an AND above all others, which have 1,000 levels at most together. The
// binder already counts that of one EXISTS to those around it, so that the limit shows with several ones alone.
const highConditions = [1, 2, 3].flatMap((count) => [993, 994, 995, 996, 997].flatMap((height) =>
  ['', ' WHERE y'].map((condition) =>
    `SELECT * FROM t1 WHERE a${' + 1'.repeat(height)}${` AND EXISTS (SELECT 1 FROM t2${condition})`.repeat(count)}`)));

const changes = [
  'INSERT INTO t4 SELECT a, b FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = a AND a > 39) GROUP BY a',
  `UPDATE t3 SET r = b FROM t1 WHERE a = q AND ${hasX}`,
  'UPDATE t3 SET r = 1 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = q)',
  'DELETE FROM t3 WHERE EXISTS (SELECT 1 FROM t2 WHERE x = q)',
];

export const plannerJoinedExistsCases = [
  ...createPlannerCases([
    { name: 'EXISTS that joins', statements: joined, setup },
    { name: 'EXISTS that stays a query', statements: kept, setup },
    { name: 'EXISTS that joins before a RIGHT JOIN', statements: beforeRightJoin, setup: setupBeforeJoins },
    { name: 'EXISTS beside as many sources as a join has', statements: manySources, setup },
    { name: 'EXISTS that joins beside a high condition', statements: highConditions, setup },
  ]),
  ...createChangeCases([
    { name: 'EXISTS that joins in a change', statements: takeBack(changes), setup, tables: ['t3', 't4'] },
  ]),
];
