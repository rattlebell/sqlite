import { LOG, createChangeCases, noteBy, takeBack } from '../../planner/change-topics.mjs';
import { createPlannerCases, createStatementCases } from '../../planner/sessions.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';

// Queries behind FROM that go up into the one around them, and those that stay for a reason of their own.

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b INT, c TEXT COLLATE NOCASE)',
  `WITH RECURSIVE s(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM s WHERE n < 25)
    INSERT INTO t SELECT n, n % 7, char(65 + n % 9 + n % 2 * 32) FROM s`,
  "INSERT INTO t VALUES (40, NULL, NULL), (41, 3, 'b')",
  'CREATE TABLE u(x INT, y TEXT, z)',
  `WITH RECURSIVE s(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM s WHERE n < 20)
    INSERT INTO u SELECT n % 6, char(97 + n % 5), n FROM s`,
  "INSERT INTO u VALUES (NULL, 'n', 0), (3, NULL, NULL), (40, 'B', 1.5)",
  'CREATE TABLE w(p INTEGER PRIMARY KEY, q TEXT)',
  "INSERT INTO w VALUES (1, 'a'), (2, 'b'), (3, 'c')",
  'CREATE INDEX t_b ON t(b)',
  'CREATE INDEX t_c ON t(c)',
  'CREATE INDEX u_x ON u(x)',
  'CREATE VIEW above(a, b1, c) AS SELECT a, b + 1, c FROM t WHERE a > 1',
  'CREATE VIEW both(k, s) AS SELECT a, c FROM t UNION ALL SELECT p, q FROM w',
  'CREATE VIEW twice(s, c) AS SELECT b1 + a, c FROM above WHERE b1 IS NOT NULL',
  'CREATE VIEW pairs(a, y) AS SELECT t.a, u.y FROM t JOIN u ON t.a = u.x',
];

const goingUp = [
  'SELECT a FROM (SELECT a, b FROM t WHERE a > 1) AS s WHERE b IS NOT NULL',
  'SELECT * FROM above WHERE b1 = 3',
  'SELECT * FROM twice WHERE s > 20',
  'SELECT * FROM pairs WHERE a = 2',
  'SELECT * FROM above, u WHERE above.a = u.x',
  'SELECT * FROM above AS one, above AS two WHERE one.a = two.b1',
  'SELECT * FROM w, pairs, above WHERE pairs.a = w.p AND above.a = w.p',
  'SELECT * FROM (SELECT * FROM (SELECT * FROM (SELECT a, b FROM t) WHERE b > 1) WHERE a > 1) ORDER BY a DESC',
  'SELECT a FROM (SELECT a FROM t ORDER BY b)',
  'SELECT a FROM (SELECT a FROM t LIMIT 3)',
  'SELECT a FROM (SELECT a, b FROM t ORDER BY b, a LIMIT 3)',
  'SELECT a FROM (SELECT a FROM t LIMIT 3) ORDER BY a DESC',
  'SELECT s.b, count(*) FROM (SELECT b, a FROM t) AS s GROUP BY s.b HAVING count(*) > 3',
  'SELECT count(*), max(b1) FROM above',
  'SELECT DISTINCT b FROM (SELECT b, a FROM t)',
  'SELECT a FROM t WHERE a IN (SELECT a FROM above) AND b < 2',
  'SELECT a, (SELECT max(b1) FROM above WHERE above.a < t.a) FROM t',
  'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM (SELECT x FROM u WHERE z > 3) WHERE x = a)',
  'WITH c AS (SELECT a, b FROM t WHERE a > 1) SELECT * FROM c WHERE b = 1',
  'WITH c AS NOT MATERIALIZED (SELECT a, b FROM t WHERE a > 1) SELECT * FROM c, c AS d WHERE c.a = d.b',
  'SELECT * FROM t JOIN (u JOIN w ON u.x = w.p) ON t.a = u.x',
  // Where the rows come from a routine, a query over it goes up too.
  'SELECT * FROM (SELECT * FROM (VALUES (1, 2), (3, 4))) AS s, t WHERE s.column1 = a',
  // A column that nobody reads is not computed then.
  `SELECT a FROM (SELECT a, ${FAILING} FROM t WHERE a < 3)`,
  `SELECT a FROM (SELECT a, ${FAILING} AS f FROM t WHERE a < 3) WHERE f`,
  `SELECT count(*) FROM (SELECT ${FAILING} FROM t)`,
  // Nor is one for a row that is left out, or that the LIMIT never comes to.
  ...['WHERE a = 1', 'ORDER BY a LIMIT 1'].map((rest) =>
    `SELECT f FROM (SELECT a, abs(-9223372036854775807 - (a = 2)) AS f FROM t) ${rest}`),
  // Each place that names a result computes it for itself.
  'SELECT x = x FROM (SELECT random() AS x FROM t)',
  // A constant takes the place of the column, also beside an aggregate over no row.
  'SELECT one, count(*) FROM (SELECT 1 AS one FROM t WHERE a > 50)',
];

// Each one stays for the condition of `flattenSubquery` with the number beside it, and for that alone. Those of (17)
// ask for something of a UNION ALL.
const staying = [
  ['(3a)', 'SELECT w.p, s.x, s.a FROM w LEFT JOIN (SELECT u.x, t.a FROM u JOIN t ON t.a = u.x) AS s ON s.x = w.p'],
  ['(3d)', 'SELECT DISTINCT w.p, s.x FROM w LEFT JOIN (SELECT x FROM u WHERE z > 3) AS s ON s.x = w.p'],
  ['(4)', 'SELECT b FROM (SELECT DISTINCT b FROM t) WHERE b > 2'],
  ['(7)', 'SELECT a, n FROM (SELECT 3 AS n), t WHERE a = n'],
  ['(8)', 'SELECT s.a, w.q FROM (SELECT a FROM t LIMIT 3) AS s JOIN w'],
  ['(9)', 'SELECT count(*), max(a) FROM (SELECT a FROM t LIMIT 3)'],
  ['(11)', 'SELECT a FROM (SELECT a, b FROM t ORDER BY b, a LIMIT 5) ORDER BY b + 1 DESC, a'],
  ['(13)', 'SELECT a FROM (SELECT a FROM t LIMIT 5) LIMIT 2'],
  ['(14)', 'SELECT a FROM (SELECT a FROM t LIMIT 5 OFFSET 2)'],
  ['(15)', 'SELECT p FROM w UNION ALL SELECT a FROM (SELECT a FROM t LIMIT 3)'],
  ['(16)', 'SELECT b FROM (SELECT a, b FROM t ORDER BY c, a) GROUP BY b'],
  ['(17a)', 'SELECT a FROM (SELECT a FROM t UNION ALL SELECT x FROM u EXCEPT SELECT p FROM w) WHERE a < 9'],
  ['(17b)', 'SELECT n FROM (SELECT max(b) AS n FROM t UNION ALL SELECT b FROM t) WHERE n > 2'],
  ['(17b)', 'SELECT n FROM (SELECT DISTINCT b AS n FROM t UNION ALL SELECT b FROM t) WHERE n > 2'],
  ['(17c)', 'SELECT n FROM (SELECT 5 + 1 AS n UNION ALL SELECT abs(a) FROM t) WHERE n > 20'],
  ['(17d1)', 'SELECT count(*) + 1, max(k) FROM both'],
  ['(17d2)', 'SELECT DISTINCT k FROM both'],
  ['(17e)', `SELECT n FROM (SELECT a AS n FROM t UNION ALL SELECT row_number() OVER (ORDER BY y, z) FROM u)
    WHERE n < 5`],
  ['(17f)', 'SELECT w.p, both.s FROM w LEFT JOIN both ON both.k = w.p'],
  ['(17g)', `SELECT w.p, s.a FROM w JOIN (SELECT t.a FROM t RIGHT JOIN u ON t.a = u.x
    UNION ALL SELECT a FROM t) AS s ON s.a = w.p`],
  ['(17h)', 'SELECT c FROM (SELECT c FROM t UNION ALL SELECT a FROM t) WHERE c > 20'],
  ['(18)', 'SELECT k FROM both ORDER BY k + 1'],
  ['(19)', 'SELECT a FROM (SELECT a FROM t LIMIT 5) WHERE a > 2'],
  ['(20)', 'SELECT k FROM (SELECT a AS k FROM t UNION ALL SELECT p FROM w ORDER BY 1)'],
  ['(21)', 'SELECT DISTINCT b FROM (SELECT b FROM t LIMIT 9)'],
  ['(22)', `WITH RECURSIVE c(n) AS (SELECT p FROM w UNION ALL SELECT CAST(n + 3 AS INT) FROM c WHERE n < 9)
    SELECT n FROM c WHERE n > 4`],
  ['(23)', `WITH RECURSIVE c(n) AS (SELECT p FROM w UNION ALL SELECT n + k FROM c, both WHERE k = n AND n < 9)
    SELECT n FROM c LIMIT 20`],
  ['(25)', 'SELECT n FROM (SELECT a, row_number() OVER (ORDER BY b, a) AS n FROM t) WHERE a > 3'],
  ['(26)', 'SELECT w.p, s.x FROM w RIGHT JOIN (SELECT x FROM u WHERE z > 3) AS s ON s.x = w.p'],
  ['(27a)', 'SELECT w.p, s.a FROM w JOIN (SELECT t.a FROM t RIGHT JOIN u ON t.a = u.x) AS s ON s.a = w.p'],
  ['(28)', 'WITH c AS MATERIALIZED (SELECT a, b FROM t WHERE a > 1) SELECT * FROM c WHERE b = 1'],
  ['a routine beside a merge', 'SELECT k, column1 FROM both JOIN (VALUES (1), (2)) ON column1 = k ORDER BY 1, 2'],
  // `tag-select-0230`: a call is computed for the rows alone that go out.
  ['a call over an order', 'SELECT abs(a) FROM (SELECT a FROM t ORDER BY c, a)'],
];

const optional = [
  'SELECT t.a, s.y FROM t LEFT JOIN (SELECT x, y FROM u WHERE z IS NOT NULL) AS s ON s.x = t.a',
  // A value that is no column of the source counts only where that has a row.
  'SELECT t.a, s.five FROM t LEFT JOIN (SELECT x, 5 AS five FROM u WHERE z > 9) AS s ON s.x = t.a',
  "SELECT t.a, s.w FROM t LEFT JOIN (SELECT x, y || '!' AS w FROM u) AS s ON s.x = t.a WHERE s.w IS NULL",
  "SELECT t.a, s.w FROM t LEFT JOIN (SELECT x, y || '!' AS w FROM u) AS s ON s.x = t.a WHERE s.w > 'b'",
  "SELECT t.a, s.w FROM t LEFT JOIN (SELECT x, coalesce(y, 'none') AS w FROM u) AS s ON s.x = t.a WHERE t.b < 3",
  `SELECT t.a, s.five, s.six FROM t
    LEFT JOIN (SELECT q.*, 6 AS six FROM (SELECT x, 5 AS five FROM u) AS q) AS s ON x = a`,
  'SELECT s.a, s.k, u.y FROM (SELECT a, 9 AS k FROM t WHERE b > 1) AS s RIGHT JOIN u ON s.a = u.x',
  'SELECT s.a, s.k, u.y FROM (SELECT a, 9 AS k FROM t WHERE b > 1) AS s FULL JOIN u ON s.a = u.x',
  'SELECT s.k, count(*) FROM t LEFT JOIN (SELECT x, 5 AS k FROM u) AS s ON s.x = t.a GROUP BY s.k',
  'SELECT t.a, s.k FROM t LEFT JOIN (SELECT x, x + 1 AS k FROM u) AS s ON s.x = t.a ORDER BY s.k, t.a',
  "SELECT t.a, s.q FROM t LEFT JOIN (SELECT p, p AS q FROM w WHERE q <> 'b') AS s ON s.p = t.a WHERE t.a < 5",
  // One row at most for each group, so that a DISTINCT finds nothing twice.
  ...['b + 1', '1', 'b'].flatMap((value) => ['a', 'b'].map((column) =>
    `SELECT count(DISTINCT s.v), min(s.v) FROM t LEFT JOIN (SELECT a, ${value} AS v FROM t) AS s ON s.a = t.a
      GROUP BY t.${column}`)),
  'SELECT t.a, sum(DISTINCT s.v) FROM t LEFT JOIN (SELECT a, b + 1 AS v FROM t) AS s ON s.a = t.a GROUP BY t.a',
  'SELECT t.a, sum(DISTINCT s.v) FROM t LEFT JOIN (SELECT a, 1 AS v FROM t) AS s ON s.a < t.a GROUP BY t.a',
  'SELECT t.b, sum(DISTINCT s.v) FROM t LEFT JOIN (SELECT a, 1 AS v FROM t) AS s ON s.a = t.a GROUP BY t.b',
  // An index leads to a row again behind one that has none, and nobody has gone to the row itself yet.
  'SELECT t.a, s.n FROM t LEFT JOIN (SELECT x + 0 AS n, z FROM u WHERE x > 0) AS s ON s.n = t.a AND s.z > 3',
  'SELECT t.a, s.n FROM t LEFT JOIN (SELECT likely(x) AS n, z FROM u WHERE x > 0) AS s ON s.n >= t.b AND s.z > t.a',
  // The rows of a routine lack one too.
  'SELECT p, column1, column2 FROM w LEFT JOIN (VALUES (3, 4), (3, 5)) ON column1 = p',
  'SELECT p, m, k FROM w LEFT JOIN (SELECT column1 AS m, 1 AS k FROM (VALUES (3, 4), (3, 5))) ON m = p',
  'SELECT p, m, k FROM (SELECT column1 AS m, 1 AS k FROM (VALUES (3, 4), (3, 5))) RIGHT JOIN w ON m = p',
  'SELECT p, m, k FROM (SELECT column1 AS m, 1 AS k FROM (VALUES (3, 4), (9, 5))) FULL JOIN w ON m = p',
  'SELECT DISTINCT column1 FROM (SELECT * FROM (VALUES (1), (1), (2))) WHERE column1 = 1',
];

const compounds = [
  'SELECT * FROM both',
  'SELECT k, s FROM both WHERE k > 1 LIMIT 5',
  'SELECT k, s FROM both ORDER BY k, s',
  'SELECT k, s FROM both ORDER BY k DESC, s LIMIT 3 OFFSET 1',
  'SELECT k + 1 AS n, s FROM both ORDER BY n, 2',
  'SELECT k FROM both UNION ALL SELECT x FROM u',
  'SELECT x FROM u UNION ALL SELECT k FROM both UNION ALL SELECT x FROM u WHERE x > 4',
  'SELECT x FROM u UNION ALL SELECT k FROM both ORDER BY 1 LIMIT 4',
  'SELECT k FROM both EXCEPT SELECT p FROM w',
  'SELECT both.k, u.z FROM both, u WHERE both.k = u.x',
  'SELECT one.k, two.s FROM both AS one, both AS two WHERE one.k = two.k AND one.k < 4',
  'SELECT one.k, two.s FROM both AS one, both AS two WHERE one.k = two.k AND one.k < 4 ORDER BY 1, 2',
  'SELECT k FROM (SELECT k FROM both UNION ALL SELECT k FROM both WHERE k > 9) WHERE k < 11',
  'SELECT k FROM both WHERE k IN (SELECT k FROM both WHERE k < 3)',
  'SELECT a, (SELECT count(*) FROM both WHERE k = a) FROM t WHERE a < 6',
  'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM both WHERE k = a AND s > a) ORDER BY a',
  'SELECT * FROM (SELECT column1 FROM (VALUES (1), (2)) UNION ALL SELECT p FROM w)',
  'SELECT * FROM (SELECT p FROM w UNION ALL VALUES (1), (2))',
];

// An ORDER BY that went up sorts one query of a compound, whose LIMIT counts the rows of all.
const sortedParts = ['LIMIT 3 OFFSET 3', 'LIMIT 3 OFFSET 5', 'LIMIT 5 OFFSET 1', 'LIMIT 2', 'LIMIT 7',
  'LIMIT -1 OFFSET 2', 'LIMIT 0 OFFSET 1', 'LIMIT 3 OFFSET 99', 'LIMIT 1 + 2 OFFSET 1 + 1'].flatMap((limit) => {
  const [sorted, other] = ['SELECT * FROM (SELECT p, q FROM w ORDER BY -p)', 'SELECT p, 0 FROM w WHERE p < 3'];
  return [`${sorted} UNION ALL ${other} ${limit}`, `${other} UNION ALL ${sorted} ${limit}`,
    `${other} UNION ALL ${sorted} UNION ALL ${sorted} UNION ALL ${other} ${limit}`,
    `SELECT * FROM (${sorted} UNION ALL ${sorted}) ${limit}`];
});

// The Bloom filter of a set gets no row of a query that sorts, and none of those behind it.
const [plainSet, sortedSet] = ['SELECT p FROM w', 'SELECT p FROM (SELECT p FROM w ORDER BY -p)'];
const sortedSets = [[plainSet, sortedSet], [sortedSet, plainSet], [plainSet, sortedSet, plainSet],
  [`SELECT * FROM (${plainSet} UNION ALL ${sortedSet})`, plainSet], [sortedSet, 'SELECT DISTINCT p FROM w'],
  [sortedSet, 'VALUES (1), (2)'], [plainSet, 'SELECT p FROM w WHERE p <> t.a', sortedSet, plainSet],
].flatMap((parts) => {
  const set = parts.join(' UNION ALL ');
  return [`SELECT a FROM t WHERE b IN (${set})`, `SELECT b IN (${set}), a IN (${set}) FROM t`];
});

// What compares by a column of the query does so by its collation and its type, whatever takes its place.
const types = [
  "SELECT c = 'B', c < 'b' FROM (SELECT c FROM t)",
  "SELECT d = 'B' FROM (SELECT c || '' AS d FROM t)",
  "SELECT d = 'B' FROM (SELECT c COLLATE BINARY AS d FROM t)",
  "SELECT a FROM (SELECT a, y COLLATE NOCASE AS d FROM t JOIN u ON a = x) WHERE d = 'B'",
  "SELECT s FROM both WHERE s = 'B'",
  'SELECT DISTINCT d FROM (SELECT c || c AS d FROM t)',
  "SELECT n = '5', n < '30' FROM (SELECT a + 0 AS n FROM t)",
  "SELECT n = '5', typeof(n) FROM (SELECT a AS n FROM t)",
  "SELECT n = 5 FROM (SELECT CAST(a AS TEXT) AS n FROM t)",
  "SELECT true = v, v IS TRUE, typeof(v) FROM (SELECT true AS v, a FROM t)",
  // A rowid leaves the collation to the other side, so that an index with another one is of use.
  'SELECT w.q FROM w JOIN (SELECT a AS n FROM t) ON n = q',
  'SELECT n, t.c FROM (SELECT p AS n FROM w) CROSS JOIN t ON t.c = n',
  'SELECT n FROM (SELECT p AS n FROM w) WHERE (n, 1) IN (SELECT c, 1 FROM t)',
  "SELECT n FROM (SELECT p AS n FROM w) CROSS JOIN t WHERE t.c BETWEEN n AND 'b' AND t.a < 4",
];

const orders = [
  // Nobody sees the order there.
  'SELECT count(*) FROM (SELECT a FROM t ORDER BY b)',
  'SELECT s.a, w.p FROM w, (SELECT a FROM t ORDER BY b) AS s WHERE s.a = w.p',
  'SELECT s.a, w.p FROM (SELECT DISTINCT a FROM t ORDER BY b) AS s, w ORDER BY s.a, w.p',
  'SELECT max(m) FROM (SELECT max(b) AS m FROM t GROUP BY a ORDER BY b)',
  'SELECT m FROM (SELECT max(b) AS m FROM t GROUP BY c ORDER BY c) ORDER BY m',
  // Here somebody does.
  'SELECT group_concat(m) FROM (SELECT max(a) AS m FROM t GROUP BY c ORDER BY 1)',
  'SELECT group_concat(a) FROM (SELECT DISTINCT a, b FROM t ORDER BY b, a DESC), w',
  `WITH RECURSIVE c(n, d) AS (SELECT 1, 1 UNION ALL SELECT n * 2 + k, d + 1 FROM c, (SELECT 0 AS k UNION SELECT 1)
    WHERE d < 4 ORDER BY 2 DESC, 1) SELECT n, p FROM c, w`,
  'SELECT m FROM (SELECT max(b) AS m FROM t GROUP BY c ORDER BY c)',
  'SELECT a FROM (SELECT DISTINCT a FROM t ORDER BY b, a LIMIT 4) ORDER BY a',
  'SELECT a FROM t WHERE a IN (SELECT DISTINCT a FROM (SELECT a, b FROM t ORDER BY c) WHERE b = 2)',
  'SELECT EXISTS (SELECT a FROM (SELECT a FROM t ORDER BY b, c))',
  'SELECT p FROM w WHERE EXISTS (SELECT a FROM (SELECT a FROM t ORDER BY b, c) WHERE a = p)',
];

// A column of a query around that gathers its rows is a value there, and no term of the inner query equals it then.
const underAggregates = [
  `SELECT b, (SELECT count(*) FROM (SELECT t.b AS n FROM w) GROUP BY n ORDER BY t.b) FROM t GROUP BY b`,
  `SELECT b FROM t GROUP BY b HAVING b IN (SELECT 1 FROM (SELECT t.b AS n FROM w) GROUP BY n ORDER BY t.b LIMIT 3)`,
  `SELECT count((SELECT count(*) FROM (SELECT t.a AS n FROM w) GROUP BY n ORDER BY t.a)) FROM t`,
  `SELECT b, (SELECT DISTINCT n FROM (SELECT t.b AS n FROM w) ORDER BY t.b) FROM t GROUP BY b`,
  // Here it still is one.
  `SELECT a, (SELECT count(*) FROM (SELECT t.a AS n FROM w) GROUP BY n ORDER BY t.a) FROM t`,
  `SELECT count(*) FROM t WHERE (SELECT count(*) FROM (SELECT t.a AS n FROM w) GROUP BY n ORDER BY t.a) > 1`,
];

// A function that goes by the order keeps it, also one that nobody computes, since the query around it gives one row.
const ordersOfNobody = ['SELECT 1 ORDER BY json_group_array(s.b)', 'SELECT max(p) FROM w ORDER BY 1, group_concat(s.b)',
  'SELECT x FROM (SELECT 1 AS x ORDER BY group_concat(s.b))', 'SELECT 1 ORDER BY max(s.b)',
  'SELECT p FROM w WHERE EXISTS (SELECT 1 ORDER BY group_concat(s.b))', 'SELECT group_concat(p) FROM w'].map((query) =>
  `SELECT count((${query})) FROM w, (SELECT t.b FROM t, w AS o ORDER BY t.b) AS s`);

// A value over a row that can be lacking stands in the row of a group with all such values in it, and they share their
// queries.
const queriesOfValues = ['(SELECT 1)', 'a IN (SELECT x FROM u)', '(SELECT max(z) FROM u WHERE x = a)'];
const partsOfValues = queriesOfValues.flatMap((query) => {
  const joined = `FROM w LEFT JOIN (SELECT n < a AS m, n FROM (SELECT ${query} AS n, a FROM t WHERE a < 9)) AS s ON p`;
  return [`SELECT count(*), 1 ${joined} HAVING m`, `SELECT count(*), n, m, n ${joined}`,
    `SELECT sum(m), n, m ${joined} GROUP BY q`, `SELECT count(*), n ${joined} GROUP BY n ORDER BY m, 2`,
    `SELECT count(*), p + m ${joined} + 1 GROUP BY p`];
});

// Each place that reads such a value has one of its own there, and all of them still count as the same expression, but
// not where the value is over a query and is gathered.
const readsOfLackingValue = [
  'count(*) FROM w GROUP BY v ORDER BY v', 'count(*) FROM w GROUP BY v, p ORDER BY v, p',
  'sum(DISTINCT p + v) + sum(DISTINCT p + v) FROM w', 'p FROM w WHERE p = v AND p > v OR p = v AND p < 4',
];
const readsOfSameValue = [
  ...readsOfLackingValue, 'DISTINCT v FROM w ORDER BY v',
  'sum(1) OVER w1 - count(v) OVER w1 FROM w WINDOW w1 AS (PARTITION BY v ORDER BY v)',
  'sum(1) OVER w1 + 1 FROM w WINDOW w1 AS (PARTITION BY v) ORDER BY sum(1) OVER w1',
];
const sameLackingValues = [
  ['a + 1', readsOfSameValue], ['7', readsOfSameValue], ['(SELECT 7)', readsOfLackingValue],
].flatMap(([value, reads]) => reads.flatMap((read) => ['', 'GROUP BY q'].map((rest) =>
  `SELECT count(v) > 0, (SELECT ${read}) IS NULL
    FROM w LEFT JOIN (SELECT a, ${value} AS v FROM t) AS s ON p = a ${rest}`)));

// SQLite compares the windows of such a query while the value is still a column, so one over a query is the same too.
// Those of a set it compares once more as it copies the set, before the value goes up there.
const sameRaisedValues = ['a + 1', '(SELECT 7)', '(SELECT max(z) FROM u WHERE x = a) + 1'].flatMap((value) =>
  readsOfSameValue.flatMap((read) => ['', 'w LEFT JOIN'].flatMap((join) =>
  {
    const from = `${join} (SELECT a, ${value} AS v FROM t) AS s ${join && 'ON p = a'}`;
    const query = `SELECT (SELECT ${read}) IS NULL FROM ${from}`;

    return [query, `SELECT count(*) FROM u WHERE x - 1 IN (${query})`];
  })));

// The copy of a result that a term names was made before the query went up, so a function of a query around that came
// up with it is the same one in both.
const raisedCalls = ['sum(o.b)', 'sum(o.b) + (SELECT 1)', 'total((SELECT o.b)) || a'].flatMap((value) => [
  'n FROM s GROUP BY n ORDER BY 1', 'n FROM s GROUP BY n, a ORDER BY 1, a', 'DISTINCT n FROM s ORDER BY 1',
  'n FROM s ORDER BY 1, n LIMIT 2', 'n FROM s GROUP BY sum(o.b) ORDER BY 1', 'n FROM s GROUP BY n ORDER BY sum(o.b)',
  'count(*) OVER (ORDER BY n) FROM s ORDER BY 1', 'count(*) OVER (ORDER BY n) AS m FROM s ORDER BY m, n',
  'count(*) OVER (ORDER BY n), (SELECT count(*) OVER (ORDER BY n) FROM w ORDER BY 1) FROM s ORDER BY 1, 2',
].flatMap((read) => ['EXISTS', '1 IN'].map((test) =>
  `SELECT ${test} (SELECT ${read.replace('FROM s', `FROM (SELECT ${value} AS n, a FROM t WHERE a < 4) AS s`)})
    FROM t AS o`)));

// A column of a query that went up does not ask an index over JSON for more than its text.
const jsonOfIndexes = [
  'SELECT json_array(json(a)) FROM j ORDER BY json(a)',
  'SELECT json_array(o) FROM objects ORDER BY o',
  'SELECT json_array(o) FROM (SELECT json(a) AS o FROM j INDEXED BY j_a)',
  'SELECT json_array(o) FROM (SELECT DISTINCT json(a) AS o FROM j)',
  'SELECT json_group_array(o), json_array(json_group_array(o)) FROM objects',
  'SELECT json_array((SELECT o FROM objects ORDER BY o LIMIT 1))',
  // An aggregate that one place asks for JSON and another one does not is computed twice.
  'SELECT r, json_group_object(1, r) FROM rows_of GROUP BY r',
  'SELECT r, json_array(r), count(r) FROM rows_of GROUP BY r',
];
const jsonSetup = [
  'CREATE TABLE j(a, b)',
  'CREATE INDEX j_a ON j(json(a))',
  `INSERT INTO j VALUES ('[1]', 2), ('{"x":3}', 4), ('[ 5 ]', 4)`,
  'CREATE VIEW objects AS SELECT json(a) AS o, b FROM j',
  `CREATE VIEW rows_of AS SELECT (SELECT group_concat(b ORDER BY b) FROM j AS i WHERE i.b = j.b
    HAVING group_concat(b ORDER BY b) > 1) AS r FROM j`,
];

// A value that comes from a query behind FROM has lost its subtype, whether that query went up or stands in a routine.
const subtypes = [
  ...['json_array(p)', '+json_array(p) COLLATE NOCASE', 'likely(json_array(p))', 'CASE WHEN p THEN json_array(p) END']
    .map((value) => `SELECT json_array(j) FROM (SELECT ${value} AS j FROM k)`),
  ...['+j', 'likely(j)', 'coalesce(j, 1)', '(SELECT j)', 'json(j)', 'j, json_array(1)'].map((read) =>
    `SELECT json_array(${read}) FROM (SELECT json_array(p) AS j FROM k)`),
  'SELECT json_array(json_array(1), j) FROM (SELECT json_array(1) AS j)',
  'SELECT json_array(j, j) FROM k LEFT JOIN (SELECT p AS q, json_array(p) AS j FROM k WHERE p > 1) ON p = q',
  'SELECT json_array(i) FROM (SELECT j AS i FROM (SELECT json_array(p) AS j FROM k))',
  'SELECT json_group_array(j), json_group_array(j ORDER BY j DESC) FROM (SELECT json_array(p) AS j FROM k)',
  'SELECT json_array(j) FROM (SELECT json_array(p) AS j FROM k) GROUP BY j',
  'SELECT (SELECT json_array(j) FROM (SELECT json_group_array(p) AS j)) FROM k',
  // A virtual column has the subtype of its expression, which no routine hands on.
  'SELECT json_array(j) FROM (SELECT j FROM g)',
  'SELECT json_array(j) FROM (SELECT j FROM g LIMIT 1), k',
  'SELECT json_array(j) FROM (SELECT j FROM (SELECT j FROM g) LIMIT 1), k',
  'SELECT json_array(j) FROM (SELECT j, count(*) FROM g)',
  'SELECT (SELECT json_array(j) FROM (SELECT g.j)) FROM g',
  "SELECT json_array(value) FROM (SELECT value FROM json_each('[[1],2]') LIMIT 3), k",
];
const subtypeSetup = [
  'CREATE TABLE k(p)',
  'INSERT INTO k VALUES (1), (2)',
  'CREATE TABLE g(a, j AS (json(a)))',
  "INSERT INTO g VALUES ('[1]')",
];

// The same for the JSON that a table-valued function gives.
const ofEach = (name = 'value', rest = '') => `SELECT ${name} AS v FROM json_each('[[1],[2]]') ${rest}`;
const jsonOfEach = [
  // What ends the query behind FROM, and what ends the one around it.
  ...[[], ['LIMIT 1'], ['ORDER BY 1'], ['WHERE key > 0'], ['GROUP BY 1'],
    ["UNION ALL SELECT value FROM json_each('[[3]]')"], ['', 'CROSS JOIN k'], ['', 'LEFT JOIN k'],
    ['', 'FULL JOIN k ON x = 7'], ['LIMIT 5', 'ORDER BY v DESC'], ['', 'ORDER BY v DESC'], ['', 'LIMIT 1']]
    .map(([inside = '', around = '']) => `SELECT json_array(v) FROM (${ofEach('value', inside)}) ${around}`),
  ...['', 'LIMIT 1', 'ORDER BY 1'].map((rest) => `SELECT json_group_array(v) FROM (${ofEach('value', rest)})`),
  ...['DISTINCT value', '+value', 'value COLLATE nocase', '(value)']
    .map((value) => `SELECT json_array(v) FROM (${ofEach(value)})`),
  `SELECT DISTINCT json_array(v) FROM (${ofEach()})`,
  `SELECT json_group_array(v) FROM (${ofEach()}) GROUP BY v`,
  `SELECT json_array(max(v)) FROM (${ofEach()})`,
  ...['CROSS', 'LEFT'].map((join) => `SELECT json_array(v) FROM k ${join} JOIN (${ofEach()})`),
  ...['w', 'ww'].map((view) => `SELECT json_array(v) FROM ${view}`),
  'SELECT json_group_array(v) FROM w',
  ...['json_array(v)', 'json_group_array(v)'].map((read) => `WITH c AS (${ofEach()}) SELECT ${read} FROM c`),
  `WITH c AS MATERIALIZED (${ofEach()}) SELECT json_array(v) FROM c`,
  `WITH c AS (${ofEach()}) SELECT json_array(c.v, d.v) FROM c, c AS d`,
  'SELECT json_array(v) FROM (SELECT value AS v FROM t, json_each(t.b))',
  "SELECT json_array(v) FROM (SELECT value AS v FROM json_each('[[[1]],[[2]]]')) WHERE v <> 3",
  'SELECT json_array(v) FROM (SELECT json(b) AS v FROM t)',
  `SELECT json_array(v) FROM (SELECT v FROM (${ofEach()}) LIMIT 5)`,
  `SELECT json_array(v) FROM (SELECT v FROM (${ofEach('DISTINCT value')}))`,
  `SELECT json_array(v) FROM (SELECT v FROM (${ofEach('value', 'LIMIT 5')}) LIMIT 5)`,
  'SELECT (SELECT json_array(v) FROM (SELECT value AS v FROM json_each(t.b))) FROM t',
  ...['', 'ORDER BY key'].map((order) => `SELECT a, (SELECT json_group_array(v)
    FROM (SELECT value AS v FROM json_each('[' || t.b || ']') ${order})) FROM t`),
];
const jsonOfEachSetup = [
  'CREATE TABLE t(a, b)',
  "INSERT INTO t VALUES (1, '[1]'), (2, '[2]')",
  'CREATE TABLE k(x)',
  'INSERT INTO k VALUES (7), (8)',
  `CREATE VIEW w AS ${ofEach()}`,
  'CREATE VIEW ww AS SELECT v FROM w',
];

// SQLite looks for the types of the queries behind FROM last, so that a query over a query within an expression does
// not know those of the columns around it. But where it went up it compares the columns themselves, which have theirs.
const lateTypes = [
  ...["s.y = '2'", "'2' = s.y", "s.y IN ('2', '4')", "s.y IN (SELECT '2')", "'2' IN (SELECT s.y)", "+s.y = '2'",
    "s.y BETWEEN '2' AND '3'", "(s.y, 1) = ('2', 1)", "(SELECT s.y) = '2'", "CASE s.y WHEN '2' THEN 5 ELSE 6 END"]
    .map((value) => `SELECT (SELECT ${value} FROM (SELECT o.x AS y FROM k) AS s) FROM (SELECT a AS x FROM t) AS o`),
  ...["s.y = 'a'", "s.y IS 'a'", "+s.y = 'a'", "CAST(s.y AS TEXT) = 'a'", "s.y BETWEEN 'a' AND 'a'",
    "s.y IN ('a', 'z')", "'a' IN (SELECT s.y)", "'a' IN (s.y)", "(+s.y, 1) < ('b', 1)", "(SELECT s.y, 1) = ('a', 1)",
    "s.y COLLATE BINARY = 'a'", "'a' COLLATE BINARY = s.y", "max(s.y, 'a')", "min('a', s.y)", "nullif(s.y, 'a')",
    "s.y || '' = 'a'", "CASE s.y WHEN 'a' THEN 5 ELSE 6 END", 's.y = 3']
    .map((value) => `SELECT (SELECT ${value} FROM (SELECT o.x AS y FROM k) AS s) FROM (SELECT c AS x FROM t) AS o`),
  "SELECT (SELECT s.y = '2' FROM (SELECT o.x AS y FROM k LIMIT 5) AS s, k) FROM (SELECT a AS x FROM t) AS o",
  'SELECT (SELECT count(*) FROM (SELECT o.x AS y FROM k) AS s, k WHERE s.y = k.q) FROM (SELECT c AS x FROM t) AS o',
  'SELECT (SELECT count(*) FROM (SELECT o.x AS y FROM k) AS s, k WHERE s.y = k.p) FROM (SELECT a AS x FROM t) AS o',
  `SELECT (SELECT count(*) FROM k LEFT JOIN (SELECT o.x AS y FROM k) AS s ON s.y = '2')
    FROM (SELECT a AS x FROM t) AS o`,
  `SELECT (SELECT group_concat(s.y = 'a') FROM (SELECT o.x AS y FROM k UNION ALL SELECT o.x FROM k) AS s)
    FROM (SELECT c AS x FROM t) AS o`,
  `SELECT (SELECT r.z = '2' FROM (SELECT s.y AS z FROM (SELECT o.x AS y FROM k) AS s) AS r)
    FROM (SELECT a AS x FROM t) AS o`,
  `SELECT (SELECT z = 'a' FROM (SELECT DISTINCT y AS z FROM (SELECT o.x AS y FROM k) AS s))
    FROM (SELECT c AS x FROM t) AS o`,
  `SELECT x FROM (SELECT a AS x FROM t) AS o
    WHERE EXISTS (SELECT 1 FROM (SELECT o.x AS y FROM k) AS s WHERE s.y = '2')`,
];
const lateTypeSetup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, c TEXT COLLATE NOCASE)',
  "INSERT INTO t VALUES (1, 'a'), (2, 'A'), (3, '3')",
  'CREATE TABLE k(p, q TEXT)',
  'CREATE INDEX k_p ON k(p)',
  'CREATE INDEX k_q ON k(q)',
  "INSERT INTO k VALUES (1, 'A'), (2, 'a'), ('2', '2')",
];

// SQLite takes no function whose arguments hold a query for the same as another one, so neither two copies of a value
// that is such a function of the query around.
const overQueries = ['sum((SELECT t.b))', 'sum(t.b) FILTER (WHERE t.a IN (SELECT 1))', 'sum(t.b)'].flatMap((value) => [
  '1 FROM s GROUP BY 1 HAVING group_concat(p ORDER BY n) ORDER BY group_concat(p ORDER BY n)',
  '1 FROM s GROUP BY n ORDER BY n',
  'count(*) FROM s GROUP BY n, p ORDER BY n, p',
  'p FROM s WHERE (p = n AND p > 1) OR (p = n AND p < 1)',
  'sum(DISTINCT p + n) + sum(DISTINCT p + n) FROM s',
  'sum(DISTINCT p + n) AS o FROM s GROUP BY 1 = 2 ORDER BY 1',
  'count(*) FROM s GROUP BY p, n HAVING n > 1',
  'count(*) FROM s JOIN u ON x = p GROUP BY x, n HAVING n = 7',
  'group_concat(DISTINCT p + n ORDER BY p + n) FROM s',
].map((query) => `SELECT (SELECT ${query.replace('FROM s', `FROM (SELECT p, ${value} AS n FROM w) AS s`)}) FROM t`));

// A compound that SQLite orders from outside has the names of its first query in there, whatever it is called by.
const orderedOutside = [
  `WITH c(n) AS (SELECT b FROM t UNION SELECT 2 ORDER BY 1 COLLATE rtrim)
    SELECT n, x FROM c, (SELECT +x AS x FROM u) WHERE n = x`,
  'SELECT n, s FROM (SELECT p AS n, q AS s FROM w UNION SELECT a, c FROM t ORDER BY s COLLATE BINARY) WHERE n < 5',
  'SELECT n FROM (SELECT p AS n FROM w UNION SELECT x FROM u ORDER BY n COLLATE NOCASE LIMIT 3)',
  'SELECT max(n) FROM (SELECT p AS n FROM w EXCEPT SELECT x FROM u ORDER BY n COLLATE NOCASE)',
  // The rows come in the order that the query around them asks for, and that its groups need.
  'SELECT * FROM (SELECT b FROM t INTERSECT SELECT x FROM u ORDER BY b COLLATE BINARY) AS s JOIN w ORDER BY s.b',
  'SELECT b, count(*) FROM (SELECT b FROM t EXCEPT SELECT 2 ORDER BY b COLLATE BINARY) GROUP BY b ORDER BY b',
];

// An index holds a source only where it has the columns of the results that nobody reads too.
const partsLeftOut = [
  'SELECT 1 FROM t LEFT JOIN ((SELECT a = 1 FROM t AS s) JOIN (SELECT y FROM u)) ON 1 WHERE t.a < 3',
  'SELECT s.b FROM w LEFT JOIN (t AS s JOIN u ON u.x = s.a) ON s.b = w.p',
  'SELECT s.b, u.x FROM w LEFT JOIN (t AS s JOIN u ON u.x = s.b) ON s.b = w.p',
  'SELECT count(*) FROM w LEFT JOIN ((SELECT b FROM t) JOIN u ON x = b) ON b = p',
];

// Each of the reads over each of the sources, which stands in the place of `s`.
const readEach = (sources, reads) => sources.flatMap((source) =>
  reads.map((read) => `SELECT ${read.replace(/\b(FROM|JOIN) s\b/u, (_, word) => `${word} ${source}`)}`));

// A window keeps two queries apart, whichever of them has it. (25) and (17e). SQLite takes the calls over a window into
// a query of their own before all else, and what stands behind FROM goes up into that one.
const belowWindows = [
  ...readEach([
    'above', '(SELECT a, b AS b1, c FROM t ORDER BY c, a)', '(SELECT a, b AS b1, c FROM t LIMIT 9)',
    '(SELECT * FROM (SELECT a, b + 1 AS b1, c FROM t WHERE b > 1) WHERE a < 20)',
    '(SELECT x AS a, y AS b1, z AS c FROM u JOIN w ON x = p)', '(SELECT DISTINCT 1 AS a, b AS b1, 2 AS c FROM t)',
    '(SELECT k AS a, s AS b1, 0 AS c FROM both)', '(SELECT a, 5 AS b1, c FROM t UNION SELECT p, 1, 2 FROM w)',
    'w LEFT JOIN (SELECT a, 5 AS b1, c FROM t WHERE b > 1) ON a = p',
  ], [
    'a, row_number() OVER (ORDER BY a, b1, c) FROM s', 'sum(b1) OVER (PARTITION BY a) FROM s WHERE a > 1',
    'a FROM s ORDER BY rank() OVER (ORDER BY b1), a', 'max(a), sum(max(a)) OVER (ORDER BY b1) FROM s GROUP BY b1',
    'DISTINCT count(*) OVER (ORDER BY b1) AS n FROM s ORDER BY n DESC',
  ]),
  'SELECT column1, sum(column2) OVER (ORDER BY column1) FROM (VALUES (1, 2), (3, 4))',
  // A term of ORDER BY that names a result with a call has the same one.
  ...['n', 'n + 1', 'n DESC, a', '2, 1'].map((order) =>
    `SELECT a, sum(b) OVER (ORDER BY a) AS n FROM (SELECT a, b FROM t) ORDER BY ${order}`),
  // A function over gathered rows is computed once more for such a term, where a query goes up into it.
  ...['a IN (SELECT x FROM u)', '(SELECT max(x) FROM u)', 'b'].flatMap((value) =>
    ['x', '+x', 'sum(s)', 'x, 1', 'y'].flatMap((order) => ['', 'GROUP BY a', 'GROUP BY s'].map((rest) =>
      `SELECT count(*) OVER (), sum(s) AS x, sum(s) AS y
        FROM (SELECT a, ${value} AS s FROM t) ${rest} ORDER BY ${order}`))),
];
const aboveWindows = readEach([
  ...['a, rank() OVER (ORDER BY b) AS n FROM t', 'a, sum(b) OVER () AS n FROM t LIMIT 3',
    'a, count(*) OVER (PARTITION BY b ORDER BY a) AS n FROM t ORDER BY c, a',
    'DISTINCT b AS a, row_number() OVER (PARTITION BY b ORDER BY a) AS n FROM t',
    'b AS a, sum(count(*)) OVER (ORDER BY b) AS n FROM t GROUP BY b',
    'a, 1 AS n FROM t ORDER BY sum(b) OVER (ORDER BY c, a), a',
    'a, sum(b1) OVER (ORDER BY a) AS n FROM above JOIN w ON a = p ORDER BY n + 1'].map((query) => `(SELECT ${query})`),
  'numbered', '(SELECT a, n + 1 AS n FROM numbered WHERE n > 2)', '(SELECT a, max(n) OVER () AS n FROM numbered)',
  // In a compound, on either side.
  '(SELECT a, n FROM numbered UNION ALL SELECT p, 0 FROM w)',
  '(SELECT p AS a, 0 AS n FROM w UNION ALL SELECT * FROM numbered)',
  '(SELECT a, n FROM numbered EXCEPT SELECT p, 1 FROM w)',
  '(SELECT * FROM numbered UNION SELECT p, 0 FROM w ORDER BY 2, 1)',
], [
  'a FROM s', 'n, a FROM s WHERE a > 2', 'count(*), max(n) FROM s', 'a, n FROM s ORDER BY n, a LIMIT 4',
  'p, n FROM w LEFT JOIN s ON a = p', 'p, n FROM w JOIN s ON n = p ORDER BY p, a',
  'a, sum(n) OVER (ORDER BY a, n) FROM s', 'p FROM w WHERE p IN (SELECT a FROM s)',
]);

// An order that nobody sees is dropped, but not that of a query with a window, nor that of the window itself.
const ordersOfWindows = [
  ...readEach([
    '(SELECT a, sum(b) OVER (ORDER BY c, a) AS n FROM t ORDER BY b)',
    '(SELECT a, b AS n FROM t ORDER BY sum(b) OVER ())', '(SELECT a, b AS n FROM t ORDER BY b)',
  ], ['count(*) FROM s', 'a, p FROM s, w', 'max(n) OVER () FROM s', 'p, group_concat(n) OVER (ORDER BY p) FROM s, w']),
  ...['EXISTS', '1 IN'].map((test) =>
    `SELECT p FROM w WHERE ${test} (SELECT 1 FROM t WHERE a = p ORDER BY rank() OVER (ORDER BY b))`),
];

// Scalar queries with a window, or for a query with one, and some that nobody reads.
const scalarWindows = readEach(['sum(b) OVER (ORDER BY a DESC) FROM t', 'max(n) FROM numbered', 'max(b) FROM t']
  .map((query) => `(SELECT p, (SELECT ${query} WHERE a > p) AS m FROM w)`), [
  'p FROM s', 'm FROM s', 'count(*) FROM s', 'p, row_number() OVER (ORDER BY p) FROM s',
  'm, sum(m) OVER (ORDER BY p) FROM s',
]);
const windowSetup = [...setup, 'CREATE VIEW numbered AS SELECT a, row_number() OVER (ORDER BY c, a) AS n FROM t'];

// What goes up changes the type of a side of an IN. A set over windows brings the types of its results as they were
// before the windows got a query of their own.
const setsOverWindows = ['x', "'1'", "'B'"].flatMap((operand) => ['a', 'b', 'c', "a || ''"].flatMap((value) =>
  ['x', 'q', "p || ''", 'row_number() OVER ()'].flatMap((result) =>
    ['w', '(SELECT * FROM w)'].map((source) =>
      `SELECT x, ${operand} IN (SELECT ${result} FROM ${source} ORDER BY sum(p) OVER ())
        FROM (SELECT ${value} AS x FROM t)`))));

// Each compound of a join doubles the copies, until the statement has more than 500 queries. Without a number in
// `flattenSubquery`.
const nine = (name) => Array.from({ length: 9 }, (_, place) => `${name} AS j${place}`).join(', ');
const manyCopies = [
  `SELECT 1 FROM ${nine('small')}`,
  `SELECT 1 FROM ${nine('small')}, small AS last`,
  `WITH c AS (SELECT a FROM one UNION ALL SELECT a FROM two) SELECT 1 FROM ${nine('c')}`,
];
const manySetup = [
  'CREATE TABLE one(a INT)',
  'CREATE TABLE two(a INT)',
  'INSERT INTO one VALUES (1)',
  'CREATE VIEW small AS SELECT a FROM one UNION ALL SELECT a FROM two',
];

// The sources that come together in one FROM are 200 at most, and SQLite counts them only where it needs more room. It
// joins 64 of them at most.
const inTurn = (count, text) => Array.from({ length: count }, (_, place) => text(place)).join(', ');
const manySources = [
  'SELECT 1 FROM w60', 'SELECT 1 FROM w60, w60 AS b, w60 AS c, w60 AS d', 'SELECT 1 FROM w60, w60 AS b, w60 AS c, w20',
  ...[19, 21].map((count) => `SELECT 1 FROM w60, w60 AS b, w60 AS c, ${inTurn(count, (place) => `t AS y${place}`)}`),
  'SELECT 1 FROM (w60 JOIN w60 AS b JOIN w60 AS c JOIN w60 AS d)',
  'SELECT (SELECT 1 FROM w60, w60 AS b, w60 AS c, w60 AS d)',
  'SELECT 1 FROM (SELECT a FROM t UNION ALL SELECT a FROM w60) AS u, w60, w60 AS b, w60 AS c',
  'SELECT 1 FROM v60', 'SELECT 1 FROM v70', 'SELECT 1 FROM v100, v100 AS b', 'SELECT 1 FROM d5', 'SELECT 1 FROM d12',
];
const above = (count, text) => Array.from({ length: count }, (_, place) => text(place + 1, place));
const manySourcesSetup = [
  'CREATE TABLE t(a INT)',
  'INSERT INTO t VALUES (1)',
  ...[20, 60].map((count) =>
    `CREATE VIEW w${count} AS SELECT x0.a FROM ${inTurn(count, (place) => `t AS x${place}`)}`),
  'CREATE VIEW v0 AS SELECT a FROM t',
  ...above(100, (own, below) => `CREATE VIEW v${own} AS SELECT x.a FROM v0 AS y, v${below} AS x`),
  'CREATE VIEW d0 AS SELECT 1 AS a FROM t',
  ...above(12, (own, below) => `CREATE VIEW d${own} AS SELECT 1 AS a FROM d${below} AS p, d${below} AS q`),
];

// Each condition that comes to those of the query around puts an AND above them. All of it has 1,000 levels at most.
const highConditions = [
  ['SELECT a FROM h20 WHERE ?', 979], ['SELECT h20.a FROM h20 JOIN t ON h20.?', 978],
  ['SELECT h20.a FROM t LEFT JOIN h20 ON h20.?', 978], ['SELECT x.a FROM h20 AS x, h20 AS y WHERE x.?', 958],
  ['SELECT a FROM h20 GROUP BY a HAVING ?', 999], ['SELECT ? FROM h20', 999], ['SELECT a FROM plain20 WHERE ?', 999],
].flatMap(([query, most]) => [most, most + 1].map((count) => query.replace('?', `a${' + 1'.repeat(count)}`)));
const highConditionsSetup = [
  'CREATE TABLE t(a INT)',
  'INSERT INTO t VALUES (1)',
  ...['h', 'plain'].flatMap((name) => [`CREATE VIEW ${name}0 AS SELECT a FROM t`,
    ...above(20, (own, below) =>
      `CREATE VIEW ${name}${own} AS SELECT a FROM ${name}${below}${name === 'h' ? ' WHERE a < 9' : ''}`)]),
];

// A condition that is one column alone is as high as the value that takes its place, also one with a COLLATE around it.
// Below another source with a condition of 500 levels it has one more for the AND.
const highValues = [
  ['SELECT 1 FROM (SELECT ? AS x FROM t) AS s, h500 WHERE s.x', 498],
  ['SELECT 1 FROM t AS o JOIN (SELECT ? AS x FROM t) AS s ON s.x JOIN h500', 498],
  ['SELECT 1 FROM t AS o LEFT JOIN (SELECT ? AS x FROM t) AS s, h500 WHERE s.x', 997],
  ['SELECT 1 FROM (SELECT a + 1 AS x FROM t UNION ALL SELECT ? FROM t) AS s, h500 WHERE s.x', 498],
  ['SELECT 1 FROM (SELECT ? AS x FROM t UNION ALL SELECT a + 1 FROM t) AS s, h500 WHERE s.x', 498],
  ['SELECT 1 FROM (SELECT y AS x FROM (SELECT ? AS y FROM t)) AS s, h500 WHERE s.x', 497],
  ['SELECT 1 FROM (SELECT ? AS x FROM t WHERE x) AS s, h500', 499], ['SELECT x FROM (SELECT ? AS x FROM t)', 998],
  // The same for a query within an expression, which names the row around it.
  ['SELECT (SELECT 1 FROM h500 WHERE s.x) FROM (SELECT ? AS x FROM t) AS s', 498],
  ['SELECT EXISTS (SELECT 1 FROM t AS o JOIN h500 ON s.x) FROM (SELECT ? AS x FROM t) AS s', 498],
  ['SELECT (SELECT 1 FROM (SELECT 1 FROM h500 WHERE s.x)) FROM (SELECT ? AS x FROM t) AS s', 498],
  ['SELECT (SELECT 1 FROM t WHERE 0 UNION ALL SELECT 1 FROM h500 WHERE s.x) FROM (SELECT ? AS x FROM t) AS s', 498],
  ['SELECT (SELECT 1 FROM h500 WHERE s.x AND 1) FROM (SELECT ? AS x FROM t) AS s', 997],
  // And for one that goes up there, whose result is such a column.
  ...['SELECT s.x AS y FROM t', 'SELECT z AS y FROM (SELECT s.x AS z FROM t)',
    'SELECT a + 1 AS y FROM t WHERE 0 UNION ALL SELECT s.x FROM t']
    .map((query) => [`SELECT (SELECT 1 FROM (${query}) AS q, h500 WHERE q.y) FROM (SELECT ? AS x FROM t) AS s`, 498]),
  ['SELECT (SELECT 1 FROM (SELECT s.x + 1 AS y FROM t) AS q, h500 WHERE q.y) FROM (SELECT ? AS x FROM t) AS s', 998],
].flatMap(([query, most]) => [most, most + 1].map((count) => query.replace('?', `a${' + 1'.repeat(count)}`)))
  .concat(['kept', 'dotted'].flatMap((view) => [498, 499, 500].map((height) =>
    `SELECT 1 FROM ${view}, h500 AS x, h${height} AS y WHERE ${view}.a`)));
const highValuesSetup = [
  'CREATE TABLE t(a INT)',
  'INSERT INTO t VALUES (1)',
  'CREATE VIEW kept AS SELECT a FROM t',
  'CREATE VIEW dotted AS SELECT t.a FROM t',
  'CREATE VIEW h0 AS SELECT a FROM t',
  ...above(500, (own, below) => `CREATE VIEW h${own} AS SELECT a FROM h${below} WHERE a`),
];

// An automatic index holds all columns of a view, by which its entries are ordered then, but of a common table only
// those that somebody reads.
const heldColumns = ['kept', '(SELECT DISTINCT a, b, c FROM s)', 'q', 'm', 'r'].flatMap((source) =>
  ['SELECT (SELECT c FROM ? WHERE a = k) FROM p', 'SELECT v, c FROM p LEFT JOIN ? ON a = k LIMIT 1']
    .map((query) => `WITH RECURSIVE q AS (SELECT DISTINCT a, b, c FROM s), m AS MATERIALIZED (SELECT a, b, c FROM s),
      r(a, b, c) AS (SELECT a, b, c FROM s UNION SELECT a + 1, b, c FROM r WHERE a < 3)
      ${query.replace('?', source)}`));
const heldColumnsSetup = [
  'CREATE TABLE p(k, v)',
  "INSERT INTO p VALUES (1, 'x')",
  'CREATE TABLE s(a, b, c)',
  'INSERT INTO s VALUES (1, 1, 9), (1, 2, 5)',
  'CREATE VIEW kept AS SELECT DISTINCT a, b, c FROM s',
];

const linesTakenBack = ['NOT FALSE', 'NOT 0', 'NOT (0 OR NOT 1)', 'NOT 1 OR NOT 0', '(NOT 0) IS TRUE',
  'FALSE IS NOT TRUE', 'NOT 0 AND 1', 'NOT NULL', '1 + 0', 'NOT 1'].map((condition) =>
  `SELECT DISTINCT a FROM (SELECT a FROM t EXCEPT SELECT x FROM u) WHERE ${condition}`);

// A copy of VALUES has the number of the first one in EXPLAIN QUERY PLAN, as any other query has.
const copiedValues = [
  ...['(VALUES (1), (2))', '(VALUES (1), (2) ORDER BY 1 DESC)', 'a IN (VALUES (1), (2))', '(VALUES (1), (2) LIMIT 1)',
    '(SELECT 1 UNION ALL VALUES (2), (0) ORDER BY 1 COLLATE NOCASE)', '(VALUES (1) UNION VALUES (2) ORDER BY 1)',
    '(SELECT 5 WHERE a > 1 UNION ALL VALUES (2), (0))', '(SELECT max(column1) FROM (VALUES (1), (2)))']
    .map((value) => `SELECT x, x + 1 FROM (SELECT ${value} AS x FROM t)`),
  'SELECT count(*), (SELECT (VALUES (1), (1)) WHERE a) AS x FROM t HAVING x',
  'SELECT a, (VALUES (a), (2)) AS x FROM t ORDER BY x, x + 1',
  'WITH c(x) AS (VALUES (1), (2)) SELECT * FROM c, c AS d',
  'WITH c(x) AS (SELECT (VALUES (1), (2))) SELECT * FROM c, c AS d WHERE d.x',
  'SELECT * FROM constants, constants AS other',
];
const copiedValuesSetup = [...setup,
  'CREATE VIEW constants AS WITH c(x) AS (VALUES (1), (2)) SELECT c.x, d.x AS y FROM c, c AS d'];

// A MATCH then stands beside the table that knows it.
const matches = ['found', '(SELECT words FROM ft)', 'c'].map((source) =>
  `WITH c AS (SELECT words FROM ft) SELECT length(words) FROM ${source} WHERE words MATCH 'one'`);
const matchSetup = [
  'CREATE VIRTUAL TABLE ft USING fts5(words)',
  "INSERT INTO ft VALUES ('one two'), ('three')",
  'CREATE VIEW found AS SELECT words FROM ft',
];

// The queries of a change, of its clauses, and of its triggers go up into each other as those of a SELECT do.
const views = ['above', 'joined', 'united'];
const changedSetup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
  "INSERT INTO t VALUES (1, 3, 'x'), (2, 4, 'y'), (3, 5, 'z'), (4, 6, 'w')",
  'CREATE INDEX t_b ON t(b)',
  'CREATE TABLE u(x INT, y TEXT, z)',
  "INSERT INTO u VALUES (1, 'one', 10), (2, 'two', 20), (2, 'again', NULL), (4, '4', 40), (NULL, 'none', 50)",
  'CREATE INDEX u_x ON u(x)',
  'CREATE TABLE k(p TEXT PRIMARY KEY, q, r) WITHOUT ROWID',
  "INSERT INTO k VALUES ('one', 1, 1), ('two', 2, 2), ('4', 3, 3)",
  'CREATE TABLE twice(a INTEGER PRIMARY KEY, b UNIQUE)',
  'INSERT INTO twice VALUES (1, 1)',
  'CREATE VIEW picked AS SELECT y FROM u WHERE x IN (SELECT q FROM k WHERE r IN (SELECT a FROM t))',
  'CREATE VIEW known AS SELECT x, y, z FROM u WHERE x IS NOT NULL',
  'CREATE VIEW both(x, y) AS SELECT x, y FROM u UNION ALL SELECT a, c FROM t',
  'CREATE VIEW above(a, b, s) AS SELECT a, b, a + b FROM t WHERE a > 1',
  'CREATE VIEW joined AS SELECT a, b, y FROM t JOIN u ON x = a',
  'CREATE VIEW united(a, b) AS SELECT a, b FROM t UNION ALL SELECT x, z FROM u',
  LOG,
  ...views.flatMap((view) => [
    noteBy(`${view}_update`, 'INSTEAD OF UPDATE',
      'old.a, new.b, (SELECT y FROM (SELECT y, x + 0 AS n FROM u) WHERE n = new.a ORDER BY y)', view),
    `CREATE TRIGGER ${view}_delete INSTEAD OF DELETE ON ${view} BEGIN
      INSERT INTO log(what, a, b, c) SELECT 'gone', x, y, old.a FROM (SELECT x, y, old.b AS o FROM known)
        WHERE x = old.a AND o IS NOT NULL ORDER BY y; END`,
  ]),
  `CREATE TRIGGER t_update AFTER UPDATE ON t WHEN new.b IN (SELECT n FROM (SELECT x + 5 AS n FROM u) WHERE n > 0) BEGIN
    INSERT INTO log(what, a, b, c)
      SELECT 'n', s.x, s.y, s.o FROM (SELECT x, y, old.b AS o, new.a AS n FROM known) AS s WHERE s.x = s.n;
    UPDATE k SET q = s.y FROM (SELECT x, y FROM u ORDER BY z DESC) AS s WHERE s.x = new.a AND r = new.a;
    DELETE FROM k WHERE q IN (SELECT y FROM (SELECT y, x FROM known) WHERE x = old.a AND x > 3); END`,
];
const changes = [
  ...['known', 'known ORDER BY z DESC', 'known WHERE x = 2 ORDER BY y LIMIT 1', 'both', 'both ORDER BY 1',
    'both LIMIT 3'].map((rest) => `INSERT INTO t(b, c) SELECT x, y FROM ${rest}`),
  // The rows of the table itself, which the INSERT reads all before it writes one.
  'INSERT INTO t(b, c) SELECT s, a FROM above',
  'INSERT INTO t(b, c) SELECT * FROM (SELECT a, b FROM t ORDER BY b DESC)',
  'INSERT INTO t(b, c) SELECT * FROM (VALUES (1, 2), (3, 4)) UNION ALL SELECT x, y FROM known',
  'INSERT INTO t VALUES ((SELECT max(s) FROM above), (SELECT y FROM both WHERE x = 3), 1)',
  `INSERT INTO t VALUES (1, 2, 3)
    ON CONFLICT DO UPDATE SET b = (SELECT y FROM known WHERE x = excluded.b), c = excluded.a`,
  `INSERT INTO t VALUES (1, 2, 3), (9, 9, 9) ON CONFLICT DO UPDATE SET (b, c) =
    (SELECT n, y FROM (SELECT x + 1 AS n, y, x FROM u) WHERE x = excluded.b ORDER BY y)
    WHERE EXISTS (SELECT 1 FROM known WHERE x = t.a)`,
  `INSERT INTO t SELECT x, z, y FROM known WHERE true
    ON CONFLICT DO UPDATE SET b = (SELECT max(n) FROM (SELECT z + excluded.a AS n FROM u) WHERE n < 60)`,
  // Two constraints can fail, and SQLite writes the value for each one. The sets of a view are other ones each time.
  ...['picked', '(SELECT * FROM picked)', '(SELECT y FROM u WHERE x IN (SELECT q FROM k))'].flatMap((source) =>
    [`(SELECT s.y FROM ${source} AS s)`, `(SELECT (SELECT s.y FROM ${source} AS s) FROM t)`].map((value) =>
      `INSERT INTO twice VALUES (1, 2) ON CONFLICT DO UPDATE SET b = ${value}`)),
  `INSERT INTO t(b) SELECT x FROM known
    RETURNING a, (SELECT y FROM known WHERE x = b ORDER BY y), (SELECT count(*) FROM above)`,
  'UPDATE t SET b = (SELECT count(*) FROM (SELECT b AS n FROM t AS o WHERE o.a < t.a) WHERE n > 1) WHERE a > 1',
  `UPDATE t SET (b, c) = (SELECT y, z FROM known WHERE x = a ORDER BY z DESC)
    RETURNING a, b, (SELECT s FROM above WHERE above.a = t.a)`,
  'UPDATE t SET b = b + 1 WHERE a = (SELECT max(a) FROM above)',
  `DELETE FROM t WHERE EXISTS (SELECT 1 FROM above WHERE above.a = t.a + 1)
    RETURNING a, (SELECT count(*) FROM known WHERE x = t.a)`,
  // An UPDATE keeps an ORDER BY behind its FROM, since the last row for one of its own counts.
  ...['known', 'both', '(SELECT x, y FROM u ORDER BY y)', '(SELECT x, y FROM u ORDER BY y DESC)',
    '(SELECT x, y FROM u ORDER BY y DESC LIMIT 4)', '(SELECT DISTINCT x, y FROM u ORDER BY y DESC)',
    '(SELECT x, y FROM u UNION ALL SELECT a, c FROM t ORDER BY 2)', '(SELECT x, y FROM u ORDER BY y) AS o, known',
    '(VALUES (1, 7), (3, 8)) AS o JOIN known ON column1 = x', 'known LEFT JOIN (SELECT q + 1 AS n, p FROM k) ON p = y']
    .map((source) => `UPDATE t SET b = known.y FROM ${source.includes('known') ? source : `${source} AS known`}
      WHERE known.x = a`),
  'UPDATE k SET q = s.x FROM (SELECT x, y FROM u ORDER BY x DESC) AS s WHERE s.y = p RETURNING p, q',
  // The target is a source like the others, so a view goes up there too.
  ...views.flatMap((view) => [`UPDATE ${view} SET b = 7 WHERE a = 2`, `DELETE FROM ${view} WHERE b > 4`,
    `UPDATE ${view} SET b = s.y FROM (SELECT x, y FROM u ORDER BY y DESC) AS s WHERE s.x = ${view}.a`]),
  'UPDATE above SET b = s WHERE s > 6 RETURNING a, b, (SELECT count(*) FROM known WHERE x = a)',
  'CREATE TABLE made AS SELECT s, a FROM above ORDER BY b DESC',
];

// SQLite loses the end of a group of lines where a compound goes up into the first query of another one, and finds it
// again behind the whole query.
const behindCompounds = [
  'INSERT INTO t SELECT y.a, y.b FROM y, y AS z', 'INSERT INTO t SELECT y.a, z.b FROM y, y AS z, t',
  'UPDATE t SET b = s.a FROM y AS s, y', 'UPDATE t SET b = (SELECT max(y.a) FROM y, y AS z)',
  'DELETE FROM t WHERE a IN (SELECT y.a FROM y, y AS z)',
].map((change) => `${change} RETURNING (SELECT p.b FROM p WHERE p.a = t.a)`);
const behindCompoundsSetup = [
  ...['p', 'q', 't'].map((name) => `CREATE TABLE ${name}(a, b)`),
  'INSERT INTO p VALUES (1, 2), (3, 4)',
  'INSERT INTO q VALUES (1, 5)',
  'INSERT INTO t VALUES (1, 1)',
  'CREATE VIEW y AS SELECT a, b FROM p UNION ALL SELECT a, b FROM q',
];

export const plannerFlattenedQueryCases = [...createPlannerCases([
  { name: 'queries that go up', statements: goingUp, setup },
  { name: 'queries that stay behind FROM', statements: staying.map(([, statement]) => statement), setup },
  { name: 'queries that go up without a row', statements: optional, setup },
  { name: 'compounds that go up', statements: compounds, setup },
  { name: 'compounds with an order that went up', statements: [...sortedParts, ...sortedSets], setup },
  { name: 'types of what goes up', statements: types, setup },
  { name: 'orders that nobody sees', statements: orders, setup },
  { name: 'queries that go up under an aggregate', statements: underAggregates, setup },
  { name: 'orders for a function that nobody computes', statements: ordersOfNobody, setup },
  { name: 'values with parts that share a query', statements: partsOfValues, setup },
  { name: 'values over a lacking row that are the same', statements: sameLackingValues, setup },
  { name: 'values that go up and are the same', statements: sameRaisedValues, setup },
  { name: 'functions of a query around that go up', statements: raisedCalls, setup },
  { name: 'JSON of what goes up', statements: jsonOfIndexes, setup: jsonSetup },
  { name: 'subtypes from a query behind FROM', statements: subtypes, setup: subtypeSetup },
  { name: 'JSON of a function behind FROM', statements: jsonOfEach, setup: jsonOfEachSetup },
  { name: 'types that come up late', statements: lateTypes, setup: lateTypeSetup },
  { name: 'functions over a query that go up', statements: overQueries, setup },
  { name: 'compounds that are ordered outside and go up', statements: orderedOutside, setup },
  { name: 'results of a join that nobody reads', statements: partsLeftOut, setup },
  { name: 'queries that go up below a window', statements: belowWindows, setup },
  { name: 'queries with a window behind FROM', statements: aboveWindows, setup: windowSetup },
  { name: 'orders of queries with a window behind FROM', statements: ordersOfWindows, setup: windowSetup },
  { name: 'scalar queries with a window that go up', statements: scalarWindows, setup: windowSetup },
  { name: 'sets over windows beside what goes up', statements: setsOverWindows, setup },
  { name: 'lines that DISTINCT takes back', statements: linesTakenBack, setup },
  { name: 'copies of constant rows', statements: copiedValues, setup: copiedValuesSetup },
  { name: 'compounds that go up into many copies', statements: manyCopies, setup: manySetup },
  { name: 'joins that go up into one of many sources', statements: manySources, setup: manySourcesSetup },
  { name: 'conditions that go up into a high one', statements: highConditions, setup: highConditionsSetup },
  { name: 'high values in the place of a column alone', statements: highValues, setup: highValuesSetup },
  { name: 'columns of an automatic index over a query', statements: heldColumns, setup: heldColumnsSetup },
]), ...createStatementCases('fts5', [
  { name: 'a MATCH over a query that goes up', statements: matches, setup: matchSetup },
]), ...createChangeCases([{
  name: 'queries that go up in a change',
  statements: takeBack(changes),
  setup: changedSetup,
  tables: ['t', 'k', 'twice', 'log'],
}, {
  name: 'lines behind compounds that go up in a change',
  statements: takeBack(behindCompounds),
  setup: behindCompoundsSetup,
}])];
