import { createPlannerCases } from '../../planner/sessions.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';
import { setup } from './subqueries.mjs';

// The rows and the plans of queries within expressions that read rows of the queries around them, over two levels too.

const values = [
  'SELECT a, (SELECT count(*) FROM j WHERE k = a) FROM t',
  'SELECT a, (SELECT v FROM j WHERE k = t.a ORDER BY v DESC) FROM t',
  'SELECT a, (SELECT a) FROM t',
  'SELECT a, (SELECT t.b FROM j WHERE k = 9) FROM t',
  'SELECT a, (SELECT max(n) FROM i WHERE k = t.a), (SELECT min(n) FROM i WHERE k = t.a AND x > 1) FROM t',
  'SELECT a, (SELECT n FROM i WHERE n = t.a) FROM t WHERE a > (SELECT min(k) FROM j WHERE k > t.b)',
  'SELECT a FROM t WHERE (SELECT count(*) FROM i WHERE i.z = t.c) > 5',
  'SELECT a FROM t WHERE a = (SELECT max(k) FROM j WHERE k <= t.a)',
  'SELECT a FROM t WHERE a = (SELECT 5) AND b = (SELECT b)',
  'SELECT a, (SELECT v FROM j LIMIT 1 OFFSET t.a) FROM t WHERE a > 0',
  'SELECT a, (SELECT v FROM j LIMIT t.a) FROM t',
  'SELECT a, (SELECT group_concat(v) FROM j) FROM t WHERE 0',
  'SELECT a, (SELECT DISTINCT k + t.a FROM j ORDER BY 1 DESC) FROM t',
  'SELECT a, (SELECT k FROM j GROUP BY k HAVING count(*) > t.a % 2 ORDER BY k = t.a DESC, k) FROM t',
  'SELECT a, (SELECT sum(k + t.a) FROM j) FROM t',
  'SELECT a, (SELECT sum(k) FILTER (WHERE k < t.a) FROM j) FROM t',
  'SELECT a, (SELECT group_concat(v, t.c) FROM j GROUP BY k % t.a LIMIT 1) FROM t',
  'SELECT a FROM t ORDER BY (SELECT count(*) FROM j WHERE k = t.b), a DESC',
  'SELECT DISTINCT (SELECT v FROM j WHERE k = t.b) FROM t',
  `SELECT a, (SELECT iif(t.a = 9, ${FAILING}, t.a)) FROM t`,
  'SELECT a, (VALUES (t.a + 1)), (VALUES (t.a), (t.b)) FROM t',
  'SELECT x, (SELECT count(*) FROM keyed AS k WHERE k.y = keyed.y AND k.x > keyed.x) FROM keyed',
  'SELECT n, (SELECT max(n) FROM i AS o WHERE o.k = i.k AND o.n < i.n) FROM i WHERE k IN (1, 2)',
  // An expression that an index around the query holds.
  'SELECT (SELECT x + 1) FROM i INDEXED BY i_e WHERE x + 1 > 2',
  'SELECT (SELECT x + 1), y FROM i INDEXED BY i_e WHERE x + 1 > 2 AND (SELECT x + 1) < 5',
  'SELECT (SELECT x + n) FROM i INDEXED BY i_e WHERE x + 1 > 2',
  'SELECT (SELECT k) FROM i WHERE k > 1',
  'SELECT (SELECT x + n) FROM i WHERE k > 1 AND x = 2',
];

const twoLevels = [
  'SELECT a, (SELECT (SELECT t.a)) FROM t',
  'SELECT a, (SELECT (SELECT t.a + j.k) FROM j WHERE k > 0) FROM t',
  'SELECT a, (SELECT count(*) FROM j WHERE k IN (SELECT i.k FROM i WHERE i.n = t.a)) FROM t',
  'SELECT a, (SELECT count(*) FROM j WHERE EXISTS (SELECT 1 FROM i WHERE i.k = j.k AND i.n < t.a)) FROM t',
  'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM j WHERE EXISTS (SELECT 1 FROM i WHERE i.k = j.k AND i.n = t.a))',
  'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM j WHERE j.k = t.a AND NOT EXISTS (SELECT 1 FROM i WHERE n = t.a - 1))',
  'SELECT a FROM t WHERE b IN (SELECT k FROM j WHERE k = (SELECT max(k) FROM i WHERE i.n <= t.a))',
  'SELECT a, (SELECT max((SELECT count(*) FROM i WHERE i.k = j.k AND i.n > t.a)) FROM j) FROM t',
  'SELECT a, (SELECT max((SELECT count(*) FROM i WHERE i.k = j.k)) FROM j WHERE j.k <= t.a) FROM t',
  'SELECT a, (SELECT v FROM j ORDER BY (SELECT count(*) FROM i WHERE i.k = j.k AND i.n > t.a), v) FROM t',
  'SELECT a, (SELECT (SELECT max(n) FROM i WHERE i.k = j.k AND i.y < t.a) FROM j WHERE k = t.b) FROM t',
  'SELECT a, (SELECT (SELECT 5) FROM j WHERE k = t.a), (SELECT (SELECT max(n) FROM i) FROM j WHERE k = t.a) FROM t',
];

// A condition with a query that reads the rows around it is checked behind the others, wherever that query stands but in
// a LIMIT.
const count = '(SELECT count(*) FROM i WHERE EXISTS (SELECT 1 FROM u WHERE p = i.k LIMIT 1))';
const checkOrders = [`k = 77 LIMIT ${count}`, `k = 77 LIMIT 1 OFFSET ${count}`, `k = 77 AND ${count}`, 'k = 77 LIMIT a']
  .flatMap((rest) => [
    `SELECT a FROM t WHERE (SELECT k FROM j WHERE ${rest}) AND abs(-9223372036854775807 - (a > 0))`,
    `SELECT a FROM t WHERE (SELECT k FROM j WHERE ${rest}) IS NULL AND b IN (SELECT k FROM j)`,
  ]);

const existence = [
  'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM j WHERE k = t.a)',
  'SELECT a FROM t WHERE NOT EXISTS (SELECT 1 FROM j WHERE k = t.a)',
  'SELECT a, EXISTS (SELECT 1 FROM j WHERE k = t.a), EXISTS (SELECT * FROM i WHERE i.k = t.b) FROM t',
  'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM i WHERE i.k = t.a AND i.x = t.b)',
  'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM i WHERE i.z = t.c) AND a > 1',
  'SELECT a FROM t WHERE EXISTS (SELECT 1 WHERE t.a > 3)',
  'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM j WHERE k = t.a) OR EXISTS (SELECT 1 FROM i WHERE n = t.a - 1)',
  'SELECT a FROM t WHERE EXISTS (SELECT k FROM j GROUP BY k HAVING count(*) = t.a)',
  'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM j WHERE k < t.a LIMIT 1 OFFSET t.a)',
  'SELECT count(*) FROM t WHERE EXISTS (SELECT 1 FROM j WHERE k = t.a)',
  'SELECT n FROM i WHERE EXISTS (SELECT 1 FROM i AS o WHERE o.k = i.k AND o.x = i.n) ORDER BY n',
];

const membership = [
  'SELECT a FROM t WHERE b IN (SELECT k FROM j WHERE k < t.a)',
  'SELECT a FROM t WHERE b NOT IN (SELECT k FROM j WHERE k < t.a)',
  'SELECT a, b IN (SELECT k FROM j WHERE k < t.a), b NOT IN (SELECT k FROM j WHERE k > t.a) FROM t',
  'SELECT a FROM t WHERE a IN (SELECT t.a)',
  'SELECT a FROM t WHERE a IN (SELECT t.b)',
  'SELECT a, 2 IN (SELECT t.b), NULL IN (SELECT t.b WHERE t.b > 1) FROM t',
  'SELECT a FROM t WHERE c IN (SELECT z FROM i WHERE i.n = t.a)',
  'SELECT a FROM t WHERE (a, b) IN (SELECT k, k + 1 FROM j WHERE k = t.a)',
  'SELECT a, (a, b) NOT IN (SELECT k, t.b FROM j) FROM t',
  'SELECT a FROM t WHERE a IN (VALUES (t.a))',
  'SELECT a FROM t WHERE a IN (VALUES (t.b), (t.a - 1), (t.a))',
  'SELECT n FROM i WHERE k IN (SELECT i.k)',
  'SELECT n FROM i WHERE k IN (SELECT p FROM u WHERE u.w = i.n)',
  'SELECT n FROM i WHERE n IN (SELECT max(o.n) FROM i AS o WHERE o.k = i.k)',
  'SELECT n FROM i WHERE n = (SELECT max(o.n) FROM i AS o WHERE o.k = i.k)',
  'SELECT n FROM i WHERE (n, k) = (SELECT max(o.n), i.k FROM i AS o WHERE o.k = i.k)',
  'SELECT n FROM i WHERE k = 1 AND x = (SELECT i.y + 1)',
  'SELECT n FROM i WHERE k = (SELECT i.y) AND n < 20',
];

// A function over the rows of a query stands in a query within it, and so does a column beside such a function.
const functionsAround = [
  'SELECT (SELECT sum(t.a)) FROM t',
  'SELECT (SELECT sum(t.a) FROM j) FROM t',
  'SELECT (SELECT sum(t.a) + k FROM j WHERE k = 9) FROM t',
  'SELECT (SELECT sum(t.a + j.k) FROM j) FROM t',
  'SELECT (SELECT count(*) FROM j) FROM t',
  'SELECT b, (SELECT count(t.a)) FROM t GROUP BY b',
  'SELECT b, (SELECT count(t.a) + count(*) FROM j) FROM t GROUP BY b',
  'SELECT b, (SELECT group_concat(v || t.b) FROM j) FROM t GROUP BY b',
  'SELECT k, (SELECT max(i.n) FROM j WHERE j.k = i.k) FROM i GROUP BY k',
  'SELECT k, (SELECT max(i.n) FROM j WHERE j.k = max(i.x)) FROM i GROUP BY k',
  'SELECT k, (SELECT v FROM j WHERE j.k = i.k), count(*) FROM i GROUP BY k',
  'SELECT k, x, (SELECT v FROM j WHERE j.k = i.k), max(n) FROM i GROUP BY k',
  'SELECT x, sum((SELECT count(*) FROM j WHERE j.k = i.k)) FROM i GROUP BY x',
  'SELECT x, sum((SELECT i.x + 1 FROM j WHERE j.k = i.k)) FROM i GROUP BY x',
  'SELECT x + 1, sum((SELECT x + 1)), sum(x + 1) FROM i GROUP BY x + 1',
  'SELECT y, sum((SELECT x + 1)), sum(x + 1) FROM i INDEXED BY i_e WHERE x + 1 > 0 GROUP BY y',
  'SELECT sum((SELECT max(j.k + i.x) FROM j)) FROM i WHERE n < 9',
  'SELECT sum((SELECT count(*) FROM j WHERE j.k = i.k)) FILTER (WHERE (SELECT i.n > 9)) FROM i',
  'SELECT k FROM i GROUP BY k HAVING count(*) > (SELECT count(*) FROM j WHERE j.k = i.k)',
  'SELECT k FROM i GROUP BY k HAVING (SELECT max(i.n)) > 57',
  'SELECT k FROM i GROUP BY k HAVING EXISTS (SELECT 1 FROM j WHERE j.k = i.k AND max(i.n) > 0)',
  'SELECT k FROM i GROUP BY k HAVING k IN (SELECT j.k FROM j WHERE j.k < count(i.x))',
  'SELECT k, count(*) FROM i GROUP BY k ORDER BY (SELECT max(i.n)) DESC',
  'SELECT k, count(*) FROM i GROUP BY k ORDER BY (SELECT count(*) FROM j WHERE j.k = i.k), k DESC',
  'SELECT count(*) FROM i ORDER BY (SELECT max(i.n))',
  'SELECT k, (SELECT (SELECT sum(i.n) FROM j)) FROM i GROUP BY k',
  'SELECT k, (SELECT (SELECT sum(i.n) + sum(j.k)) FROM j) FROM i GROUP BY k',
  'SELECT k, (SELECT sum(j.k) + (SELECT sum(i.n) + sum(j.k) + a FROM t WHERE a = 5) FROM j) FROM i GROUP BY k',
  'SELECT k, (SELECT sum((SELECT i.k + j.k)) FROM j) FROM i GROUP BY k',
  'SELECT k, (SELECT k FROM j GROUP BY k HAVING sum(j.k) > 0 AND count(i.n) > 1) FROM i GROUP BY k',
  'SELECT (SELECT 1 FROM j WHERE sum(t.a) > 5) FROM t',
  'SELECT count(*), (SELECT t.a FROM j) FROM t',
  'SELECT max(a), (SELECT t.b) FROM t',
  'SELECT min(n), (SELECT z || i.x FROM j WHERE k = i.k) FROM i WHERE x > 2',
  'SELECT DISTINCT k, (SELECT max(i.k)) FROM i GROUP BY k, x',
  'SELECT DISTINCT (SELECT i.k) FROM i ORDER BY 1 DESC',
  'SELECT DISTINCT x, (SELECT i.x + j.k FROM j WHERE k = 1) FROM i ORDER BY x DESC',
  "SELECT json_array((SELECT json_group_array(i.k))), (SELECT json_group_array(i.k)) FROM i WHERE n < 3",
  'SELECT k, group_concat(n, (SELECT i.x)) FROM i WHERE n < 12 GROUP BY k',
  'SELECT k, group_concat(n ORDER BY (SELECT -i.n)) FROM i WHERE n < 12 GROUP BY k',
  'SELECT count(DISTINCT (SELECT i.k + j.k FROM j)) FROM i',
  'SELECT max((SELECT i.n FROM j)) FROM i',
  'SELECT k, count(DISTINCT (SELECT i.x)) FROM i GROUP BY k',
  'SELECT sum(a) FROM t WHERE a > (SELECT max(k) FROM j WHERE k < t.a)',
  'SELECT a, (SELECT count(*) FROM i WHERE k = t.a GROUP BY t.b) FROM t',
];

// A side of a join is there or not while a query reads its row.
const joins = [
  'SELECT a.k, b.n FROM j AS a JOIN i AS b ON b.k = a.k WHERE b.n = (SELECT max(n) FROM i WHERE k = a.k)',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON b.k = (SELECT a.a)',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON b.k = (SELECT max(1, a.a))',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON b.k = a.a AND a.a > (SELECT 1)',
  'SELECT a.a, b.v, (SELECT b.v), (SELECT b.v IS NULL FROM j WHERE k = 9) FROM t AS a LEFT JOIN j AS b ON b.k = a.a',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON b.k IN (SELECT a.a)',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON EXISTS (SELECT 1 FROM i WHERE n = a.a AND k = b.k)',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON b.k = a.a WHERE (SELECT b.k) = 1',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON b.k = a.a WHERE b.k = (SELECT 1)',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON b.k = a.a WHERE b.k IN (SELECT 1)',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON b.k = a.a WHERE b.k IS (SELECT NULL)',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON b.k = a.a WHERE a.a > (SELECT b.k)',
  'SELECT a.a, b.v FROM t AS a LEFT JOIN j AS b ON b.k = a.a WHERE EXISTS (SELECT 1 FROM i WHERE i.n = b.k)',
  'SELECT a.a, b.n FROM t AS a LEFT JOIN i AS b ON b.n = a.a AND b.k = (SELECT k FROM i WHERE n = a.a)',
  'SELECT a.a, b.n FROM t AS a LEFT JOIN i AS b ON b.k = (SELECT 1) AND b.x = (SELECT a.b)',
  'SELECT count(*), sum((SELECT b.k)) FROM t AS a LEFT JOIN j AS b ON b.k = a.a',
  'SELECT b.k, (SELECT count(b.v) + b.k) FROM t AS a LEFT JOIN j AS b ON b.k = a.a GROUP BY b.k',
  'SELECT a.a, b.k, c.n FROM t AS a, j AS b, i AS c WHERE b.k = a.a AND c.n = (SELECT a.a + b.k)',
  'SELECT a.a, b.k, c.n FROM t AS a, j AS b, i AS c WHERE b.k = a.a AND c.n IN (SELECT a.a + b.k)',
  'SELECT a.a, b.k FROM t AS a, j AS b WHERE (SELECT a.a = b.k)',
  'SELECT a.a, b.k FROM t AS a, j AS b WHERE a.a > (SELECT 1) AND b.k > (SELECT a.a)',
  'SELECT x.a, (SELECT y.a FROM t AS y JOIN j ON j.k = y.a WHERE y.a >= x.a) FROM t AS x',
  'SELECT x.a, (SELECT count(j.v) FROM u LEFT JOIN j ON j.k = u.p AND u.p > x.a) FROM t AS x',
  'SELECT x.a, (SELECT j.v FROM u LEFT JOIN j ON j.k = x.a ORDER BY u.w) FROM t AS x',
  'SELECT a FROM t WHERE a = (SELECT t.a) OR a IN (SELECT t.b) OR b = (SELECT 2)',
  'SELECT n FROM i WHERE n = (SELECT max(k) FROM j WHERE k < i.x) OR k = (SELECT 1)',
];

// The last pass over the right side runs the body of the loops once more, with no row on the left, and checks what WHERE
// asks of the right side anew. A query in it runs again where it reads such a row, and else keeps its answer.
const conditionsOfRight = [
  'b.k = a.a', 'b.k = (SELECT a.a)', 'b.k IS (SELECT a.b)', 'b.k = (SELECT max(1, a.a))', 'b.k = (SELECT 1)',
  "b.k = a.a AND b.v > (SELECT 'p')", 'b.k = a.a AND a.a > (SELECT 1)', 'b.k = a.a AND a.a IN (SELECT k FROM j)',
  'b.k IN (SELECT a.a)', 'b.k IN (SELECT 1)', 'b.k IN (SELECT q.k FROM j AS q WHERE q.k = a.a)',
  'EXISTS (SELECT 1 FROM i WHERE n = a.a AND k = b.k)', "(b.k, b.v) = (SELECT a.a, 'q')", '(b.k, a.a) = (SELECT 1, 1)',
  '(b.k, a.b) IN (SELECT q.k, q.k + 1 FROM j AS q)', '(a.a, b.k) > (SELECT 5, 0)',
];

const wheresOfRight = [
  'b.k = (SELECT 1)', 'b.k IS (SELECT NULL)', 'b.k IN (SELECT 1)', 'b.k IN (SELECT q.k FROM j AS q WHERE q.k > 0)',
  'b.k IN (SELECT q.k FROM j AS q WHERE q.k <= b.k AND q.v IN (SELECT v FROM j WHERE k > 0))',
  'b.k IN (SELECT q.k FROM j AS q WHERE q.k <= b.k AND EXISTS (SELECT 1 FROM i WHERE i.n = q.k AND i.n < b.k + 1))',
  'b.v = (SELECT min(q.v) FROM j AS q WHERE q.k = b.k)', "(b.k, b.v) = (SELECT 1, 'q')", '(b.k, b.v) IS (SELECT 1, NULL)',
  "(b.k, b.v) > (SELECT 1, 'q')", '(b.k, b.v) IN (SELECT q.k, q.v FROM j AS q WHERE q.k = 1)',
  '(a.a, b.k) IS (SELECT NULL, 9)', '(b.k, a.a) IS (SELECT 1, 1)', '(SELECT a.a) IS NULL', 'a.a IS (SELECT NULL)',
  'coalesce(a.a, 0) = (SELECT 0)', '(SELECT b.k) > (SELECT coalesce(a.a, 0))', 'EXISTS (SELECT 1 FROM i WHERE i.n = b.k)',
  '(b.k = (SELECT 1) OR b.v = (SELECT min(v) FROM j))', 'NOT EXISTS (SELECT 1 FROM i WHERE i.n = a.a)',
  // The last pass searches by copies of these. What the body wrote of them it calls again, but never what stands in a
  // row before an IN, or in the first operand of BETWEEN and of CASE.
  'b.k BETWEEN 1 AND (SELECT 5)', 'b.k BETWEEN (SELECT 1) AND (SELECT max(k) FROM j)', 'b.k BETWEEN 1 AND (SELECT b.k)',
  '(b.k = 1 OR b.k BETWEEN (SELECT 2) AND (SELECT 9))', '(b.k = (SELECT 1) OR b.k = (SELECT 9))',
  "(b.k, b.v) = ((SELECT 1), (SELECT 'q'))", '(b.k, (SELECT 1)) IN (SELECT q.k, 1 FROM j AS q)',
  '(a.a, (SELECT 1)) IN (SELECT NULL, 1)', '(b.k, (SELECT 1)) NOT IN (SELECT q.k, 2 FROM j AS q)',
  '(SELECT 1) IN (SELECT q.k FROM j AS q)', '(SELECT 1) BETWEEN 0 AND (SELECT 5)',
  'CASE (SELECT 1) WHEN 1 THEN b.k END',
  // The ORDER BY of an EXISTS is gone once that is written, and with it a query that would have it checked last.
  ...['EXISTS (', '(', '1 NOT IN (', '1 = EXISTS (', '1 BETWEEN 0 AND EXISTS ('].flatMap((open) => [
    `${open}SELECT 1 FROM i ORDER BY (SELECT i.x FROM u)) AND (SELECT p FROM u) = 1`,
    `${open}SELECT 1 FROM i WHERE EXISTS (SELECT 1 FROM t ORDER BY (SELECT t.a FROM u))) AND (SELECT p FROM u) = 1`,
  ]),
  'EXISTS (SELECT 1 FROM i ORDER BY (SELECT i.x FROM u)) BETWEEN 0 AND 1 AND (SELECT p FROM u) = 1',
];

const rightJoins = ['RIGHT JOIN', 'FULL JOIN'].flatMap((join) => [
  ...conditionsOfRight.flatMap((condition) => [
    `SELECT a.a, b.k, b.v FROM t AS a ${join} j AS b ON ${condition}`,
    `SELECT a.a, (SELECT b.v), (SELECT count(*) FROM i WHERE i.k = a.a) FROM t AS a ${join} j AS b ON ${condition}`,
    `SELECT a.a, b.k, c.n FROM t AS a ${join} j AS b ON ${condition} LEFT JOIN i AS c ON c.n = (SELECT b.k + 1)`,
    `SELECT a.a, b.k, c.w FROM t AS a LEFT JOIN j AS b ON ${condition} ${join} u AS c ON c.p = (SELECT b.k)`,
    `SELECT a.a, b.k, c.w FROM u AS c JOIN t AS a ON c.w = (SELECT a.a) ${join} j AS b ON ${condition}`,
  ]),
  ...wheresOfRight.flatMap((condition) => [
    `SELECT a.a, b.k, b.v FROM t AS a ${join} j AS b ON b.k = a.a WHERE ${condition}`,
    `SELECT a.a, b.k, c.n FROM t AS a ${join} j AS b ON b.k = a.a ${join} i AS c ON c.n = b.k WHERE ${condition}`,
    `SELECT a.a, b.n FROM t AS a ${join} i AS b ON b.n = a.a WHERE ${condition.replaceAll('b.v', 'b.x')}`,
    `SELECT a.a, b.k FROM t AS a ${join} j AS b ON a.a > 8 WHERE ${condition}`,
  ]),
  // One row of values serves several loops, of which one can begin within the body that both passes call.
  ...['(a.a, b.k) = (SELECT 1, 1)', '(b.k, a.a) = (SELECT 1, 1)', '(a.a, b.k, c.n) IS (SELECT 1, 1, 1)',
    '(b.k, c.n) IS (SELECT 1, 1)', '(c.n, b.k) = (SELECT 1, 1)', '(c.k, c.x) = (SELECT 1, 2)'].flatMap((row) => [
    `SELECT a.a, b.k, c.n FROM t AS a JOIN j AS b ON ${row.includes('c.') ? '1' : row} ${join} i AS c ON c.n = b.k`,
    `SELECT a.a, b.k, c.n FROM t AS a ${join} j AS b ON b.k = a.a JOIN i AS c ON ${row}`,
    `SELECT a.a, b.k, c.n FROM t AS a ${join} j AS b ON b.k = a.a LEFT JOIN i AS c ON ${row}`,
    `SELECT a.a, b.k, c.n FROM t AS a ${join} j AS b ON b.k = a.a LEFT JOIN i AS c ON c.n = 1 WHERE ${row}`,
  ]),
  // What gathers, sorts, or tells rows apart stands behind both passes.
  `SELECT count(*), sum((SELECT b.k)), sum((SELECT a.a)) FROM t AS a ${join} j AS b ON b.k = a.a`,
  `SELECT b.k, (SELECT count(a.a) + b.k) FROM t AS a ${join} j AS b ON b.k = a.a GROUP BY b.k`,
  `SELECT DISTINCT (SELECT a.a IS NULL) FROM t AS a ${join} j AS b ON b.k = a.a`,
  `SELECT a.a, b.v FROM t AS a ${join} j AS b ON b.k = a.a ORDER BY (SELECT a.a), (SELECT max(k) FROM j), b.v`,
  `SELECT a.a, b.v FROM t AS a ${join} j AS b ON b.k = a.a LIMIT (SELECT 6) OFFSET (SELECT 2)`,
  `SELECT x.a, (SELECT count(*) FROM u ${join} j ON j.k = u.p AND u.p > x.a) FROM t AS x`,
  `SELECT x.a, (SELECT group_concat(j.v) FROM u ${join} j ON j.k = x.a WHERE j.k IN (SELECT x.a)) FROM t AS x`,
  `SELECT x.a FROM t AS x WHERE x.a IN (SELECT j.k FROM u ${join} j ON j.k = u.p AND u.p = x.a)`,
  `SELECT x.a FROM t AS x WHERE EXISTS (SELECT 1 FROM u ${join} j ON j.k = u.p WHERE j.k = x.a)`,
  // The query for one row ends within the last pass, and that for the next one finds its row before it.
  ...[(rows) => `(SELECT b.v ${rows})`, (rows) => `EXISTS (SELECT 1 ${rows})`,
    (rows) => `'s' IN (SELECT b.v ${rows} LIMIT 1)`].map((ask) =>
  {
    const rows = `FROM t AS a ${join} j AS b ON b.k = a.a WHERE (x.a = 1 AND a.a IS NULL) OR (x.a = 2 AND a.a = 9)`;

    return `SELECT x.a, ${ask(rows)} FROM t AS x`;
  }),
]);

const nullTestSetup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c NOT NULL)',
  'INSERT INTO t VALUES (1, 1, 2)',
  'CREATE TABLE p(x)',
  'INSERT INTO p VALUES (3), (-9223372036854775807 - 1)',
  'CREATE TABLE q(x, y)',
  'INSERT INTO q VALUES (3, 1), (4, 2)',
];

// A test for NULL of a column around that is never NULL is false, and what stands beside it is not computed. abs fails
// for one of the rows.
const nullTests = [
  't', 't LEFT JOIN q AS o ON o.x = 9', 'q AS o LEFT JOIN t ON t.a = o.y', 'q AS o RIGHT JOIN t ON t.a = o.y',
].flatMap((around) => ['t.a', 't.rowid', 't.b', 't.c', 't.c || 1', 't.b IS NULL AND t.a'].flatMap((column) => [
  `SELECT (SELECT count(*) FROM p WHERE (abs(x) = 7 AND ${column} IS NULL) OR x = 3) FROM ${around}`,
  `SELECT (SELECT count(*) FROM p WHERE (abs(x) = 7 AND ${column} IS NOT NULL) OR x = 3) FROM ${around}`,
  `SELECT t.a FROM ${around} WHERE EXISTS (SELECT 1 FROM p WHERE x = 3 OR (abs(x) = 7 AND ${column} IS NULL))`,
  `SELECT (SELECT count(*) FROM p WHERE (abs(x) = 7 AND ${column} IS NULL) OR x = 3) FROM ${around} GROUP BY t.a`,
  `SELECT (SELECT count(*) FROM p RIGHT JOIN q ON q.x = p.x WHERE ${column} IS NULL AND q.y IN (SELECT 1)) FROM ${around}`,
  `SELECT (SELECT count(*) FROM q LEFT JOIN p ON q.x = p.x AND ${column} IS NULL) FROM ${around}`,
]));

export const plannerCorrelatedQueryCases = createPlannerCases([
  { name: 'correlated queries for a value', statements: values, setup: setup },
  { name: 'correlated queries over two levels', statements: twoLevels, setup: setup },
  { name: 'the order of checks with correlated queries', statements: checkOrders, setup: setup },
  { name: 'correlated EXISTS', statements: existence, setup: setup },
  { name: 'IN over a correlated query', statements: membership, setup: setup },
  { name: 'functions of a query around', statements: functionsAround, setup: setup },
  { name: 'queries within a join', statements: joins, setup: setup },
  { name: 'queries within a RIGHT and a FULL JOIN', statements: rightJoins, setup: setup },
  { name: 'tests for NULL of a column around', statements: nullTests, setup: nullTestSetup },
]);
