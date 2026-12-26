import { createPlannerCases, withoutPlans } from '../../planner/sessions.mjs';
import { FAILING, writeStatistics } from '../../planner/sql-parts.mjs';

// What a query within an expression changes for the parts of the statement around it, and what those change for it:
// which of two like expressions counts as the same, which index holds what is read, and what a loop is taken to cost.

const tables = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT COLLATE NOCASE)',
  "INSERT INTO t VALUES (1, 2, 'x'), (2, 3, 'X'), (3, 2, 'y'), (4, NULL, 'y'), (5, 1, NULL)",
  'CREATE TABLE i(a INT, b, c INTEGER)',
  'INSERT INTO i VALUES (1, 2, 1), (2, 1, 1), (3, 2, 3), (3, NULL, 2), (NULL, 3, NULL)',
  'CREATE INDEX i_a ON i(a)',
  'CREATE INDEX i_b ON i(b)',
  'CREATE INDEX i_known ON i(c, (b IS NOT NULL))',
  'CREATE INDEX i_sum ON i(c, (b + 1))',
  'CREATE TABLE twice(a INTEGER, b)',
  'CREATE UNIQUE INDEX twice_a ON twice(a DESC, a)',
  'CREATE UNIQUE INDEX twice_b ON twice(b, b DESC, a)',
  'INSERT INTO twice VALUES (1, 2), (2, 3), (3, 4)',
  'CREATE TABLE keyed(a TEXT, b, c, PRIMARY KEY(b DESC, a)) WITHOUT ROWID',
  "INSERT INTO keyed VALUES ('1', 2, 3), ('2', 3, 4), ('3', '1', 5)",
  'CREATE TABLE copied(a, b REAL, c, PRIMARY KEY(c COLLATE NOCASE DESC)) WITHOUT ROWID',
  'CREATE INDEX copied_c ON copied(c COLLATE NOCASE DESC)',
  'INSERT INTO copied VALUES (1, 2, 3), (2, 3, 4)',
];

// A query within an expression reads a column that the index in use does not hold.
const readThroughIndexes = [
  'SELECT b FROM i INDEXED BY i_known ORDER BY c',
  'SELECT (SELECT b) FROM i INDEXED BY i_known ORDER BY c',
  'SELECT 1 FROM i INDEXED BY i_known WHERE (SELECT b) = 2 ORDER BY c',
  'SELECT 1 FROM i INDEXED BY i_known WHERE 2 IN (SELECT b) ORDER BY c',
  'SELECT 1 FROM i INDEXED BY i_known WHERE c IN (SELECT b) ORDER BY c',
  'SELECT 1 FROM i INDEXED BY i_known WHERE c IN (SELECT i.b FROM t) ORDER BY c',
  'SELECT 1 FROM i INDEXED BY i_known WHERE c = (SELECT b) ORDER BY c',
  'SELECT 1 FROM i INDEXED BY i_a WHERE c IN (SELECT b) ORDER BY a',
  'SELECT 1 FROM i INDEXED BY i_sum WHERE 2 IN (SELECT b)',
  'SELECT 1 FROM i INDEXED BY i_sum WHERE 3 IN (SELECT b + 1)',
  'SELECT 1 FROM i INDEXED BY i_known WHERE 2 IN (SELECT i.b FROM i AS o)',
  'SELECT 1 FROM i INDEXED BY i_known WHERE 2 IN (VALUES (b))',
  'SELECT 2 IN (SELECT b), b FROM i INDEXED BY i_known',
  'SELECT a FROM twice INDEXED BY twice_a WHERE a IN (1, 2, (SELECT 3))',
  'SELECT a FROM twice INDEXED BY twice_a WHERE a IN (SELECT 2)',
  'SELECT a FROM twice INDEXED BY twice_a WHERE a IN (SELECT a FROM t)',
  'SELECT a FROM twice INDEXED BY twice_b WHERE (a, b) IN (SELECT a, b FROM t)',
  'SELECT a FROM twice INDEXED BY twice_b WHERE a IN (SELECT 1) AND b IN (2, 3)',
  // A row of values goes on behind a key that tells the entries apart alone.
  'SELECT b, (b, a, c) IN (SELECT b, a, c FROM keyed), (c, a, b) NOT IN (SELECT c, a, b FROM keyed) FROM keyed',
  'SELECT b FROM keyed WHERE (a, b, c) IN (SELECT a, b, c FROM keyed)',
  'SELECT (c, a) IN (SELECT c, a FROM copied), (a, c) IN (SELECT a, c FROM copied) FROM copied',
  'SELECT a FROM copied WHERE (c COLLATE NOCASE, a) IN (SELECT c, a FROM copied)',
];

// An expression of an index that is computed otherwise than it stands.
const expressionsInIndexes = [
  'SELECT 2 AND (0 OR a) FROM s',
  'SELECT 0 OR (0 OR a) FROM s',
  'SELECT 2 OR (0 OR a) FROM s',
  'SELECT 2 + (0 OR a) FROM s',
  'SELECT (SELECT 2 AND (0 OR q.a) FROM s AS q)',
  'SELECT json_group_array(json_quote(b) ORDER BY json_quote(b)) FROM s',
  'SELECT json_group_array(json_quote(b) ORDER BY json_quote(b) DESC) FROM s GROUP BY json_quote(b)',
  'SELECT json_group_array(DISTINCT json_quote(b) ORDER BY json_quote(b)) FROM s',
  'SELECT json_group_array(json_quote(b) ORDER BY a) FROM s',
  'SELECT (SELECT json_group_array(json_quote(q.b) ORDER BY json_quote(q.b)) FROM s AS q)',
];

const expressionIndexes = [
  'CREATE TABLE s(a INTEGER, b, c)',
  "INSERT INTO s VALUES (1, 2, 3), (0, 'x', 4), (NULL, NULL, 5)",
  'CREATE INDEX s_or ON s((0 OR a))',
  'CREATE INDEX s_quote ON s(json_quote(b))',
];

// One IN takes the place of an OR of equalities, also where the other value is one of a row around, and is there beside
// the OR. A query within it is then another one than that in the OR.
const listedValues = [
  ...['q.a = s.b OR q.a = 1', 'q.a = 1 OR q.a = s.b', 's.b = q.a OR q.a = 1', 'q.a = s.a OR q.a = s.b'].map(
    (condition) => `SELECT s.a, (SELECT q.c FROM i AS q WHERE ${condition}) FROM t AS s`,
  ),
  // Each bound of a BETWEEN that a loop begins or ends at has a copy of the operand.
  ...['s.a AND s.a', 's.a AND s.b', 's.a AND 7', 's.b AND s.c'].map((bounds) =>
    `SELECT * FROM t AS s WHERE (SELECT q.b FROM i AS q) BETWEEN ${bounds}`),
  'SELECT * FROM t AS s WHERE s.a BETWEEN (SELECT 1) AND (SELECT 3)',
  'SELECT * FROM t AS s WHERE s.c BETWEEN (SELECT 1) AND (SELECT 3)',
  'SELECT * FROM t AS s WHERE s.a BETWEEN (SELECT 1) AND (SELECT 3) OR s.a = (SELECT 5)',
  'SELECT * FROM t AS s WHERE s.a BETWEEN s.b AND (SELECT 3) OR s.a = (SELECT 5)',
  'SELECT * FROM i AS s JOIN i AS q ON q.c AND (q.a = 2 OR q.a = s.b) OR q.a = 1',
  'SELECT * FROM i AS s JOIN i AS q ON q.c AND (q.a = 2 OR s.b = q.a) OR q.a = 1',
  ...["s.a = 'b' OR s.a = (SELECT 3)", 's.a IN (1, (SELECT 3))', 's.a = (SELECT 3)'].flatMap((condition) => [
    `SELECT * FROM t AS s JOIN t AS q ON q.a = s.a WHERE ${condition}`,
    `SELECT * FROM t AS s JOIN t AS q ON q.a = s.a WHERE ${condition.replaceAll('s.a', 'q.a')}`,
  ]),
  // The set of an IN, which holds another one, is the key of both loops.
  'SELECT q.a FROM t AS s JOIN t AS q ON q.a IS s.a AND q.a IN (SELECT 1 WHERE 1 IN (SELECT 1))',
  'SELECT q.a FROM t AS s JOIN t AS q ON q.a = s.a AND q.a IN (SELECT ALL 1 WHERE 1 IN (SELECT 1))',
  'SELECT q.a FROM t AS s JOIN t AS q ON q.a = s.a AND q.a IN (SELECT count(*) FILTER (WHERE (1, 1) IN (SELECT 1, 1)))',
];

// The value of a membership of a row stands in another expression, and a query stands on the left of one for its row.
const rowsOfValues = [
  'SELECT (NULL, 3) IN (SELECT 1, 3) BETWEEN 1 AND 1, (1, 3) IN (SELECT 1, 3) BETWEEN 1 AND 1',
  'SELECT (1, 3) IN ((1, 3), (2, 4)) BETWEEN 1 AND 1, ((1, 3) IN (SELECT 1, 3)) + 1',
  'SELECT CASE (1, 3) IN (SELECT 1, 3) WHEN 1 THEN 5 END, abs((1, 3) IN (SELECT 1, 3))',
  'SELECT ((SELECT q.a FROM t AS q), 1) = (SELECT q.b, s.b FROM t AS q) FROM t AS s',
  'SELECT ((SELECT q.a FROM t AS q), 1) < (SELECT q.b, s.b FROM t AS q) FROM t AS s',
  'SELECT (SELECT s.b FROM t AS s WHERE ((SELECT q.a FROM t AS q), 1) < (SELECT q.b, s.b FROM t AS q))',
  'SELECT (SELECT s.b FROM t AS s WHERE (SELECT q.a FROM t AS q) = (SELECT q.b FROM t AS q WHERE s.b))',
  'SELECT a FROM t WHERE (b IN () OR a IN (SELECT t.b)) AND (SELECT max(q.a) FROM t AS q)',
];

// ORDER BY and GROUP BY that name a result with a query, and results that nobody reads.
const namedResults = [
  'SELECT (SELECT s.b FROM t AS q WHERE (q.a, q.b) < (SELECT 2, 2)) FROM t AS s ORDER BY 1, 1',
  'SELECT DISTINCT (SELECT s.b FROM t AS q WHERE q.a = 1) FROM t AS s ORDER BY 1, 1',
  // The loops see to the first terms alone, whose results are computed beside them.
  ...['1 DESC, 2', '1 DESC, 1, 2, q.a', '1 DESC, q.b, 1', 's.b, 1 DESC, q.b, 1, 2, 1'].flatMap((terms) => [
    `SELECT s.a + (SELECT 1), (SELECT 5), q.b FROM t AS s JOIN i AS q ORDER BY s.a, ${terms}`,
    `SELECT s.a IN (SELECT 1), EXISTS (SELECT s.b), q.b FROM t AS s JOIN i AS q ORDER BY s.a, ${terms}`,
    `SELECT DISTINCT s.a + (SELECT 1), (SELECT 5), q.b FROM t AS s JOIN i AS q ORDER BY s.a, ${terms}`,
  ]),
  'SELECT min(s.a) FILTER (WHERE (SELECT s.b FROM t AS q WHERE (q.a, q.b) < (SELECT 1, 3))) FROM t AS s ORDER BY 1',
  'SELECT sum((SELECT s.b FROM t AS q WHERE (q.a, q.b) < (SELECT 1, 3))) FROM t AS s ORDER BY 1',
  'SELECT (SELECT DISTINCT min(a) ORDER BY 1) FROM t',
  'SELECT (SELECT DISTINCT min(s.a) FROM t AS q ORDER BY 1) FROM t AS s',
  'SELECT (SELECT DISTINCT min(s.a), 1 ORDER BY 2, 1) IS (1, 1) FROM t AS s',
  'SELECT (SELECT min(s.a) FROM t AS q GROUP BY 1 ORDER BY 1) FROM t AS s',
  'SELECT (SELECT DISTINCT min(s.a) AS x FROM t AS q ORDER BY x) FROM t AS s',
  'SELECT min(s.a), (SELECT DISTINCT min(s.a) FROM t AS q ORDER BY 1) FROM t AS s',
  'SELECT (SELECT DISTINCT s.a FROM t AS q ORDER BY 1) FROM t AS s GROUP BY s.b',
  'SELECT EXISTS (SELECT DISTINCT max(a, (SELECT 1)) FROM t LIMIT 4 OFFSET 2.0)',
  'SELECT EXISTS (SELECT DISTINCT max(a), (SELECT 1) FROM t LIMIT 4 OFFSET 1)',
  'SELECT EXISTS (SELECT DISTINCT max(a), (SELECT 1) FROM t GROUP BY b LIMIT 4 OFFSET 1)',
  `SELECT EXISTS (SELECT DISTINCT max(a), ${FAILING} FROM t LIMIT 4 OFFSET 0)`,
  // A sorter computes the copy that a term stands for, and nobody the result. The copy of a result copies what ORDER BY
  // of the query in it copied before.
  ...['ORDER BY y', 'ORDER BY y, y', 'ORDER BY y + 1', 'HAVING y', ''].map((rest) =>
    `SELECT (SELECT DISTINCT group_concat(s.a) AS x ORDER BY x) AS y FROM t AS s GROUP BY s.b ${rest}`),
  'SELECT (SELECT DISTINCT abs(sum(s.a)) ORDER BY 1), sum(s.a) FROM t AS s GROUP BY s.b ORDER BY 1',
  'SELECT DISTINCT (SELECT DISTINCT sum(s.a) ORDER BY 1), s.b FROM t AS s GROUP BY s.b ORDER BY 1',
  ...['s.a + (SELECT 1))', 's.a) FILTER (WHERE (SELECT 1))', '(SELECT s.a))', '(SELECT 1))'].flatMap((call) => [
    `SELECT (SELECT DISTINCT group_concat(${call} ORDER BY 1) FROM t AS s GROUP BY s.b`,
    `SELECT (SELECT DISTINCT group_concat(${call} ORDER BY 1) FROM t AS s GROUP BY s.b ORDER BY 1`,
  ]),
  ...['', 'ORDER BY y', 'ORDER BY y, y', 'GROUP BY s.b ORDER BY y'].flatMap((rest) => [
    `SELECT (SELECT sum(s.a) FILTER (WHERE (SELECT 1)) AS x ORDER BY x) AS y FROM t AS s ${rest}`,
    `SELECT (SELECT (SELECT sum(s.a + (SELECT 1)) AS w ORDER BY w, w) AS x ORDER BY x) AS y FROM t AS s ${rest}`,
  ]),
];

// An expression names a result with a function whose subtype json_array asks for. The package computes that function
// twice, as the README of sqlite_planner says, so that a plan can have its line twice, but the rows are the same.
const namedFunctions = withoutPlans([
  ...[
    'count(DISTINCT s.b)', 'sum(DISTINCT s.b)', 'group_concat(DISTINCT s.c)', 'max(s.a)', 'json_group_array(s.b)',
    'json_group_array(DISTINCT s.c ORDER BY s.c)', 'json_group_object(s.a, s.b)', "count(DISTINCT s.b) -> '$'",
    'min(s.b, max(s.a))', '(SELECT count(DISTINCT s.b))',
  ].flatMap((value) => [
    'HAVING r', 'HAVING r > 1', "HAVING r LIKE '%1%'", 'GROUP BY s.c HAVING r', 'GROUP BY s.c HAVING r > 1',
    'GROUP BY s.c ORDER BY r + 0, s.c', "GROUP BY s.c ORDER BY r || 'x' DESC, s.c",
    'GROUP BY s.c HAVING r IS NOT 1 ORDER BY abs(r) DESC, r, s.c',
  ].flatMap((rest) => [0, 1, 2].map((offset) =>
    `SELECT json_array((SELECT ${value} AS r FROM t AS s ${rest} LIMIT 1 OFFSET ${offset}))`))),
  // Computed twice, the two could differ.
  `SELECT count(*) FROM t AS p JOIN t AS q JOIN t AS o WHERE json_array(
    (SELECT count(DISTINCT random() % 2) AS r FROM t WHERE p.a + q.a + o.a > 0 HAVING r > 1)) = '[1]'`,
]);

// SQLite tells the first place of a function over the rows around a query from all others.
const likeFunctions = [
  'count(s.a) BETWEEN q.b AND q.a',
  's.a BETWEEN q.b AND q.a',
  'q.a > count(s.a)',
  'q.a > count(s.a ORDER BY s.b)',
  'q.a > group_concat(s.a, s.a)',
  'q.a > count(DISTINCT s.a)',
  'q.a > count(s.a) FILTER (WHERE s.b)',
  'q.a > count(*)',
].map((term) => `SELECT s.b FROM t AS s GROUP BY s.b HAVING (SELECT q.a FROM t AS q GROUP BY ${term} HAVING ${term})`);

const functionsOverQueries = [
  `SELECT b FROM t AS s GROUP BY b
    HAVING (SELECT q.a, avg(s.a) FILTER (WHERE (SELECT 1)) FROM t AS q ORDER BY 2) > (0, 1)`,
  // A term of ORDER BY that names a result stands for a copy of it, whose queries are others than those of the result.
  ...['s.a) FILTER (WHERE (SELECT 1))', 's.a + (SELECT 1))', 's.a ORDER BY (SELECT s.b))'].map((rest) =>
    `SELECT b FROM t AS s GROUP BY b HAVING (SELECT avg(${rest} FROM t AS q ORDER BY 1) OR avg(${rest}`),
  'SELECT b FROM t AS s GROUP BY b HAVING (SELECT avg((SELECT s.a)) AS x ORDER BY x, x) OR sum(s.a ORDER BY s.b)',
  // The query behind AND runs after the one that reads the rows of its own FROM alone.
  `SELECT b FROM t AS s GROUP BY b HAVING (SELECT 1 FROM t AS q WHERE replace(1, (SELECT q.c), q.b) AND
    2 IN (SELECT group_concat(s.a) FILTER (WHERE (SELECT p.c FROM t AS p WHERE p.a IN (SELECT s.a FROM t AS o)))))`,
  `SELECT b FROM t AS s GROUP BY b HAVING (1, s.b) <> (SELECT ${FAILING}, 1) AND avg((SELECT 0))`,
  `SELECT b FROM t AS s GROUP BY b HAVING (SELECT ${FAILING}) AND avg((SELECT 0))`,
  `SELECT b FROM t AS s GROUP BY b HAVING (SELECT ${FAILING}) AND avg(0)`,
  `SELECT b FROM t AS s GROUP BY b HAVING avg(0) AND (SELECT ${FAILING})`,
  // A function that asks for the subtype of a query asks for that of its result.
  ...['(SELECT max(DISTINCT s.a))', '(SELECT max(DISTINCT s.a) ORDER BY 1)', '1 IN (SELECT max(DISTINCT s.a))',
    '(SELECT 1 WHERE max(DISTINCT s.a))', '(SELECT (SELECT +max(DISTINCT s.a)))'].map((value) =>
    `SELECT json_array(${value}), max(DISTINCT s.a), json_array(max(DISTINCT s.a)) FROM t AS s`),
  ...['r', '1', 'r, 1', 'r COLLATE nocase, 1'].flatMap((order) => ['', 'GROUP BY s.b'].map((groups) =>
    `SELECT json_array((SELECT max(DISTINCT s.a) -> (SELECT '$') AS r FROM t AS s ${groups} ORDER BY ${order}))`)),
  'SELECT (SELECT group_concat(DISTINCT q.b) FROM t AS q HAVING group_concat(DISTINCT q.b))',
  'SELECT sum((SELECT group_concat(DISTINCT q.b) FROM t AS q HAVING group_concat(DISTINCT q.b))) FROM t',
  `SELECT (SELECT json_group_object(1, 2) FROM t ORDER BY json_group_object(
    (SELECT group_concat(DISTINCT q.b = q.c) FROM t AS q HAVING group_concat(DISTINCT q.b = q.c)), 1))`,
];

// A function over a query gets its rows as they come, in an order by its argument, or in another one, and equal rows
// once.
const orderedFunctions = ['(SELECT s.a)', '(SELECT 7)', 's.b + (SELECT 1)'].flatMap((value) => [
  `group_concat(DISTINCT ${value})`, `group_concat(${value} ORDER BY ${value})`,
  `group_concat(DISTINCT ${value} ORDER BY ${value})`, `group_concat(${value} ORDER BY ${value} DESC)`,
  `group_concat(DISTINCT ${value} ORDER BY s.b)`, `group_concat(s.a ORDER BY ${value})`,
  `min(${value} ORDER BY ${value})`, `sum(${value}) FILTER (WHERE ${value})`,
]).flatMap((call) => [
  `SELECT s.b, ${call} FROM t AS s GROUP BY s.b`,
  `SELECT s.b FROM t AS s GROUP BY s.b HAVING ${call} > (SELECT 1) AND s.b`,
  `SELECT s.b FROM t AS s GROUP BY s.b HAVING (SELECT 0) AND ${call}`,
  `SELECT ${call} AND s.b, s.b OR ${call} FROM t AS s GROUP BY s.c ORDER BY ${call}, 1`,
  `SELECT (SELECT ${call}) FROM t AS s`,
  `SELECT (SELECT ${call} FROM t AS q) FROM t AS s`,
]);

// SQLite takes a column of the query around for a column too, which an index could hold.
const columnsAround = [
  'SELECT a, (SELECT q.b FROM copied AS q WHERE s.a IS 1) FROM t AS s',
  'SELECT a, (SELECT q.b FROM copied AS q WHERE s.a > 1) FROM t AS s',
  'SELECT a, (SELECT q.b FROM copied AS q WHERE s.a) FROM t AS s',
  // A column of the query around comes to the left of its comparison, also as the first value of a row.
  ...['((SELECT q.b), (SELECT 1)) >= (s.a, (SELECT 2))', '(1, (SELECT q.b)) < (s.a, (SELECT 2))',
    '(1, (SELECT q.b)) = (s.a, (SELECT 2))', '(1, (SELECT q.b)) <> (s.a, (SELECT 2))', '(SELECT q.b) < s.a',
    '(1, (SELECT q.b)) < (s.a, (SELECT 2)) OR q.b = 3', `(SELECT ${FAILING}) = s.a + (SELECT 1)`].map((condition) =>
    `SELECT a, (SELECT q.b FROM copied AS q WHERE ${condition}) FROM t AS s`),
  ...[
    's.a = q.a OR q.b = 3',
    'q.a = s.a OR q.b = 3',
    's.a = q.a OR q.a = 3',
    's.a > q.a OR q.b = 3 OR q.b = s.b',
    's.a = 3 OR q.b = 3',
    's.a = s.b OR q.b = 3',
    's.a = q.a AND s.a = 1',
    's.a BETWEEN q.a AND q.b',
    '(s.a, s.b) = (q.a, q.b)',
    '(s.a, s.b) > (q.a, q.b)',
    's.a COLLATE NOCASE = q.a',
    's.a IS q.a OR s.b IS q.b',
    's.a = q.a AND s.b = q.b OR q.b = 1',
  ].map((condition) => `SELECT a, (SELECT q.c FROM i AS q WHERE ${condition}) FROM t AS s`),
  ...['max(s.b)', 'max(s.b COLLATE BINARY)', 'total(s.b COLLATE BINARY)', 'total(s.b COLLATE NOCASE)', 's.b'].flatMap(
    (value) => [
      `SELECT (SELECT 1 FROM keyed AS q WHERE q.b = ${value} GROUP BY 1) FROM t AS s`,
      `SELECT (SELECT 1 FROM keyed AS q WHERE q.b IS '1' OR q.b = ${value} GROUP BY 1) FROM t AS s`,
    ],
  ),
];

// Tables of a few rows, for which the statistics tip the choice, beside an empty one, which has none.
const countedTables = [
  'CREATE TABLE few(a INT, b INTEGER PRIMARY KEY, c REAL, d, e)',
  'CREATE INDEX few_c ON few(c, c COLLATE BINARY DESC, (a IS NOT NULL))',
  "INSERT INTO few VALUES (4, -1, x'da2f00a2', '', 0)",
  'CREATE TABLE none(a COLLATE BINARY, b INTEGER PRIMARY KEY)',
  'CREATE TABLE pairs(a, c INT COLLATE NOCASE, PRIMARY KEY(a DESC, c DESC)) WITHOUT ROWID',
  'CREATE TABLE some(a BLOB, b INTEGER PRIMARY KEY, c REAL, d)',
  "INSERT INTO some VALUES (3, -12, 3, NULL), (3, 12, 3, 'b')",
  'CREATE TABLE more(a COLLATE NOCASE, b NUMERIC, c NUMERIC, d REAL)',
  'CREATE UNIQUE INDEX more_a ON more(a DESC)',
  'CREATE INDEX more_c ON more(c, d DESC)',
  `WITH RECURSIVE s(r) AS (VALUES (0) UNION ALL SELECT r + 1 FROM s WHERE r < 15)
    INSERT INTO more SELECT iif(r % 3 = 0, NULL, r), r % 4, r % 5, r / 2.0 FROM s`,
  'ANALYZE',
];

const inner = 'SELECT q.b FROM few AS q WHERE 1 = s.a AND q.c = 1 GROUP BY 1, d';

const countedQueries = [
  // How often a query runs counts for its loops, but not where a loop goes over what it gives.
  `SELECT s.a, (${inner}) FROM few AS s JOIN none AS z`,
  `SELECT s.a, (${inner}) FROM few AS s JOIN none AS z GROUP BY s.c`,
  `SELECT total((${inner})) FROM few AS s JOIN none AS z`,
  `SELECT total((${inner})) FROM few AS s JOIN none AS z GROUP BY s.b`,
  `SELECT total((${inner})) FROM few AS s JOIN none AS z GROUP BY z.a`,
  `SELECT total((${inner})) FROM none AS s`,
  `SELECT total(s.b IN (${inner})) FROM none AS s`,
  `SELECT total(s.b) FILTER (WHERE s.b IN (${inner})) FROM none AS s`,
  `SELECT min(z.a) FILTER (WHERE z.b IN (SELECT q.b FROM few AS q WHERE 1 = s.a AND
    (q.c, q.c, q.c) IN (SELECT o.b, 1, o.b FROM few AS o) GROUP BY 1, d)) FROM few AS s JOIN none AS z GROUP BY s.c`,
  'SELECT s.a FROM more AS s WHERE s.a IN (1, (SELECT DISTINCT q.c FROM more AS q WHERE q.a ORDER BY 1 LIMIT 5))',
  'SELECT s.a FROM more AS s WHERE s.a IN (1, (SELECT DISTINCT q.c FROM more AS q WHERE q.a ORDER BY 1 LIMIT NULL))',
  'SELECT s.a FROM more AS s WHERE s.a IN (SELECT DISTINCT q.c FROM more AS q WHERE q.a ORDER BY 1 LIMIT 5)',
  // The bounds of a column around, which are no key for a loop here, count for it all the same.
  ...['q.c BETWEEN s.b AND 1', 'q.c >= s.b', 'q.c >= s.b AND q.c <= 1', 's.b <= q.c AND q.c = 1'].flatMap(
    (condition) => [`substr(1, s.b) AND ${condition} ORDER BY 1`, `s.d AND ${condition}`],
  ).map((rest) => `SELECT (SELECT 1 FROM pairs AS q WHERE (SELECT s.a FROM some AS s WHERE ${rest}))`),
];

// The key of an automatic index can come from a query, but no condition on what the index or a Bloom filter holds can.
// They hold the columns that a query reads.
const keysOfQueries = [
  'r.k = (SELECT l.a)', 'r.k IS (SELECT l.b)', 'r.k = l.a + (SELECT 1)', 'r.k = (SELECT max(l.a, 2))',
  'r.k = (SELECT max(q.a) FROM l AS q WHERE q.a < l.a)', '(r.k, r.v) = (SELECT l.a, l.b)', 'r.k = (SELECT 2)',
  '(r.k, l.a) = (SELECT 2, 3)', 'r.k IN (SELECT l.a)', 'r.k IN (SELECT a FROM l)', 'r.k = l.a AND r.v > (SELECT 1)',
  'r.k = l.a AND r.v IN (SELECT b FROM l)', 'r.k = l.a AND r.v IN (SELECT 2)', 'r.k = l.a AND r.v = (SELECT l.b)',
  'r.k = l.a AND EXISTS (SELECT 1 FROM l AS q WHERE q.b = r.v)', 'r.k = l.a AND r.z > 1 AND (SELECT r.v) IS NOT NULL',
  'r.k = l.a AND r.z > 1 AND r.v = (SELECT 2)', 'r.k = (SELECT l.a) AND r.z > 1',
].flatMap((condition) => ['JOIN', 'LEFT JOIN'].flatMap((join) => [
  `SELECT l.rowid, r.rowid FROM l ${join} r ON ${condition}`,
  `SELECT l.a, (SELECT r.z), (SELECT count(*) FROM l AS q WHERE q.b = r.v) FROM l ${join} r ON ${condition}`,
  `SELECT l.a, r.z FROM l ${join} r ON ${condition} WHERE l.b IN (SELECT q.v FROM r AS q WHERE q.k > 0)`,
  `SELECT l.a, r.z FROM l ${join} r ON ${condition} JOIN r AS s ON s.k = (SELECT l.b) AND s.z > 0`,
]));

const searchedTables = [
  'CREATE TABLE l(a, b, c)',
  "INSERT INTO l VALUES (1, 2, 'p'), (2, 2, 'q'), (3, 'x', 'r'), (NULL, 1, 's'), (2, NULL, 't')",
  'CREATE TABLE r(k INT, v, z)',
  "INSERT INTO r VALUES (1, 2, 3), (2, 2, 1), (2, 5, 4), (3, 'x', NULL), (NULL, 2, 9), (4, NULL, 2), (6, 1, 2)",
];

// Statistics that give the loop over l many more rows than r has.
const countedSearches = [
  ...searchedTables,
  'CREATE INDEX rk ON r(k)',
  ...writeStatistics([['l', null, '1000000'], ['r', 'rk', '1000 2']]),
];

// A module gets the value of a query like any other one, the rows behind an IN as a whole or one by one, and a value of
// a row on its own. The arguments of a call are a query of their own in each of the loops that make it.
const calls = [
  "SELECT value FROM json_each((SELECT '[1,2]'))",
  "SELECT value, json, root FROM json_tree((SELECT '[1,[2]]'), (SELECT '$[1]'))",
  'SELECT value FROM json_each((SELECT json_group_array(k) FROM u))',
  'SELECT a, value FROM t, json_each((SELECT t.b))',
  'SELECT a, value FROM t, json_each((SELECT json_group_array(k + t.a) FROM u)) AS j WHERE j.value > (SELECT 2)',
  "SELECT a, value FROM t, json_each(CASE WHEN EXISTS (SELECT 1 FROM u WHERE k = t.a) THEN b ELSE '[0]' END)",
  "SELECT i.value, j.value FROM json_each((SELECT '[[1],[2,3]]')) AS i, json_each((SELECT i.value)) AS j",
  "SELECT value FROM json_each((SELECT '{'))",
  `SELECT value FROM json_each((SELECT ${FAILING}))`,
  "SELECT value FROM json_each((SELECT '[1]' WHERE 0))",
  ...['LEFT', 'RIGHT', 'FULL'].flatMap((join) => [
    `SELECT a, value FROM t ${join} JOIN json_each((SELECT '[1,2,9]')) ON value = a`,
    `SELECT a, value FROM t ${join} JOIN json_each((SELECT json_group_array(k) FROM u)) ON value = (SELECT a)`,
    `SELECT a, value FROM t ${join} JOIN json_each('[1,2,9]') ON value = a WHERE value > (SELECT 1)`,
    `SELECT a, value FROM t ${join} JOIN json_each('[1,2,9]') ON value IN (SELECT a) WHERE value IN (SELECT k FROM u)`,
    `SELECT a, value FROM json_each((SELECT '[1,2,9]')) ${join} JOIN t ON a = value`,
    `SELECT a, value FROM json_each('[1,2,9]') ${join} JOIN t ON a = (SELECT value) WHERE a IS NOT (SELECT 2)`,
    `SELECT a, value FROM t ${join} JOIN json_each ON json = (SELECT b)`,
    `SELECT a, value FROM t ${join} JOIN json_each ON json IN (SELECT b FROM t AS q) AND value = a`,
    `SELECT a, value FROM t ${join} JOIN json_each ON json IN (SELECT t.b)`,
    `SELECT a, value, k FROM t ${join} JOIN json_each((SELECT '[1,2,9]')) ON value = a ${join} JOIN u ON k = (SELECT a)`,
  ]),
];

const argumentsOfQueries = [
  "json = (SELECT '[1,2]')", "json IS (SELECT '[1,2]')", 'json = (SELECT NULL)', "(SELECT '[1,2]') = json",
  'json IN (SELECT b FROM t)', 'json IN (SELECT b FROM t WHERE a > 3)', 'json IN (SELECT b FROM t ORDER BY a DESC)',
  'json IN (SELECT b FROM t WHERE 0)', "json IN (VALUES ('[1,2]'), ('[3]'))", "json IN ((SELECT '[1,2]'), '[3]')",
  "json IN (SELECT b FROM t) AND root IN (SELECT '$')", "json = '[1,2]' AND root IN (SELECT p FROM u)",
  "json = '[1,[2,3]]' AND root IN (SELECT p FROM u) AND value > 1",
  'json IN (SELECT b FROM t) AND value IN (SELECT k FROM u)',
  "(json, root) IN (SELECT b, '$' FROM t)", "(root, json) IN (SELECT p, '[1,[2,3]]' FROM u)",
  "(json, value) IN (SELECT b, 2 FROM t)", "(json, root) = (SELECT '[1,2]', '$')", "(json, value) = (SELECT '[1,2]', 2)",
  "(json, value) IS (SELECT '[1,2]', 2)", "(json, value) > (SELECT '[1,2]', 1)", "(json, root) >= ('[1]', (SELECT '$'))",
  "json = '[1,2,3]' AND value > (SELECT 1)", "json = '[1,2,3]' AND value IN (SELECT 1)",
  "json = '[1,2,3]' AND (value, key) > (SELECT 1, 1)", "json = '[1,2,3]' AND (value, key) IN (SELECT 1, 0)",
  "json = '[1,2,3]' AND value <> (SELECT 2)", "json = '[1,2,3]' AND value IS NOT (SELECT 2)",
  "json = '[1,2,3]' AND value LIKE (SELECT '2')", "json = '[1,2,3]' AND EXISTS (SELECT 1 FROM u WHERE k = value)",
  "json = (SELECT '[1]') OR json = (SELECT '[2,3]')",
  'json = (SELECT b FROM t WHERE a = 1) OR json IN (SELECT b FROM t)',
  "json = '[1,2,3]' AND rowid IN (SELECT k FROM u)", "json IN (SELECT '[' || k || ']' FROM u WHERE k = value)",
].flatMap((condition) => [
  `SELECT value FROM json_each WHERE ${condition}`,
  `SELECT value FROM json_each WHERE ${condition} ORDER BY rowid`,
  `SELECT value FROM json_each WHERE ${condition} LIMIT 2 OFFSET 1`,
  `SELECT value FROM json_each WHERE ${condition} LIMIT (SELECT 2) OFFSET (SELECT 1)`,
  `SELECT DISTINCT value FROM json_each WHERE ${condition}`,
  `SELECT a, value FROM t CROSS JOIN json_each ON ${condition}`,
  `SELECT a, value FROM t LEFT JOIN json_each ON ${condition} WHERE a < 3`,
]);

const queriesOverCalls = [
  'SELECT a, (SELECT count(*) FROM json_each(t.b)) FROM t',
  'SELECT a, (SELECT value FROM json_each(t.b) LIMIT 1 OFFSET 1) FROM t',
  'SELECT a, (SELECT value FROM json_each(t.b) ORDER BY rowid DESC) FROM t',
  'SELECT a FROM t WHERE EXISTS (SELECT 1 FROM json_each(t.b) WHERE value = t.a)',
  "SELECT a FROM t WHERE a IN (SELECT value FROM json_each('[1,3,\"2\"]'))",
  'SELECT a FROM t WHERE a IN (SELECT value FROM json_each(t.b))',
  'SELECT a FROM t WHERE a IN (SELECT value FROM t AS q, json_each(q.b))',
  "SELECT k FROM u WHERE k IN (SELECT value FROM json_each('[1,2]'))",
  "SELECT k FROM u WHERE (k, p) IN (SELECT value, '$' FROM json_each('[1,2]'))",
  'SELECT a, (SELECT sum((SELECT max(k) FROM u WHERE k <= j.value)) FROM json_each(t.b) AS j) FROM t',
  'SELECT a, (SELECT group_concat(value) FROM json_each((SELECT t.b))) FROM t',
  "SELECT value, (SELECT p FROM u WHERE k = j.value) FROM json_each('[1,2,5]') AS j",
  "SELECT value, (SELECT value + 1) FROM json_each('[1,2,5]') GROUP BY value HAVING value IN (SELECT k FROM u)",
  // A value of a query has the subtype that the last function gave it.
  "SELECT json_array((SELECT value FROM json_each('[[1],2]')), (SELECT json(value) FROM json_each('[[1],2]')))",
  "SELECT json_object('a', (SELECT json_group_array(value) FROM json_each('[[1],2]') WHERE type = 'integer'))",
  'SELECT a, json_array((SELECT json_group_array(value) FROM json_each(t.b)), t.b) FROM t',
  "SELECT json_quote((SELECT json FROM json_each('[1]'))), json_quote((SELECT jsonb(value) FROM json_each('[[1]]')))",
];

const documents = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b)',
  "INSERT INTO t VALUES (1, '[1,2]'), (2, '[3,1,2]'), (3, NULL), (4, '[]'), (5, '7')",
  'CREATE TABLE u(k, p)',
  "INSERT INTO u VALUES (1, '$'), (2, '$[1]'), (2, '$'), (NULL, '$'), (0, NULL)",
];

export const plannerInnerQueryCases = createPlannerCases([
  { name: 'columns that a query reads through an index', statements: readThroughIndexes, setup: tables },
  { name: 'rows of values beside a query', statements: rowsOfValues, setup: tables },
  { name: 'results with a query that a term names', statements: namedResults, setup: tables },
  { name: 'functions behind the name of a result', statements: namedFunctions, setup: tables },
  { name: 'like functions around a query', statements: [...likeFunctions, ...functionsOverQueries], setup: tables },
  { name: 'ordered rows of a function over a query', statements: orderedFunctions, setup: tables },
  { name: 'columns around a query', statements: columnsAround, setup: tables },
  { name: 'lists and sets that are needed twice', statements: listedValues, setup: tables },
  { name: 'expressions that an index holds', statements: expressionsInIndexes, setup: expressionIndexes },
  { name: 'queries over counted tables', statements: countedQueries, setup: countedTables },
  { name: 'queries beside an automatic index', statements: keysOfQueries, setup: searchedTables },
  { name: 'queries beside a Bloom filter', statements: keysOfQueries, setup: countedSearches },
  { name: 'queries within the arguments of a call', statements: calls, setup: documents },
  { name: 'queries within the conditions of a call', statements: argumentsOfQueries, setup: documents },
  { name: 'calls within a query', statements: queriesOverCalls, setup: documents },
]);
