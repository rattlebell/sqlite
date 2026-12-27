import { createPlannerCases } from '../../planner/sessions.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';

// The rows and the plans of queries that stand behind FROM: as a routine that gives its rows one at a time, as a table
// that is filled before its loop, and as a table that is filled anew for each row around it.

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT COLLATE NOCASE, r REAL)',
  `WITH RECURSIVE s(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM s WHERE n < 30)
    INSERT INTO t SELECT n, n % 7, char(65 + n % 9 + n % 2 * 32), n FROM s`,
  "INSERT INTO t VALUES (40, NULL, NULL, 2.5), (41, 3, 'b', NULL)",
  'CREATE TABLE u(x INT, y, z)',
  `WITH RECURSIVE s(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM s WHERE n < 25)
    INSERT INTO u SELECT n % 5, n % 6, n FROM s`,
  "INSERT INTO u VALUES (NULL, 1, 'e'), (3, NULL, x'00')",
  'CREATE INDEX u_x ON u(x)',
  'CREATE TABLE k(p TEXT, q INT, s, PRIMARY KEY(q DESC, p)) WITHOUT ROWID',
  "INSERT INTO k VALUES ('a', 1, 2), ('b', 1, NULL), ('A', 2, 3), ('c', 4, 'x')",
  'CREATE TABLE empty(a INTEGER PRIMARY KEY, b)',
];

const alone = [
  'SELECT * FROM (SELECT a, b FROM t)',
  'SELECT * FROM (SELECT 1)',
  'SELECT s.* FROM (SELECT 1 AS x, 2) AS s',
  'SELECT b, a FROM (SELECT a, b, r FROM t WHERE a > 5) WHERE b = 3',
  'SELECT * FROM (SELECT a, b FROM t) WHERE a = 3 OR b = 4',
  'SELECT * FROM (SELECT * FROM (SELECT * FROM (SELECT a, b FROM t WHERE a < 9) WHERE a > 2) WHERE b <> 5)',
  'SELECT * FROM (SELECT a FROM t LIMIT 3)',
  'SELECT * FROM (SELECT a FROM t LIMIT 3 OFFSET 2)',
  'SELECT * FROM (SELECT a FROM t LIMIT 0)',
  "SELECT * FROM (SELECT a FROM t LIMIT 'x')",
  'SELECT * FROM (SELECT a FROM t) LIMIT 3 OFFSET 1',
  'SELECT * FROM (SELECT a FROM t LIMIT 5) LIMIT 3 OFFSET 3',
  'SELECT * FROM (SELECT a FROM empty)',
  'SELECT count(*) FROM (SELECT a FROM t LIMIT 5)',
  'SELECT count(*), sum(b), max(a) FROM (SELECT a, b FROM t)',
  'SELECT max(b) FROM (SELECT b FROM t)',
  'SELECT min(b) FROM (SELECT b FROM t ORDER BY b LIMIT 20 OFFSET 2)',
  'SELECT * FROM (SELECT count(*), max(x) FROM u)',
  'SELECT * FROM (SELECT x, count(*) AS n FROM u GROUP BY x) WHERE n > 4',
  'SELECT * FROM (SELECT x, count(*) AS n FROM u GROUP BY x HAVING n > 5)',
  'SELECT n, count(*) FROM (SELECT x, count(*) AS n FROM u GROUP BY x) GROUP BY n',
  'SELECT DISTINCT n FROM (SELECT x, count(*) AS n FROM u GROUP BY x)',
  'SELECT DISTINCT b FROM (SELECT DISTINCT a, b FROM t)',
  // A DISTINCT that needs no set takes the line behind it away, but for one of a condition that is looked at first.
  'SELECT DISTINCT * FROM (SELECT count(*) FROM t)',
  'SELECT DISTINCT a FROM (SELECT a FROM t WHERE a = 1) WHERE 1',
  'SELECT DISTINCT 1 FROM (SELECT a FROM t) LIMIT 1',
  'SELECT DISTINCT q.a FROM (SELECT a FROM t) AS q WHERE q.a = 5',
  "SELECT DISTINCT q.a FROM (SELECT a FROM t) AS q WHERE q.a = 5 AND 'a' = 'a'",
  'SELECT DISTINCT q.a FROM (SELECT a FROM t) AS q WHERE q.a = 5 AND 7 AND true',
  'SELECT DISTINCT q.a FROM (SELECT a FROM t) AS q WHERE q.a NOT IN () AND q.a = 5',
  'SELECT * FROM (VALUES (1, 2))',
  'SELECT * FROM (VALUES (1), (2), (3))',
  "SELECT * FROM (VALUES (1, 'a'), (random() * 0 + 2, 'b')) WHERE column1 > 1",
  'SELECT * FROM (VALUES (1), (2), (3) LIMIT 2)',
  'SELECT column1, count(*) FROM (VALUES (1), (2), (1)) GROUP BY 1',
  'SELECT * FROM (VALUES (1), (2)) AS v WHERE EXISTS (SELECT 1 FROM t WHERE a = v.column1)',
  `SELECT * FROM (SELECT ${FAILING} FROM t)`,
  `SELECT a FROM (SELECT a, ${FAILING} FROM t)`,
  `SELECT * FROM (SELECT ${FAILING} FROM empty)`,
  `SELECT a FROM (SELECT a FROM t WHERE a < 3) WHERE a = 2 OR ${FAILING}`,
];

// What decides whether the rows come one at a time, or stand in a table.
const joined = [
  'SELECT * FROM (SELECT x, y FROM u) AS s, t WHERE t.a = s.y',
  'SELECT * FROM t, (SELECT x, y FROM u) AS s WHERE t.a = s.y',
  'SELECT * FROM t CROSS JOIN (SELECT x, y FROM u) AS s ON s.x = t.b',
  'SELECT * FROM (SELECT x, y FROM u) AS s CROSS JOIN t ON s.x = t.a',
  'SELECT * FROM (SELECT DISTINCT b FROM t), (SELECT DISTINCT y FROM u) WHERE b = y',
  'SELECT * FROM t, k, (SELECT x, y FROM u) AS s WHERE t.a = s.y AND k.q = s.x',
  'SELECT * FROM t LEFT JOIN (SELECT x, count(*) AS n FROM u GROUP BY x) AS s ON s.x = t.b',
  'SELECT * FROM (SELECT x, count(*) AS n FROM u GROUP BY x) AS s LEFT JOIN t ON s.x = t.b',
  'SELECT * FROM (SELECT x, y FROM u) AS s LEFT JOIN (SELECT a FROM t) AS q ON q.a = s.y WHERE q.a IS NULL',
  'SELECT * FROM t RIGHT JOIN (SELECT x, y FROM u WHERE z > 5) AS s ON s.y = t.a',
  'SELECT * FROM (SELECT x, y FROM u WHERE z > 5) AS s RIGHT JOIN t ON s.y = t.a',
  'SELECT * FROM (SELECT x, y FROM u WHERE z > 5) AS s FULL JOIN t ON s.y = t.a',
  'SELECT * FROM (SELECT x FROM u) AS s FULL JOIN (SELECT a FROM t) AS q ON s.x = q.a',
  // The table on the right has to be filled also where no row of the left side comes.
  'SELECT * FROM empty RIGHT JOIN (SELECT x FROM u WHERE z < 4) AS s ON s.x = empty.a',
  'SELECT * FROM (SELECT a FROM empty) AS q RIGHT JOIN (SELECT x FROM u WHERE z < 4) AS s ON s.x = q.a',
  'SELECT * FROM empty FULL JOIN (SELECT x FROM u WHERE z < 4) AS s USING (b)',
  'SELECT * FROM t, empty, (SELECT x FROM u) AS s RIGHT JOIN (SELECT q FROM k) AS w ON w.q = s.x',
  'SELECT * FROM empty LEFT JOIN (SELECT x FROM u) AS s ON s.x = empty.a',
  'SELECT * FROM (VALUES (1), (2), (3)) JOIN u ON column1 = x',
  'SELECT * FROM (VALUES (1), (random() * 0 + 2), (3)) JOIN u ON column1 = x',
  'SELECT * FROM u JOIN (VALUES (1), (2), (9)) ON column1 = x',
  'SELECT * FROM (SELECT a FROM t LIMIT 4), (SELECT a FROM t LIMIT 3) ORDER BY 1 DESC, 2 DESC',
  'SELECT count(*) FROM (SELECT x FROM u) AS s JOIN (SELECT q FROM k) AS w ON w.q = s.x JOIN t ON t.a = s.x',
  // A join that gives nothing is left out, and its lines stand all the same.
  'SELECT t.a FROM t LEFT JOIN (SELECT DISTINCT x FROM u) AS s ON s.x = t.b',
  'SELECT DISTINCT t.a FROM t LEFT JOIN (SELECT x FROM u) AS s ON s.x = t.b',
  // The estimate of the rows decides which loop is the outer one.
  'SELECT * FROM (SELECT x FROM u LIMIT 2) AS s, t WHERE t.b = s.x',
  'SELECT * FROM (SELECT x FROM u LIMIT 200) AS s, (SELECT b FROM t LIMIT 2) AS q WHERE q.b = s.x',
  'SELECT * FROM (SELECT max(x) AS x FROM u) AS s, (SELECT b FROM t) AS q WHERE q.b = s.x',
  'SELECT * FROM (SELECT b FROM t) AS q, (SELECT max(x) AS x FROM u) AS s WHERE q.b = s.x',
  'SELECT * FROM (SELECT x FROM u GROUP BY x) AS s, (SELECT b FROM t) AS q WHERE q.b = s.x',
  'SELECT * FROM (SELECT b FROM t) AS q, (VALUES (1), (2), (3)) AS s WHERE q.b = s.column1',
  'SELECT * FROM (SELECT b FROM t WHERE a = 5) AS q, (SELECT x, y FROM u) AS s WHERE q.b = s.x',
];

const withinExpressions = [
  'SELECT (SELECT max(m) FROM (SELECT z AS m FROM u WHERE x < 3))',
  'SELECT a, (SELECT max(m) FROM (SELECT z AS m FROM u WHERE x = t.b)) FROM t',
  'SELECT a, (SELECT count(*) FROM u CROSS JOIN (SELECT z AS m FROM u WHERE x = t.b)) FROM t',
  'SELECT a, (SELECT count(*) FROM k CROSS JOIN (SELECT z AS m FROM u WHERE x = t.b) AS s ON s.m = k.q) FROM t',
  'SELECT a, (SELECT count(*) FROM k LEFT JOIN (SELECT z AS m FROM u WHERE x = t.b) AS s ON s.m > k.q) FROM t',
  'SELECT a, (SELECT count(*) FROM k RIGHT JOIN (SELECT z AS m FROM u WHERE x = t.b) AS s ON s.m > k.q) FROM t',
  'SELECT a, (SELECT n FROM (SELECT x, count(*) AS n FROM u GROUP BY x) WHERE x = t.b) FROM t',
  'SELECT * FROM t WHERE a IN (SELECT m FROM (SELECT z AS m FROM u WHERE y = 2)) OR b = 2',
  'SELECT * FROM t WHERE a IN (SELECT m FROM (SELECT z AS m FROM u WHERE y = t.b)) OR b = 2',
  'SELECT a FROM t WHERE EXISTS (SELECT * FROM (SELECT x FROM u WHERE x = t.b LIMIT 1))',
  'SELECT a, EXISTS (SELECT * FROM (SELECT x FROM u) AS s WHERE s.x = t.b) FROM t',
  `SELECT (SELECT (SELECT max(w) FROM (SELECT t.a + s.x AS w FROM k)) FROM (SELECT x FROM u WHERE z = t.a) AS s)
    FROM t`,
  'SELECT s.x, (SELECT count(*) FROM t WHERE b = s.x) FROM (SELECT x FROM u) AS s',
  'SELECT s.x, (SELECT s.n FROM t WHERE b = s.x) FROM (SELECT x, count(*) AS n FROM u GROUP BY x) AS s',
  'SELECT (SELECT y FROM (SELECT o.x AS y)) FROM (SELECT b AS x FROM t) AS o ORDER BY 1',
  'SELECT * FROM t LIMIT (SELECT max(x) FROM (SELECT x FROM u))',
  'SELECT * FROM (SELECT a, (SELECT max(y) FROM u WHERE x = t.b) AS m FROM t) WHERE m > 4',
  // An aggregate of the query around is known before the first row, but a query or random() in it lets it wait for one.
  ...['empty.b', '(SELECT empty.b)', 'empty.b * random()'].map((value) =>
    `SELECT count(*) FROM empty
      HAVING (SELECT max(y) FROM (SELECT json('[' || z) AS y FROM u) WHERE avg(${value})) IS NULL`),
];

const inParentheses = [
  'SELECT * FROM (t)',
  'SELECT * FROM (t JOIN u ON t.a = u.z)',
  'SELECT * FROM t JOIN (u JOIN t AS w ON w.a = u.z) ON t.a = u.z',
  'SELECT t.a FROM t JOIN (u JOIN t AS w ON w.a = u.z) ON t.a = u.z',
  'SELECT t.a, w.a FROM t JOIN (u JOIN t AS w ON w.a = u.z) ON t.a = w.a',
  'SELECT * FROM t LEFT JOIN (u JOIN k ON k.q = u.x) ON t.a = u.z',
  'SELECT t.a, k.s FROM t LEFT JOIN (u JOIN k ON k.q = u.x) ON t.a = u.z',
  'SELECT u.z FROM t RIGHT JOIN (u JOIN k ON k.q = u.x) ON t.a = u.z',
  'SELECT count(*) FROM t CROSS JOIN (u LEFT JOIN k ON k.q = u.x)',
  // Two columns with one name, of which the plan shows the second by another one.
  'SELECT * FROM t JOIN (t AS v JOIN t AS w ON v.a = w.b) ON w.a = t.b',
  'SELECT * FROM t CROSS JOIN (t AS v, t AS w, t AS q) ON q.a = t.b AND v.a = 1 AND w.a = 2',
  'SELECT * FROM (t NATURAL JOIN (SELECT a FROM t LIMIT 5)) JOIN u ON u.z = a',
  'SELECT * FROM (u JOIN k ON k.q = u.x) JOIN (t JOIN empty USING (a)) ON t.b = k.q',
  'SELECT 1 FROM (u JOIN (k JOIN (t JOIN empty USING (b)) ON t.a = k.q) ON k.q = u.x)',
  'SELECT u.rowid, w.rowid FROM t JOIN (u JOIN t AS w ON w.a = u.z) ON t.a = u.rowid',
  'SELECT u.y FROM t CROSS JOIN (u JOIN k ON u.x = 2)',
  'SELECT u.x FROM t CROSS JOIN (u JOIN k ON u.x = 2)',
];

const ordered = [
  'SELECT * FROM (SELECT b FROM t ORDER BY b) ORDER BY b',
  'SELECT * FROM (SELECT b, a FROM t ORDER BY b, a) ORDER BY b',
  'SELECT * FROM (SELECT b, a FROM t ORDER BY b, a) ORDER BY b DESC',
  'SELECT * FROM (SELECT b, a FROM t ORDER BY b, a) ORDER BY b DESC, a DESC',
  'SELECT * FROM (SELECT b, a FROM t ORDER BY b DESC, a LIMIT 9) ORDER BY b DESC, a',
  'SELECT * FROM (SELECT b, a FROM t ORDER BY b DESC, a LIMIT 9) ORDER BY b, a DESC',
  'SELECT * FROM (SELECT b, a FROM t ORDER BY b, a) ORDER BY a, b',
  'SELECT * FROM (SELECT b, a FROM t ORDER BY b, a) ORDER BY b, a, b',
  'SELECT * FROM (SELECT b, a FROM t ORDER BY b, a) ORDER BY b, a + 1',
  'SELECT * FROM (SELECT b FROM t ORDER BY b NULLS LAST) ORDER BY b',
  'SELECT * FROM (SELECT b FROM t ORDER BY b NULLS LAST) ORDER BY b NULLS LAST',
  'SELECT * FROM (SELECT b FROM t ORDER BY b NULLS LAST) ORDER BY b DESC NULLS FIRST',
  'SELECT * FROM (SELECT b FROM t ORDER BY b DESC NULLS FIRST) ORDER BY b DESC NULLS FIRST',
  'SELECT * FROM (SELECT c FROM t ORDER BY c, a) ORDER BY c',
  'SELECT * FROM (SELECT c FROM t ORDER BY c, a) ORDER BY c COLLATE NOCASE',
  'SELECT * FROM (SELECT c FROM t ORDER BY c, a) ORDER BY c COLLATE BINARY',
  'SELECT * FROM (SELECT c FROM t ORDER BY c COLLATE BINARY) ORDER BY c COLLATE BINARY',
  'SELECT * FROM (SELECT c FROM t ORDER BY c COLLATE BINARY) ORDER BY c',
  'SELECT * FROM (SELECT b FROM t ORDER BY b + 0) ORDER BY b',
  'SELECT * FROM (SELECT b + 0 AS n FROM t ORDER BY 1) ORDER BY n',
  'SELECT * FROM (SELECT a FROM t ORDER BY b) ORDER BY a',
  'SELECT b, count(*) FROM (SELECT b FROM t ORDER BY b) GROUP BY b',
  'SELECT b, count(*) FROM (SELECT b FROM t ORDER BY b DESC) GROUP BY b',
  'SELECT b, count(*) FROM (SELECT b FROM t ORDER BY b DESC) GROUP BY b ORDER BY b',
  'SELECT DISTINCT b FROM (SELECT b FROM t ORDER BY b)',
  'SELECT DISTINCT b, a FROM (SELECT b, a FROM t ORDER BY a, b)',
  'SELECT max(b) FROM (SELECT b FROM t ORDER BY b)',
  'SELECT min(b) FROM (SELECT b FROM t ORDER BY b DESC)',
  'SELECT * FROM (SELECT x FROM u ORDER BY x) AS s, t WHERE t.a = s.x ORDER BY s.x',
  'SELECT * FROM (SELECT x FROM u ORDER BY x) AS s, k WHERE k.q = s.x ORDER BY s.x, k.p',
  'SELECT * FROM t CROSS JOIN (SELECT x FROM u ORDER BY x) AS s ORDER BY t.a, s.x',
  'SELECT * FROM (SELECT x FROM u GROUP BY x) ORDER BY x',
  'SELECT * FROM (SELECT b, a FROM t ORDER BY b, a) WHERE b = 3 ORDER BY a',
  // The rows of a table are computed before what orders them, so that an ORDER BY reads a result with a query.
  'SELECT * FROM (SELECT a, (SELECT q.b) AS y FROM t AS q ORDER BY 2, y)',
  'SELECT * FROM (SELECT 1), (SELECT a, (SELECT q.b) AS y FROM t AS q ORDER BY 2, y)',
  'SELECT * FROM (SELECT 1), (SELECT a, (SELECT q.b) AS y FROM t AS q ORDER BY y LIMIT 5)',
  'SELECT * FROM (SELECT 1), (SELECT b, (SELECT q.b) AS y FROM t AS q GROUP BY b ORDER BY y)',
];

// The rows in a table are searched by an index over them, where no table around them gives their query its values.
const searched = [
  'SELECT * FROM t LEFT JOIN (SELECT x, y, z FROM u) AS s ON s.x = t.b AND s.y = t.a',
  'SELECT s.z FROM t CROSS JOIN (SELECT x, y, z FROM u) AS s WHERE s.x = t.b',
  'SELECT * FROM t CROSS JOIN (SELECT x, y FROM u) AS s WHERE s.x = t.b AND s.y > 2',
  'SELECT * FROM t CROSS JOIN (SELECT x, y FROM u) AS s WHERE s.x = t.c',
  'SELECT * FROM u CROSS JOIN (SELECT c FROM t) AS s WHERE s.c = u.y',
  "SELECT * FROM u CROSS JOIN (SELECT c FROM t) AS s WHERE s.c = u.y || 'b'",
  'SELECT * FROM t CROSS JOIN (SELECT +x AS x FROM u) AS s WHERE s.x = t.b',
  "SELECT * FROM (SELECT '3' AS n) CROSS JOIN (SELECT +x AS x FROM u) AS s WHERE s.x = n",
  'SELECT * FROM t RIGHT JOIN (SELECT x, y FROM u) AS s ON s.x = t.b AND s.y = t.a',
  'SELECT a, (SELECT count(*) FROM u CROSS JOIN (SELECT q FROM k WHERE k.q < t.b) AS s WHERE s.q = u.x) FROM t',
  'SELECT a, (SELECT count(*) FROM u CROSS JOIN (SELECT q FROM k) AS s WHERE s.q = u.x AND s.q = t.b) FROM t',
];

// What a column of such a query is, of which SQLite knows less than of one of a table.
const types = [
  'SELECT typeof(r), r FROM (SELECT r FROM t)',
  'SELECT typeof(r), typeof(s.r + 0) FROM u CROSS JOIN (SELECT r FROM t) AS s WHERE z < 3',
  'SELECT json_array(j), json_type(j) FROM (SELECT json_array(a) AS j FROM t LIMIT 3)',
  'SELECT json_array(s.j) FROM k CROSS JOIN (SELECT json_array(a) AS j FROM t LIMIT 3) AS s',
  // No JSON is JSON any more behind a query that stands on its own, wherever that has it from.
  "SELECT json_array(v) FROM (SELECT DISTINCT value AS v FROM json_each('[[1], {\"a\": 2}]'))",
  "SELECT json_group_array(v) FROM (SELECT value AS v FROM json_each('[[1], [2]]') LIMIT 2)",
  'SELECT (SELECT json_array(y) FROM (SELECT json_group_array(t.b) AS y)) FROM t',
  "SELECT json_array(x) FROM (SELECT json_array(a) AS x FROM t UNION SELECT json('[2]') ORDER BY 1 LIMIT 3)",
  "SELECT json_array(column1) FROM (VALUES (json('[1]')), (json('[2]')))",
  "SELECT json_array((VALUES (json('[2]')), (json('[1]'))))",
  "SELECT json_array((SELECT json('[2]') UNION VALUES (json('[3]')), (json('[1]')) ORDER BY 1))",
  "SELECT x = '3', y = '3', x || y FROM (SELECT x, y FROM u)",
  "SELECT c = 'a', c IN ('A') FROM (SELECT c FROM t)",
  "SELECT c = 'a' FROM (SELECT c || '' AS c FROM t)",
  "SELECT c = 'a' FROM (SELECT c COLLATE BINARY AS c FROM t)",
  "SELECT * FROM (SELECT c || '' AS c FROM t) AS s JOIN (SELECT c FROM t) AS q ON s.c = q.c",
  // A column without an affinity is not the same to SQLite as a value without one.
  'SELECT b FROM t WHERE b = (SELECT column1 FROM (VALUES (NULL))) ORDER BY 1',
  'SELECT b FROM t AS q WHERE b = (SELECT s.y FROM (SELECT abs(q.b) AS y) AS s) ORDER BY 1',
  'SELECT b FROM t WHERE b = (SELECT abs(3)) ORDER BY 1',
  "SELECT * FROM u WHERE x = 1 OR x = (SELECT s.column2 FROM (VALUES (1, 2)) AS s)",
  // The types of a query behind FROM come up only behind the expressions beside it, so that a query over a query within
  // them knows neither the affinity nor the collation of its columns.
  `SELECT (SELECT count(*) FROM (SELECT o.x AS y FROM t LIMIT 5) AS s WHERE s.y = '2')
    FROM (SELECT a AS x FROM t) AS o`,
  "SELECT (SELECT count(*) FROM (SELECT t.a AS y FROM k) AS s WHERE s.y = '2') FROM t",
  'SELECT (SELECT count(*) FROM (SELECT o.c AS y FROM k) AS s WHERE s.y = 3) FROM (SELECT +a AS c FROM t) AS o',
  "SELECT (SELECT count(*) FROM (SELECT o.c AS y FROM k) AS s WHERE s.y = 'a') FROM (SELECT c FROM t) AS o",
  "SELECT (SELECT count(*) FROM (SELECT +o.c AS y FROM k) AS s WHERE s.y = 'a') FROM (SELECT c FROM t) AS o",
  `SELECT (SELECT count(*) FROM (SELECT o.c COLLATE NOCASE AS y FROM k) AS s WHERE s.y = 'a')
    FROM (SELECT c FROM t) AS o`,
  "SELECT (SELECT count(*) FROM (SELECT o.c AS y FROM k) AS s WHERE s.y = 'a') FROM t AS o",
  "SELECT a FROM (SELECT b AS x, a FROM t) AS o WHERE (SELECT count(*) FROM (SELECT o.x AS y) AS s WHERE s.y = '2')",
  "SELECT (SELECT y IN ('a', 'b') FROM (SELECT o.c AS y)) FROM (SELECT c FROM t) AS o",
];

// A FULL JOIN gives the values of its right side the affinity of the left one without applying it, so that 1 and 1.0 can
// be one group of a column of texts. What tells them apart cannot be asked of each row then.
const numbersAmongTextsSetup = [
  'CREATE TABLE l(x TEXT)',
  "INSERT INTO l VALUES ('q')",
  'CREATE TABLE r(x)',
  "INSERT INTO r VALUES (1), (1.0), ('z')",
  'CREATE VIEW both AS SELECT x FROM l FULL JOIN r USING (x)',
  'CREATE VIEW over_both AS SELECT x FROM both',
];

const numbersAmongTexts = [
  ['', '(SELECT x FROM l FULL JOIN r USING (x))'],
  ['', '(SELECT x FROM (SELECT x FROM l FULL JOIN r USING (x)) LIMIT 9)'],
  ['', '(SELECT x FROM l UNION ALL SELECT x FROM both)'],
  ['', '(SELECT x COLLATE NOCASE AS x FROM both)'],
  ['', '(SELECT CAST(x AS TEXT) AS x FROM both)'],
  ['', '(SELECT x FROM r FULL JOIN l USING (x))'],
  ['', '(SELECT x FROM l LEFT JOIN r USING (x))'],
  ['', 'both'],
  ['', 'over_both'],
  ['', 'l JOIN both USING (x)'],
  ['', 'l LEFT JOIN (SELECT x AS y FROM both) ON true'],
  ['WITH o AS (SELECT x FROM l FULL JOIN r USING (x))', 'o'],
  ['WITH o AS MATERIALIZED (SELECT x FROM l FULL JOIN r USING (x))', 'o'],
].flatMap(([common, source]) =>
  [
    'length(x) = 1',
    "typeof(x) = 'real'",
    "x || '' = '1'",
    "x = CAST('1' AS TEXT)",
    "x IN ('1', 'q')",
    "CAST('1' AS TEXT) IN (x, 'q')",
    "x = 'q'",
    'x IS NOT NULL',
  ].map((condition) => `${common} SELECT x, count(*) FROM ${source} GROUP BY x HAVING ${condition}`));

const reversed = [
  'PRAGMA reverse_unordered_selects = ON',
  'SELECT * FROM (SELECT a FROM t)',
  'SELECT * FROM (SELECT a FROM t ORDER BY b)',
  'SELECT * FROM (SELECT a FROM t ORDER BY b LIMIT 5)',
  'SELECT * FROM k CROSS JOIN (SELECT x FROM u) AS s',
  'SELECT * FROM k CROSS JOIN (SELECT x FROM u ORDER BY z) AS s',
  'SELECT * FROM (SELECT x FROM u) AS s, t WHERE t.a = s.x',
  'SELECT * FROM (VALUES (1), (2), (3))',
  'PRAGMA reverse_unordered_selects = OFF',
];

// What SQLite reckons with around a query doubles with each level, and wraps around at the eleventh, where it takes
// another table for the outer one.
const nestedSetup = ['CREATE TABLE one(b)', 'INSERT INTO one VALUES (1)', 'CREATE TABLE more(a, b)', 'ANALYZE'];

const nested = [1, 9, 10, 11, 12, 16].map((count) =>
  `${'SELECT DISTINCT ('.repeat(count)}SELECT 3 FROM (SELECT b FROM one) JOIN more${') FROM one'.repeat(count)}`);

export const plannerDerivedQueryCases = createPlannerCases([
  { name: 'a query behind FROM', statements: alone, setup: setup },
  { name: 'joins of queries behind FROM', statements: joined, setup: setup },
  { name: 'queries behind FROM within expressions', statements: withinExpressions, setup: setup },
  { name: 'joins in parentheses', statements: inParentheses, setup: setup },
  { name: 'the order of a query behind FROM', statements: ordered, setup: setup },
  { name: 'searches over a query behind FROM', statements: searched, setup: setup },
  { name: 'the types of a query behind FROM', statements: types, setup: setup },
  { name: 'groups of texts with numbers among them', statements: numbersAmongTexts, setup: numbersAmongTextsSetup },
  { name: 'queries behind FROM from the last row on', statements: reversed, setup: setup },
  { name: 'estimates of queries deep in each other', statements: nested, setup: nestedSetup },
]);
