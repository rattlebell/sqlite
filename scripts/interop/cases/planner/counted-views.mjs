import { rewrittenTables } from '../../planner/rewritten-tables.mjs';
import { createPlannerCases } from '../../planner/sessions.mjs';

// `SELECT count(*)` over a UNION ALL, which becomes a sum of the counts of its queries.

const setup = [
  ...rewrittenTables,
  'CREATE VIEW v AS SELECT a, b FROM t1 UNION ALL SELECT x, y FROM t2',
  `CREATE VIEW deep AS SELECT a FROM v UNION ALL SELECT p FROM t3
    UNION ALL SELECT * FROM (SELECT k FROM t4 UNION ALL SELECT 1)`,
  'CREATE VIEW apart AS SELECT DISTINCT a FROM t1 UNION ALL SELECT x FROM t2',
  `CREATE VIEW nested AS SELECT (SELECT max(q) FROM (SELECT q FROM t3 UNION SELECT x FROM t2 ORDER BY 1 COLLATE NOCASE))
    FROM t1 UNION ALL SELECT x FROM t2`,
];

const summed = [
  'SELECT count(*) FROM v',
  'SELECT count() FROM v',
  'SELECT COUNT(*) FROM v',
  'SELECT count(*) FROM deep',
  'SELECT count(*) FROM nested',
  // SQLite still takes it for a query that gathers rows.
  'SELECT DISTINCT count(*) FROM v',
  // Each query that has a row for each one of its sources.
  ...['SELECT a FROM t1 JOIN t3 ON 1', 'SELECT a FROM t1, t3', 'SELECT a FROM t1 LEFT JOIN t3',
    'SELECT random() AS r FROM t1', 'SELECT 5', 'SELECT abs(-9223372036854775807 - 1)']
    .map((query) => `SELECT count(*) FROM (${query} UNION ALL SELECT x FROM t2)`),
  'SELECT count(*) FROM (SELECT a FROM t1 UNION ALL SELECT x FROM t2 ORDER BY 1)',
  // Rows of VALUES.
  ...['(1)', '(1), (2), (3)', '(1), (abs(2)), (3)', '(1), (random()), (3)'].flatMap((rows) => [
    `SELECT count(*) FROM (VALUES ${rows})`,
    `SELECT count(*) FROM (VALUES ${rows} UNION ALL SELECT a FROM t1)`,
    `SELECT count(*) FROM (SELECT a FROM t1 UNION ALL VALUES ${rows})`,
  ]),
  'WITH c AS (SELECT a FROM t1) SELECT count(*) FROM (SELECT * FROM c UNION ALL SELECT * FROM c)',
  'WITH c AS (SELECT a FROM t1 UNION ALL SELECT x FROM t2) SELECT count(*) FROM (SELECT * FROM c)',
  // Where the value is wanted.
  'SELECT q, (SELECT count(*) FROM v) FROM t3',
  'SELECT * FROM t3 WHERE q < (SELECT count(*) FROM v)',
  'SELECT * FROM t3 WHERE EXISTS (SELECT count(*) FROM v)',
  'SELECT * FROM t3 WHERE 11 IN (SELECT count(*) FROM v)',
  'SELECT count(*) FROM v UNION ALL SELECT count(*) FROM deep',
  'SELECT count(*) FROM v UNION SELECT count(*) FROM deep',
  'SELECT * FROM (SELECT count(*) AS n FROM v) WHERE n > 5',
  'SELECT * FROM (SELECT count(*) AS n FROM v), t3 WHERE p < n',
  'SELECT max(n) FROM (SELECT count(*) AS n FROM v)',
];

const kept = [
  // It asks for more than the count, or for another one.
  ...['a', '1', '*) + 1, (1', '*), max(a', 'DISTINCT a'].map((value) => `SELECT count(${value}) FROM v`),
  'SELECT +count(*) FROM v',
  'SELECT count(*) FILTER (WHERE a = 5) FROM v',
  'SELECT count(*) OVER () FROM v',
  ...['WHERE a = 5', 'WHERE 1', 'GROUP BY a', 'HAVING 1', 'ORDER BY 1', 'LIMIT 1', 'LIMIT 1 OFFSET 1']
    .map((rest) => `SELECT count(*) FROM v ${rest}`),
  'SELECT q, (SELECT count(*) FROM v LIMIT q - 4) FROM t3',
  'SELECT q, (SELECT count(*) FROM (SELECT a FROM t1 UNION ALL SELECT q FROM t2)) FROM t3',
  // There is no UNION ALL alone behind it.
  'SELECT count(*) FROM v, t1',
  'SELECT count(*) FROM t1',
  'SELECT count(*) FROM (SELECT a FROM t1 UNION SELECT x FROM t2)',
  'SELECT count(*) FROM (SELECT a FROM t1 UNION ALL SELECT x FROM t2 EXCEPT SELECT 1)',
  'WITH c AS (SELECT a FROM t1 UNION ALL SELECT x FROM t2) SELECT count(*) FROM c',
  // A query of it leaves out rows or gathers them.
  'SELECT count(*) FROM apart',
  'SELECT count(*) FROM (SELECT a FROM t1 WHERE a = 5 UNION ALL SELECT x FROM t2)',
  ...['SELECT max(x) FROM t2', 'SELECT x FROM t2 GROUP BY x', 'SELECT DISTINCT x FROM t2',
    'SELECT sum(x) OVER () FROM t2', 'SELECT x FROM t2 LIMIT 3']
    .map((query) => `SELECT count(*) FROM (SELECT a FROM t1 UNION ALL ${query})`),
];

// The sum has one level more for each query, and 1,000 at most. Rows of VALUES that are no constants are a query each.
const highSums = [['', 999], ['ORDER BY 1', 999], ['ORDER BY 1 COLLATE nocase', 998]].flatMap(([order, most]) =>
  [most, most + 1].map((count) =>
    `SELECT count(*) FROM (VALUES ${Array(count).fill('((SELECT 1))').join(', ')} ${order})`));

export const plannerCountedViewCases = createPlannerCases([
  { name: 'counts of a compound as a sum', statements: summed, setup },
  { name: 'counts of a compound as they are', statements: kept, setup },
  { name: 'counts of a compound as a high sum', statements: highSums, setup },
]);
