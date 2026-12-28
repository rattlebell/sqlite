import { rewrittenTables } from '../../planner/rewritten-tables.mjs';
import { createPlannerCases } from '../../planner/sessions.mjs';

// `column = constant` in WHERE, which gives the other conditions the constant in the place of the column.

const propagated = [
  'SELECT * FROM t1, t2, t3 WHERE t1.a = 39 AND t2.x = t1.a AND t3.q = t2.x',
  'SELECT * FROM t1, t2 WHERE 5 = a AND a = x AND x = a',
  'SELECT * FROM t1, t2 WHERE a = 5 AND a = 6',
  'SELECT * FROM t1, t2, t3 WHERE a = 5 AND x = a + 1 AND q = x - 1',
  'SELECT * FROM t1, t2 WHERE (a = 5 AND x = a)',
  'SELECT * FROM t1, t2 WHERE a = NULL AND x = a',
  // What can be the constant.
  ...["CAST('5' AS INT)", 'abs(5)', "json('5')", '?1', 'random()', '(SELECT 5)', "'5'"]
    .map((value) => `SELECT * FROM t1, t2 WHERE a = ${value} AND x = a`),
  // Each condition that has the column.
  'SELECT * FROM t1, t2 WHERE a = 5 AND z BETWEEN a AND 6',
  'SELECT * FROM t1, t2 WHERE a = 5 AND x IN (a, 6)',
  'SELECT * FROM t1 WHERE a = 5 AND CASE a WHEN 5 THEN 1 END',
  'SELECT * FROM t1 WHERE a = 5 AND +a = 5 AND a COLLATE nocase = 5 AND a IS NOT NULL',
  'SELECT * FROM t1 WHERE a = 5 AND a IS NOT NULL AND b = a',
  'SELECT * FROM t1 WHERE a = 5 AND EXISTS (SELECT 1 FROM t2 WHERE x = a)',
  "SELECT * FROM t1 WHERE a = 5 AND (SELECT max(y) FROM t2 WHERE x = a) > '0'",
  'SELECT * FROM t1 WHERE EXISTS (SELECT 1 FROM t2 WHERE a = 5 AND x = a)',
  // An index over an expression with the column still finds it.
  'SELECT * FROM t1 WHERE a = 5 AND a + c > 3',
  'SELECT * FROM t1 WHERE a = 5 AND a + c = 10',
  'SELECT * FROM t1 WHERE a = 5 AND a + c = 10 ORDER BY a + c, b',
  // Rowids and columns of queries.
  'SELECT * FROM t3, t1 WHERE p = 5 AND a = p',
  "SELECT * FROM t3, t1 WHERE p = '5' AND a = p",
  "SELECT * FROM t3, t1 WHERE p = '5.5' AND a = p",
  'SELECT * FROM t3, t1 WHERE t3.rowid = 5 AND a = t3.rowid',
  "SELECT * FROM t1, (SELECT z AS v FROM t2 LIMIT 9) WHERE v = '5' AND c = v",
  'SELECT * FROM (SELECT z + 0 AS v FROM t2 LIMIT 9), t1 WHERE v = 5 AND a = v',
  'SELECT a, count(*) FROM t1 WHERE a = 5 AND b <> a GROUP BY a HAVING a = 5 AND count(*) > a - 4',
];

// Where the column could compare in another way than the constant, or stands in another join, it stays. The text before
// `propagateConstants` in `select.c` has a number for most of these.
const kept = [
  // (1): only what WHERE itself asks for, and the ON of no outer join.
  'SELECT * FROM t1 LEFT JOIN t2 ON a = 5 AND x = a',
  'SELECT * FROM t1 LEFT JOIN t2 ON x = a WHERE a = 5',
  'SELECT * FROM t1 JOIN t2 ON x = a WHERE a = 5',
  'SELECT * FROM t1 JOIN t2 ON x = a AND a = 5',
  'SELECT * FROM t1 JOIN t2 ON x = a AND a = 5 RIGHT JOIN t3 ON p = a',
  'SELECT * FROM t1 JOIN t2 ON x = a RIGHT JOIN t3 ON p = a WHERE a = 5 AND q = a',
  'SELECT * FROM t1, t2 WHERE a IS 5 AND x = a',
  'SELECT * FROM t1, t2 WHERE (a = 5 OR 0) AND x = a',
  // (2): the affinity of a column.
  'SELECT * FROM t1 WHERE a = 123 AND b = a',
  'SELECT * FROM t1 WHERE a = 123 AND b = 123',
  'SELECT * FROM t1 WHERE c = 10 AND c LIKE 10',
  "SELECT * FROM t1 WHERE c = 10 AND c LIKE '10.0'",
  'SELECT * FROM t1 WHERE c = 10 AND e = c',
  'SELECT * FROM t1, t2 WHERE c = 10 AND x = c',
  'SELECT * FROM t1, t2 WHERE c = 10 AND y = c',
  ...['=', 'IS', '>'].map((operator) => `SELECT * FROM t1, t2 WHERE c = '5' AND z ${operator} c`),
  "SELECT * FROM t1, t2 WHERE c = '5' AND z BETWEEN c AND 6",
  'SELECT typeof(d), * FROM t1, t2 WHERE d = 5 AND z = d',
  "SELECT * FROM t1, t2 WHERE d = 5 AND y = d || ''",
  "SELECT * FROM t1, t2 WHERE b = '5' AND y = b AND x = b AND z = b",
  'SELECT * FROM t1, t2 WHERE b = 5 AND z = b',
  // (3): the collation of a column.
  "SELECT * FROM t2, t1 WHERE w = 'a' AND b = w",
  "SELECT * FROM t2, t1 WHERE w = 'a' COLLATE binary AND b = w",
];

// A function gets the constant, so it is computed once, in front of all rows, and can fail there.
const failing = [
  "SELECT * FROM t3 WHERE rowid = 1 AND json_extract(+oid, 'bad')",
  "SELECT * FROM t3 WHERE json_extract(+oid, 'bad') AND rowid = 1",
  "SELECT * FROM t3 WHERE p = 7 AND json_extract(+oid, 'bad')",
  "SELECT * FROM t1 WHERE a = 7 AND json_extract(+a, 'bad')",
  'SELECT * FROM t1 WHERE a = 1 AND abs(a - 9223372036854775807 - 2)',
  "SELECT * FROM t1 WHERE a = '1' AND typeof(a) = 'text'",
  "SELECT * FROM t3 WHERE q = 1 AND q = 2 AND json_extract(+q, 'bad')",
  // So is a comparison of rows with a call that came from another place.
  "SELECT 1 WHERE 'q' || '' = 'r' AND ((like(1, 'a', 'bb') || '') COLLATE binary, 1) > ('a', 2)",
  "SELECT 1 FROM t3 WHERE 'q' || '' = 'r' AND ((like(1, 'a', 'bb') || '') COLLATE binary, 1) > ('a', 2)",
  `SELECT * FROM (SELECT like(1, 'a', 'bb') || '' AS i, 'q' || '' AS j) WHERE (i, 1) > ('a', 2) AND j = 'r'`,
];

export const plannerPropagatedConstantCases = createPlannerCases([
  { name: 'constants in the place of a column', statements: propagated, setup: rewrittenTables },
  { name: 'columns that no constant takes the place of', statements: kept, setup: rewrittenTables },
  { name: 'faults behind a constant', statements: failing, setup: rewrittenTables },
]);
