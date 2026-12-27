import { createPlannerCases } from '../../planner/sessions.mjs';
import { buildNumbers, FAILING } from '../../planner/sql-parts.mjs';

// The rows and the plans of views and of common tables, whose rows a statement can read at several places: whether they
// come one at a time or stand in a table, and which of the reads fills it.

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT COLLATE NOCASE)',
  `${buildNumbers(12)} INSERT INTO t SELECT i, i % 5, char(65 + i % 4 + i % 2 * 32) FROM n`,
  "INSERT INTO t VALUES (20, NULL, 'b'), (21, 3, NULL)",
  'CREATE INDEX t_b ON t(b)',
  'CREATE TABLE i(k INT, x INT, n INT NOT NULL)',
  'INSERT INTO i VALUES (1, 5, 0), (1, 5, 1), (2, NULL, 2), (2, 4, 3), (3, 1, 4), (NULL, 2, 5)',
  'CREATE INDEX i_k ON i(k, x)',
  'CREATE INDEX i_p ON i((n = 1 OR 2 < n))',
  'CREATE VIEW v AS SELECT a, b FROM t LIMIT 3',
  'CREATE VIEW plain AS SELECT * FROM t',
  'CREATE VIEW grouped(p, q) AS SELECT a, count(*) FROM v GROUP BY a',
  // A common table of a view that stands twice behind one FROM is two of them, since SQLite numbers its queries anew.
  `CREATE VIEW repeated AS WITH c AS NOT MATERIALIZED (SELECT a, b FROM t LIMIT 3)
    SELECT x.a, y.b FROM c AS x, c AS y`,
  'CREATE VIEW shared AS WITH c AS (SELECT a, b FROM t LIMIT 3) SELECT x.a, (SELECT count(*) FROM c) AS n FROM c AS x',
  'CREATE VIEW compared AS SELECT a FROM t WHERE (a, b) = (WITH q AS (SELECT k, x FROM i) SELECT * FROM q)',
];

const views = [
  'SELECT * FROM v',
  'SELECT * FROM plain',
  'SELECT b, count(*) FROM plain WHERE a > 2 GROUP BY b',
  'SELECT * FROM grouped',
  'SELECT * FROM grouped AS x, grouped AS y',
  'SELECT * FROM grouped AS x JOIN v ON x.p = v.a',
  'SELECT * FROM repeated',
  'SELECT * FROM shared',
  'SELECT * FROM shared AS x, shared AS y',
  'SELECT * FROM compared',
  'SELECT * FROM v AS x, v AS y WHERE x.a = y.b',
  'SELECT * FROM v AS x, t, V AS y WHERE x.a = t.b AND y.a = x.a',
  'SELECT * FROM v AS x, v AS y, v AS z WHERE x.a = y.b AND y.a = z.a',
  'SELECT * FROM main.v AS x, v AS y WHERE x.a = y.a',
  'SELECT * FROM v AS x LEFT JOIN v AS y ON x.a < y.a',
  'SELECT * FROM v AS x FULL JOIN v AS y ON x.a = y.b',
  'SELECT * FROM v AS x, (SELECT * FROM v) AS y',
  'SELECT * FROM v WHERE a IN (SELECT a FROM v)',
  'SELECT * FROM t WHERE a IN v',
  'SELECT count(*) FROM v',
  'SELECT max(a) FROM v',
  'SELECT * FROM v ORDER BY b',
  'SELECT p FROM grouped ORDER BY p',
  'SELECT a, (SELECT count(*) FROM plain AS q WHERE q.b = t.b) FROM t',
  `SELECT * FROM (SELECT *, ${FAILING} AS f FROM v) WHERE 0`,
];

const commonTables = [
  'WITH c(x, y) AS (SELECT a, b FROM t LIMIT 3) SELECT * FROM c JOIN i ON i.k = c.x',
  'WITH c AS (SELECT a, b FROM t LIMIT 3) SELECT x.a, y.b FROM c AS x, c AS y',
  'WITH c AS NOT MATERIALIZED (SELECT a, b FROM t LIMIT 3) SELECT x.a, y.b FROM c AS x, c AS y',
  'WITH c AS NOT MATERIALIZED (SELECT a, b FROM t LIMIT 3) SELECT x.a, (SELECT count(*) FROM c) FROM c AS x',
  'WITH c AS MATERIALIZED (SELECT a, b FROM t LIMIT 3) SELECT a FROM c',
  'WITH c AS MATERIALIZED (SELECT a FROM t ORDER BY b) SELECT * FROM c',
  'WITH c(x, y) AS MATERIALIZED (SELECT a, b FROM t LIMIT 3) SELECT * FROM i JOIN c AS d ON i.k = d.x',
  'WITH c AS (SELECT a, b FROM t LIMIT 3), d AS (SELECT a FROM c LIMIT 2) SELECT * FROM d, c',
  'WITH c AS (SELECT a, b FROM t LIMIT 3), d AS (SELECT a FROM c LIMIT 2) SELECT * FROM d',
  // Each use of the outer table brings the inner one along, and those are one table where both go up.
  ...['c AS p JOIN c AS q ON p.b = q.a', 'c AS p LEFT JOIN c AS q ON p.b = q.a',
    '(SELECT b FROM c) AS p JOIN c AS q ON 1', '(SELECT x FROM c LIMIT 2) AS p JOIN c AS q ON 1'].map((from) =>
    `WITH c AS (WITH inner(x) AS (SELECT k FROM i LIMIT 2) SELECT a, b, x FROM t JOIN inner) SELECT * FROM ${from}`),
  'WITH c AS (SELECT a FROM t), d AS (SELECT * FROM c) SELECT (SELECT count(*) FROM d), (SELECT count(*) FROM d)',
  `WITH c AS (SELECT a FROM t LIMIT 3), d AS (SELECT * FROM c), e AS (SELECT * FROM d)
    SELECT * FROM e WHERE a IN (SELECT a FROM e)`,
  'WITH c AS (SELECT a FROM t LIMIT 3) SELECT x.a, y.a FROM c x LEFT JOIN c y ON x.a < y.a',
  'WITH c AS (SELECT a FROM t LIMIT 3) SELECT x.a, y.a FROM c x FULL JOIN c y ON x.a < y.a',
  'WITH c AS (SELECT a FROM t LIMIT 3) SELECT s.a, t.b FROM t, (SELECT a FROM c LIMIT 2) AS s',
  'WITH c AS (SELECT a FROM t LIMIT 3) SELECT a, (SELECT count(*) FROM c WHERE c.a < t.a) FROM t WHERE b IN c',
  'WITH v AS (SELECT 5 AS a) SELECT * FROM v, main.v AS w',
  // The first query that reads c makes its rows, so the plans of both say which side of the comparison comes first.
  ...[['WHERE', '((SELECT x FROM d), 1) = ', '(SELECT q.y, 1 FROM (SELECT 1 AS y) JOIN d AS q ON q.a = 1)'],
    ['WHERE', '(SELECT x FROM d) < ', '(SELECT q.y FROM (SELECT 1 AS y) JOIN d AS q ON q.a = 1) COLLATE nocase'],
    ['ORDER BY', '(SELECT x FROM d) + ', '(SELECT q.y FROM (SELECT 1 AS y) JOIN d AS q ON q.a = 1) COLLATE nocase'],
    ['WHERE', '(SELECT x FROM d) IS ', '(SELECT q.y FROM (SELECT 1 AS y) JOIN d AS q ON q.a = 1) COLLATE nocase'],
  ].map(([clause, left, right]) => `WITH c AS (SELECT 1 AS k), d(x, y, a) AS (SELECT 1, p.k, p.k FROM c AS p)
    SELECT a FROM t ${clause} ${left}${right}`),
  // One that reads the rows around it has its rows anew for each of them.
  `SELECT a, (WITH c AS (SELECT x, n FROM i WHERE k = t.a LIMIT 2)
    SELECT group_concat(p.n || ':' || q.n) FROM c AS p, c AS q) FROM t`,
  `SELECT a, (WITH c AS (SELECT x, n FROM i WHERE k = t.a LIMIT 2)
    SELECT group_concat(p.n || ':' || q.n) FROM c AS p LEFT JOIN c AS q ON p.n < q.n) FROM t`,
  `SELECT a, (WITH c AS (SELECT x, n FROM i WHERE k = t.a LIMIT 2)
    SELECT count(*) + (SELECT count(*) FROM c) FROM c AS p) FROM t`,
  `SELECT a, (WITH c AS (SELECT a, b FROM t LIMIT 3)
    SELECT count(*) + (SELECT count(*) FROM c) + t.a FROM c AS p) FROM t`,
];

// Each has one read of the common table, of which SQLite makes copies at some places, and then it fills a table.
const copied = [
  'SELECT a FROM t WHERE b IN (SELECT a FROM c)',
  'SELECT a FROM t WHERE b BETWEEN (SELECT a FROM c) AND 5',
  'SELECT a, (SELECT a FROM c) BETWEEN 0 AND a FROM t',
  'SELECT a, 3 BETWEEN (SELECT a FROM c) AND a FROM t',
  'SELECT a, CASE (SELECT a FROM c) WHEN 1 THEN 2 END FROM t',
  'SELECT a, CASE WHEN (SELECT a FROM c) THEN 2 END FROM t',
  'SELECT a FROM t WHERE a = 1 OR a = (SELECT a FROM c)',
  'SELECT a FROM t WHERE b = 1 OR c = (SELECT a FROM c)',
  'SELECT a FROM t WHERE a = 1 OR b = 3 AND (SELECT a FROM c)',
  'SELECT a FROM t WHERE (a = 1 OR b = 3) AND c = (SELECT a FROM c)',
  'SELECT a FROM t WHERE a = 5 OR a > (SELECT a FROM c)',
  'SELECT a FROM t WHERE (a, b) = (SELECT a, 1 FROM c)',
  'SELECT a FROM t WHERE (SELECT a, 1 FROM c) = (a, b)',
  'SELECT a FROM t WHERE (a, b) = ((SELECT a FROM c), 3)',
  'SELECT a FROM t WHERE (a, b) > ((SELECT a FROM c), 3)',
  'SELECT a FROM t WHERE (a, b) = (3, (SELECT a FROM c)) OR (SELECT 1)',
  'SELECT a FROM t WHERE (a, b) = (SELECT a, 1 FROM c) OR a = 1 OR (a, b) IN (SELECT 1, 2)',
  // No search uses the OR, but its comparison has a copy with exchanged sides all the same.
  'SELECT a FROM t WHERE NULL OR (a, b) >= (a, (SELECT a FROM c))',
  'SELECT a FROM t WHERE (a, b) >= (a, (SELECT a FROM c)) OR NULL',
  'SELECT a FROM t WHERE ((SELECT a FROM c), a) IN (SELECT x, k FROM i)',
  'SELECT a FROM t WHERE (SELECT a FROM c) IN (1, 2)',
  'SELECT a FROM t WHERE b IN (1, (SELECT a FROM c))',
  "SELECT a FROM t WHERE (SELECT a FROM c) LIKE 'a%'",
  "SELECT a FROM t WHERE (SELECT a FROM c) GLOB '1*'",
  "SELECT a FROM t WHERE c LIKE (SELECT 'b' FROM c)",
  'SELECT DISTINCT (SELECT a FROM c) FROM t',
  'SELECT DISTINCT b, (SELECT a FROM c) AS q FROM t ORDER BY b, q',
  'SELECT DISTINCT b, (SELECT a FROM c) AS q FROM t ORDER BY b',
  'SELECT min((SELECT a FROM c) + a) FROM t',
  'SELECT sum((SELECT a FROM c)) FROM t',
  'SELECT count(DISTINCT (SELECT a FROM c)) FROM t',
  'SELECT count(DISTINCT (SELECT a FROM c)) FROM t GROUP BY b',
  'SELECT count(DISTINCT a) FROM t GROUP BY b + (SELECT a FROM c)',
  'SELECT count(*) FROM t GROUP BY b + (SELECT a FROM c)',
  'SELECT count(*) FROM t GROUP BY b HAVING b = (SELECT a FROM c)',
  'SELECT a FROM t ORDER BY (SELECT a FROM c)',
  'SELECT a FROM t LIMIT (SELECT a FROM c)',
  'SELECT (SELECT a FROM t LIMIT (SELECT a FROM c))',
  'SELECT EXISTS (SELECT a FROM t LIMIT (SELECT a FROM c))',
  'SELECT (SELECT a FROM t LIMIT 1 OFFSET (SELECT a FROM c))',
  'SELECT t.a, i.n FROM t LEFT JOIN i ON i.k = (SELECT a FROM c)',
  'SELECT t.a, i.n FROM t RIGHT JOIN i ON i.k = (SELECT a FROM c)',
  "SELECT value FROM json_each((SELECT '[1,2]' FROM c))",
  "SELECT value FROM t, json_each('[1,' || (SELECT a FROM c) || ']')",
].map((sql) => `WITH c AS (SELECT a FROM t LIMIT 3) ${sql}`);

// The first query that SQLite writes fills the table of the common table, and knows how many rows it has, so that the
// loops over it and the view show which one that is.
const viewThenTable = '(SELECT 1 FROM plain, c)';
const tableThenView = '(SELECT 2 FROM c, plain)';
const table = '(SELECT 3 FROM c)';

const written = [
  `SELECT ('a', ${viewThenTable}) IS (SELECT 0, '' FROM c)`,
  `SELECT (${viewThenTable}, ${viewThenTable}) < (${tableThenView}, 4)`,
  `SELECT ${viewThenTable} IN ${table}`,
  `SELECT ${viewThenTable} IN (SELECT 0 FROM c LIMIT 3)`,
  `SELECT ${table} AND 0, ${viewThenTable}`,
  `SELECT 1 OR ${table}, ${viewThenTable}`,
  `SELECT 1 AND ${table}, ${viewThenTable}`,
  `SELECT CASE ${tableThenView} WHEN ${viewThenTable} THEN ${tableThenView} ELSE ${viewThenTable} END`,
  `SELECT ${tableThenView} BETWEEN ${viewThenTable} AND ${tableThenView}`,
  `SELECT ${viewThenTable} FROM t LIMIT ${table}`,
  `SELECT ${viewThenTable} FROM t LIMIT 2 OFFSET ${table}`,
  `SELECT a FROM t WHERE ${viewThenTable} LIMIT ${table}`,
  `SELECT a FROM t LIMIT ${tableThenView} OFFSET ${viewThenTable}`,
  `SELECT * FROM (SELECT ${viewThenTable} FROM t) LIMIT ${table}`,
  `SELECT max(${viewThenTable}) FILTER (WHERE ${tableThenView}) FROM t`,
  `SELECT group_concat(${viewThenTable} ORDER BY ${tableThenView}) FROM t`,
  `SELECT ${tableThenView}, sum(${viewThenTable}) FROM t
    GROUP BY ${table} HAVING ${viewThenTable} LIMIT ${tableThenView}`,
  `SELECT ${viewThenTable}, max(b ORDER BY ${table}) FROM i, t GROUP BY i.n`,
  `SELECT * FROM i JOIN t ON t.a = ${viewThenTable} WHERE i.k = ${tableThenView} AND i.x IN ${viewThenTable}`,
  // What a sorter orders by is computed behind the results, but for those that it names or that only some rows need.
  `SELECT ${viewThenTable}, a FROM t ORDER BY ${table}`,
  `SELECT ${viewThenTable}, a FROM t ORDER BY ${table}, 1`,
  `SELECT ${viewThenTable}, a FROM t ORDER BY ${table} LIMIT 5`,
  `SELECT ${viewThenTable}, ${tableThenView}, a FROM t ORDER BY a, ${table}, 2, 1`,
  `SELECT DISTINCT ${viewThenTable}, a FROM t ORDER BY ${table}, 1`,
  `SELECT DISTINCT ${viewThenTable}, a FROM t ORDER BY ${table} LIMIT 4`,
  `SELECT ${viewThenTable}, a FROM t GROUP BY c ORDER BY ${table}, 1`,
  `SELECT ${viewThenTable}, a FROM t GROUP BY c ORDER BY ${table} LIMIT 4`,
  `SELECT * FROM (SELECT ${viewThenTable}, a FROM t ORDER BY ${table} LIMIT 4)`,
  `SELECT * FROM t CROSS JOIN (SELECT ${viewThenTable}, a FROM t ORDER BY ${table}, 1 LIMIT 4)`,
  `SELECT (SELECT ${viewThenTable} FROM t ORDER BY ${table})`,
  `SELECT 1 IN (SELECT ${viewThenTable} FROM t ORDER BY ${table} LIMIT 3)`,
].map((sql) => `WITH c AS (SELECT a FROM t LIMIT 1) ${sql}`);

// A condition that is always true as it is written is none that is looked at first, so the line of the loop goes with
// that of the DISTINCT behind it. A sign makes it another one, and so does a number of more than 32 bits.
const alwaysTrue = [
  '1', '7', 'TRUE', '-1', '+1', '1.0', "'1'", '1 + 1', '2147483647', '2147483648', 'b = 5 AND -1',
  // What joins such conditions writes nothing for them either.
  '3 IS TRUE', '3 IS FALSE', '0 IS NOT TRUE', '0 IS FALSE', 'NULL IS NOT TRUE', '3 IS NOT NULL', 'NOT 0', 'NOT 1',
  'NOT NULL', 'NOT NOT 7', 'NOT (0 IS TRUE)', '(3 IS TRUE) IS TRUE', '(1 AND 7)', '(1 AND NOT 0)', '(1 OR b)',
  '(b OR 1)', '(0 OR 3 IS TRUE)', 'NOT (0 AND b)', 'NOT (0 OR 0 IS TRUE)', 'b = 5 AND 3 IS TRUE', '(b = 3 AND NOT 0) OR b = 4',
].map((condition) => `SELECT DISTINCT 3 FROM (SELECT b FROM plain) WHERE ${condition}`);

// SQLite notes how many rows a view has each time that it writes a query that reads the view, and the last pass of a
// RIGHT JOIN goes by that number too. A query behind the loops of the join has then set it anew.
const oneRow = `SELECT 1 AS x, 1 AS y, 5 AS a
  FROM (SELECT (SELECT 1 FROM (SELECT 1) JOIN t GROUP BY a) FROM t WHERE a = 3)`;

const lastPasses = ['RIGHT', 'FULL'].flatMap((join) => [
  `SELECT 1, 2 FROM one AS p ${join} JOIN one AS q ON q.x = p.x WHERE 0 IN (SELECT y FROM one ORDER BY q.a)`,
  `SELECT 1, 2 FROM one AS p ${join} JOIN one AS q ON q.x = p.x WHERE 0 IN (SELECT y FROM other ORDER BY q.a)`,
  `SELECT 1, 2 FROM one AS p ${join} JOIN one AS q ON q.x = p.x WHERE 0 IN (SELECT y FROM one WHERE q.a > 1)`,
  `SELECT 1, 2 FROM t AS p ${join} JOIN one AS q ON q.x = p.a WHERE 0 IN (SELECT y FROM one ORDER BY q.a)`,
  `SELECT 1, 2 FROM t AS p ${join} JOIN plain AS q ON q.a = p.a WHERE 3 IN (SELECT b FROM plain AS o WHERE o.a = q.a)`,
  `SELECT 1, count(*) FROM one AS p ${join} JOIN one AS q ON q.x = p.x WHERE 0 IN (SELECT y FROM one ORDER BY q.a)`,
  `SELECT q.a, count(*) FROM one AS p ${join} JOIN one AS q ON q.x = p.x WHERE 0 IN (SELECT y FROM one ORDER BY q.a)
    GROUP BY q.a`,
  `WITH c AS (SELECT * FROM one) SELECT 1, 2 FROM c AS p ${join} JOIN c AS q ON q.x = p.x
    WHERE 0 IN (SELECT y FROM c ORDER BY q.a)`,
  `INSERT INTO i SELECT 1, 2, 3 FROM one AS p ${join} JOIN one AS q ON q.x = p.x
    WHERE 0 IN (SELECT y FROM one ORDER BY q.a)`,
]);

export const plannerViewAndCommonTableCases = createPlannerCases([
  { name: 'views', statements: views, setup: setup },
  { name: 'common tables', statements: commonTables, setup: setup },
  { name: 'copies of a read of a common table', statements: copied, setup: setup },
  { name: 'the order in which queries are written', statements: written, setup: setup },
  { name: 'conditions that are always true', statements: alwaysTrue, setup: setup },
  {
    name: 'the last pass of a RIGHT JOIN over a view',
    statements: lastPasses,
    setup: [...setup, `CREATE VIEW one AS ${oneRow}`, `CREATE VIEW other AS ${oneRow}`],
  },
]);
