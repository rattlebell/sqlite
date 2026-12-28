import { createBothAnswersCases } from '../../planner/both-answers.mjs';
import { createPlannerCases } from '../../planner/sessions.mjs';
import { exclusions, frameUnits, listFrames, losesFilteredRows } from '../../planner/windows.mjs';

// The rows and the plans of queries with functions over windows.

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b INT, c TEXT, d)',
  'CREATE INDEX t_b ON t(b)',
  'CREATE TABLE u(x INT, y TEXT COLLATE NOCASE, z)',
  'CREATE TABLE k(p TEXT PRIMARY KEY, n INT) WITHOUT ROWID',
  'CREATE TABLE empty(a, b)',
  'CREATE VIEW sums AS SELECT a, b, sum(b) OVER (ORDER BY a) AS s FROM t',
  'CREATE VIEW numbers AS SELECT x + 0 AS n, CAST(x AS TEXT) AS q FROM u',
  'CREATE VIEW two AS SELECT (SELECT 2) AS x',
  "INSERT INTO t VALUES (1, 3, 'x', 'p'), (2, 1, 'y', 'q'), (3, 3, 'X', NULL), (4, 2, NULL, 7)",
  "INSERT INTO t VALUES (5, NULL, 'y', x'01'), (6, 1, 'z', 2.5), (7, 2, 'x', 'p')",
  "INSERT INTO u VALUES (1, 'a', 2), (2, 'A', 3), (3, 'b', 4), (1, 'B', 5)",
  "INSERT INTO k VALUES ('p', 1), ('q', 2), ('r', 3)",
];

// Peers, NULLs, and values that no distance can be added to stand in c. There is a table of one row, and one of none.
const frameSetup = [
  'CREATE TABLE many(a INTEGER PRIMARY KEY, b, c, d)',
  "INSERT INTO many VALUES (1, 1, 1, 'one'), (2, 2, 1, 'two'), (3, NULL, 2, 'three'), (4, 4, NULL, 'four')",
  "INSERT INTO many VALUES (5, 5, NULL, NULL), (6, -6, 3.5, 'six'), (7, 7, 6, 'seven'), (8, 8, 'x', 'eight')",
  "INSERT INTO many VALUES (9, 9, x'00', 'nine'), (10, 2, 6, 'ten'), (11, 3, 6, 'eleven')",
  'CREATE TABLE one(a, b, c, d)',
  "INSERT INTO one VALUES (1, 2, 3, 'x')",
  'CREATE TABLE none(a, b, c, d)',
];

const writeCalls = (frame) => [
  ...['sum(b)', 'count(*)', 'min(b)', 'max(d)', `${losesFilteredRows(frame) ? 'max' : 'avg'}(b) FILTER (WHERE b > 1)`],
  ...['group_concat(d, a)', 'json_group_array(d)', 'first_value(d)', 'nth_value(d, 2)', 'last_value(d)'],
  ...['row_number()', 'lead(a)'],
].map((call) => `${call} OVER w`).join(', ');

const writeFramed = (table, order, frame) =>
  `SELECT a, ${writeCalls(frame)} FROM ${table} WINDOW w AS (${order} ${frame})`;

const framed = (unit) => listFrames(unit, ['1', '2'])
  .flatMap((bounds) => exclusions.map((exclusion) => `${bounds}${exclusion}`))
  .flatMap((frame) => [
    writeFramed('many', 'ORDER BY c', frame),
    writeFramed('many', 'PARTITION BY a % 2 ORDER BY c DESC NULLS FIRST', frame),
    writeFramed('one', 'ORDER BY c', frame),
    writeFramed('none', 'ORDER BY c', frame),
  ]);

const frameForms = [
  'SELECT a, sum(b) OVER (ORDER BY c) FROM many',
  'SELECT a, sum(b) OVER () FROM many',
  'SELECT a, sum(b) OVER (ROWS 1 PRECEDING) FROM many',
  'SELECT a, sum(b) OVER (RANGE CURRENT ROW) FROM many',
  'SELECT a, sum(b) OVER (RANGE BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING EXCLUDE GROUP) FROM many',
  'SELECT a, sum(b) OVER (ORDER BY c, a RANGE BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING) FROM many',
  'SELECT a, sum(b) OVER (ORDER BY a ROWS 0 PRECEDING), sum(b) OVER (ORDER BY a ROWS 100 PRECEDING) FROM many',
  // A distance of 0 does not say that the frame ends behind or in front of the row at hand.
  'SELECT a, sum(b) OVER (ORDER BY a ROWS BETWEEN UNBOUNDED PRECEDING AND 0 PRECEDING) FROM many',
  'SELECT a, sum(b) OVER (ORDER BY a ROWS BETWEEN 0 FOLLOWING AND 0 FOLLOWING) FROM many',
  'SELECT a, sum(b) OVER (ORDER BY a ROWS BETWEEN 1 - 1 FOLLOWING AND UNBOUNDED FOLLOWING) FROM many',
  // Each frame ends in front of where it begins.
  'SELECT a, count(*) OVER w, max(a) OVER w, first_value(a) OVER w FROM many ' +
    'WINDOW w AS (ORDER BY a ROWS BETWEEN 5 FOLLOWING AND 2 FOLLOWING)',
  'SELECT a, count(*) OVER w, json_group_array(a) OVER w FROM many ' +
    'WINDOW w AS (ORDER BY a ROWS BETWEEN 1 PRECEDING AND 2 PRECEDING EXCLUDE TIES)',
  'SELECT a, count(*) OVER (ORDER BY a RANGE BETWEEN 3 FOLLOWING AND 1 FOLLOWING), ' +
    'count(*) OVER (ORDER BY a RANGE BETWEEN 1 PRECEDING AND 3 PRECEDING) FROM many',
  'SELECT a, count(*) OVER (ORDER BY a GROUPS BETWEEN 3 FOLLOWING AND 1 FOLLOWING), ' +
    'count(*) OVER (ORDER BY a GROUPS BETWEEN 1 PRECEDING AND 3 PRECEDING) FROM many',
  // What a distance is.
  "SELECT a, sum(b) OVER (ORDER BY a ROWS '2' PRECEDING), sum(b) OVER (ORDER BY a RANGE '2' PRECEDING) FROM many",
  'SELECT a, sum(b) OVER (ORDER BY a ROWS 1 + 1 PRECEDING), sum(b) OVER (ORDER BY a GROUPS abs(-1) PRECEDING) ' +
    'FROM many',
  'SELECT a, sum(b) OVER (ORDER BY a RANGE 1.5 PRECEDING), sum(b) OVER (ORDER BY a ROWS 2.0 PRECEDING) FROM many',
  'SELECT a, sum(a) OVER (ORDER BY -a DESC RANGE BETWEEN 1 PRECEDING AND 1 FOLLOWING) FROM many',
  'SELECT a, sum(a) OVER (ORDER BY a RANGE BETWEEN 9223372036854775807 PRECEDING AND 9223372036854775807 FOLLOWING) ' +
    'FROM many',
  'SELECT a, sum(b) OVER (ORDER BY d RANGE 1 PRECEDING) FROM many',
  'SELECT a, sum(b) OVER (ORDER BY a ROWS -1 PRECEDING) FROM many',
  'SELECT a, sum(b) OVER (ORDER BY a ROWS BETWEEN CURRENT ROW AND -1 FOLLOWING) FROM many',
  'SELECT a, sum(b) OVER (ORDER BY a ROWS 1.5 PRECEDING) FROM many',
  'SELECT a, sum(b) OVER (ORDER BY a ROWS NULL PRECEDING) FROM many',
  'SELECT a, sum(b) OVER (ORDER BY a RANGE NULL PRECEDING) FROM many',
  "SELECT a, sum(b) OVER (ORDER BY a RANGE 'x' PRECEDING) FROM many",
  "SELECT a, sum(b) OVER (ORDER BY a RANGE x'31' PRECEDING) FROM many",
  'SELECT a, sum(b) OVER (ORDER BY a RANGE BETWEEN CURRENT ROW AND -0.5 FOLLOWING) FROM many',
  'SELECT a, sum(b) OVER (ORDER BY a GROUPS -1 PRECEDING) FROM many',
  "SELECT a, sum(b) OVER (ORDER BY a GROUPS BETWEEN 1 PRECEDING AND 'z' FOLLOWING) FROM many",
  // Nobody computes the distance without a row.
  'SELECT a, sum(b) OVER (ORDER BY a ROWS -1 PRECEDING) FROM none',
];

const functions = [
  'SELECT a, rank() OVER w, dense_rank() OVER w, row_number() OVER w, percent_rank() OVER w, cume_dist() OVER w, ' +
    'ntile(3) OVER w FROM t WINDOW w AS (ORDER BY b)',
  'SELECT a, rank() OVER w, dense_rank() OVER w, percent_rank() OVER w, cume_dist() OVER w, ntile(9) OVER w ' +
    'FROM t WINDOW w AS (PARTITION BY b)',
  "SELECT a, lag(a) OVER w, lead(a, 2) OVER w, lag(a, 1, 'none') OVER w, lead(a, b, c) OVER w, lead(a, -1) OVER w, " +
    'lag(a, 0) OVER w, lag(a, 1.5) OVER w, lag(a, NULL) OVER w FROM t WINDOW w AS (ORDER BY c, a)',
  'SELECT a, first_value(d) OVER w, last_value(d) OVER w, nth_value(d, 3) OVER w, nth_value(d, a) OVER w ' +
    'FROM t WINDOW w AS (ORDER BY c)',
  'SELECT a, nth_value(a, 2) OVER w, first_value(a) OVER w, last_value(a) OVER w, min(a) OVER w FROM t ' +
    'WINDOW w AS (ORDER BY a ROWS BETWEEN 1 FOLLOWING AND 3 FOLLOWING)',
  'SELECT a, nth_value(a, a) OVER (ORDER BY a RANGE BETWEEN 2 PRECEDING AND 3 FOLLOWING EXCLUDE CURRENT ROW) FROM t',
  // A window of its own frame for each of these, whatever stands there.
  'SELECT a, ntile(2) OVER w, lead(a) OVER w, row_number() OVER w FROM t WINDOW w AS (ORDER BY a ROWS 1 PRECEDING)',
  'SELECT total(b) OVER (ORDER BY a), avg(b) OVER w, sum(b + 0.1) OVER w, sum(b * 1e300 * 1e10) OVER w FROM t ' +
    'WINDOW w AS (ORDER BY a ROWS 1 PRECEDING)',
  "SELECT group_concat(c, a) OVER w, group_concat(c) OVER w, group_concat(c, NULL) OVER w, string_agg(c, '') OVER w " +
    'FROM t WINDOW w AS (ORDER BY a ROWS 2 PRECEDING)',
  'SELECT group_concat(c, a) OVER (ORDER BY a GROUPS BETWEEN 1 FOLLOWING AND 2 FOLLOWING) FROM t',
  'SELECT a, json_group_object(a, c) OVER w, json_group_array(json(a)) OVER w, json_group_array(json_array(a, d)) ' +
    'FILTER (WHERE a <> 3) OVER w FROM t WHERE a <> 5 ' +
    'WINDOW w AS (ORDER BY a ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING)',
  'SELECT y, min(y) OVER w, max(y) OVER w FROM u WINDOW w AS (ORDER BY x ROWS 1 PRECEDING)',
  'SELECT y, count(*) OVER w, min(y) OVER w, group_concat(y) OVER (ORDER BY y COLLATE binary) FROM u ' +
    'WINDOW w AS (PARTITION BY y)',
  "SELECT a, count(*) FILTER (WHERE b > 1) OVER (ORDER BY a), sum(b) FILTER (WHERE c = 'x') " +
    'OVER (ORDER BY a ROWS BETWEEN CURRENT ROW AND 2 FOLLOWING) FROM t',
  // FILTER over other frames whose first rows are in none, and beside calls that count rows.
  ...[
    'GROUPS BETWEEN 1 FOLLOWING AND 2 FOLLOWING', 'RANGE BETWEEN 1 FOLLOWING AND 2 FOLLOWING',
    'ROWS BETWEEN 1 FOLLOWING AND 2 FOLLOWING EXCLUDE NO OTHERS', 'ROWS BETWEEN 3 PRECEDING AND 2 PRECEDING',
    'ROWS BETWEEN 0 FOLLOWING AND 2 FOLLOWING',
  ].map((frame) =>
    'SELECT a, group_concat(a) FILTER (WHERE a % 2) OVER w, count(*) FILTER (WHERE a > 2) OVER w, sum(b) OVER w, ' +
      `first_value(a) OVER w FROM t WINDOW w AS (ORDER BY a ${frame})`),
  'SELECT a, max(b) FILTER (WHERE a % 2) OVER w, first_value(a) OVER w, sum(b) OVER w FROM t ' +
    'WINDOW w AS (ORDER BY a ROWS BETWEEN 2 FOLLOWING AND 3 FOLLOWING)',
  // An argument that fails for a row in no frame.
  ...['', 'FILTER (WHERE a <> 3)'].map((filter) =>
    `SELECT a, json_group_array(json(c)) ${filter} OVER (ORDER BY a ROWS BETWEEN 1 FOLLOWING AND 2 FOLLOWING) FROM t`),
  'SELECT a, nth_value(d, 1.0) OVER () FROM t',
  'SELECT a, nth_value(d, 0) OVER () FROM t',
  "SELECT a, nth_value(d, 'x') OVER () FROM t",
  'SELECT a, nth_value(d, 1.5) OVER () FROM t',
  'SELECT a, nth_value(d, 0) OVER (ORDER BY a EXCLUDE CURRENT ROW) FROM t',
  'SELECT ntile(0) OVER () FROM t',
  'SELECT ntile(-1) OVER (ORDER BY a) FROM t',
  'SELECT ntile(NULL) OVER (ORDER BY a) FROM t',
];

// EXCLUDE NO OTHERS has each sum begin anew, so that it is rounded otherwise than one that rows leave.
const sums = [
  'SELECT sum(9223372036854775807) OVER (ORDER BY a ROWS 1 PRECEDING) FROM t',
  'SELECT sum(9223372036854775807) OVER (ORDER BY a ROWS CURRENT ROW) FROM t',
  'SELECT sum(9223372036854775807) OVER (ORDER BY a ROWS CURRENT ROW EXCLUDE NO OTHERS) FROM t',
  'SELECT total(9223372036854775807) OVER (ORDER BY a ROWS 1 PRECEDING) FROM t',
  'SELECT sum(CASE a WHEN 3 THEN 1e308 ELSE 0.1 END * 10) OVER (ORDER BY a ROWS 1 PRECEDING) FROM t',
  ...['', ' EXCLUDE NO OTHERS'].map((exclusion) =>
    `SELECT sum(CASE a WHEN 3 THEN 1e17 ELSE 0.1 END) OVER (ORDER BY a ROWS 1 PRECEDING${exclusion}) FROM t`),
];

const named = [
  'SELECT a, sum(b) OVER (w ROWS 1 PRECEDING), max(b) OVER (w RANGE CURRENT ROW) FROM t ' +
    'WINDOW w AS (PARTITION BY c ORDER BY a)',
  'SELECT a, sum(b) OVER (w ORDER BY a), count(*) OVER w, count(*) OVER (w ORDER BY b) FROM t ' +
    'WINDOW w AS (PARTITION BY c)',
  'SELECT a, sum(b) OVER w2 FROM t WINDOW w1 AS (PARTITION BY b), w2 AS (w1 ORDER BY a ROWS 1 PRECEDING)',
  'SELECT a, sum(b) OVER w FROM t WINDOW w AS (ORDER BY a), unused AS (PARTITION BY b)',
  // The queries of a window with a name are copied with it.
  ...['OVER w', 'OVER (w ORDER BY b)', 'OVER (w ROWS CURRENT ROW)'].map((over) =>
    `SELECT sum(1) OVER w, total(1) ${over} FROM t WINDOW w AS (PARTITION BY (SELECT x FROM two))`),
  'SELECT sum(1) OVER w2, total(1) OVER w1 FROM t ' +
    'WINDOW w1 AS (PARTITION BY (SELECT x FROM two)), w2 AS (w1 ORDER BY (SELECT x + 1 FROM two))',
  'WITH c AS (SELECT * FROM two) SELECT sum(1) OVER w, rank() OVER w FROM t ' +
    'WINDOW w AS (PARTITION BY (SELECT x FROM c))',
  'SELECT sum(a) OVER (w ORDER BY a) FROM t WINDOW w AS (ORDER BY b)',
  'SELECT sum(a) OVER (w PARTITION BY a) FROM t WINDOW w AS (ORDER BY b)',
  'SELECT sum(a) OVER (w) FROM t WINDOW w AS (ROWS 1 PRECEDING)',
  'SELECT sum(a) OVER nosuch FROM t',
];

// Calls over the same window go through the rows together.
const several = [
  'SELECT a, sum(b) OVER (PARTITION BY b ORDER BY a), count(*) OVER (ORDER BY c), ' +
    'max(a) OVER (PARTITION BY b ORDER BY a) FROM t',
  'SELECT a, sum(b) OVER w1, sum(b) OVER w2, sum(b) OVER w3 FROM t ' +
    'WINDOW w1 AS (ORDER BY a), w2 AS (ORDER BY b, a), w3 AS (ORDER BY c, a)',
  'SELECT a, sum(b) OVER (ORDER BY a) + sum(b) OVER (ORDER BY a), sum(b) OVER (ORDER BY a) FROM t',
  'SELECT sum(a) OVER (ORDER BY b), sum(a) OVER (ORDER BY b DESC), sum(a) OVER (ORDER BY b NULLS LAST), ' +
    'sum(a) OVER (ORDER BY b COLLATE nocase) FROM t',
  'SELECT sum(a) OVER (ORDER BY b, a ROWS 1 PRECEDING), sum(a) OVER (ORDER BY b, a ROWS 2 PRECEDING), ' +
    'sum(a) OVER (ORDER BY b, a ROWS 1 PRECEDING EXCLUDE GROUP) FROM t',
  'SELECT sum(a) OVER (ORDER BY b ROWS 1 PRECEDING), sum(a) OVER (ORDER BY b ROWS 1 PRECEDING EXCLUDE NO OTHERS) ' +
    'FROM t',
  'SELECT sum(a) OVER (PARTITION BY d ORDER BY d DESC), sum(b) OVER (ORDER BY c) FROM t',
  // A window with a query is not even the same as itself.
  'SELECT sum(a) OVER w, count(*) OVER w FROM t WINDOW w AS (ORDER BY (SELECT 1))',
  'SELECT sum(1) OVER (ORDER BY 3), sum(1) OVER (ORDER BY 4), sum(1) OVER (ORDER BY -3), ' +
    'sum(1) OVER (ORDER BY NULL) FROM t',
  // Two windows are the same or not down to a COLLATE, a sign, and the order within a call.
  ...['1 COLLATE nocase', '+-1 COLLATE nocase', '+(1 COLLATE nocase)', '-a COLLATE nocase', "+'x' COLLATE nocase"]
    .map((term) => `SELECT nth_value(a, 2) OVER (ORDER BY ${term}), ntile(7) OVER (ORDER BY ${term}) FROM t`),
  ...['max(a)', 'max(DISTINCT a)', 'max(a ORDER BY c)', 'max(a ORDER BY 1 NULLS LAST)', '+-1, max(a)'].map((term) =>
    `SELECT nth_value(b, 2) OVER (ORDER BY ${term}), ntile(7) OVER (ORDER BY ${term}) FROM t GROUP BY b`),
];

// A value that comes out of the query within compares as a column does, so by its own collation and not by that of the
// other side.
const compared = [
  ...[
    'max(z) = y', 'y = max(z)', 'group_concat(z) IN (SELECT y FROM u)', "group_concat(z) IN (y, 'q')",
    'group_concat(z) BETWEEN y AND y', '(group_concat(z), 1) = (y, 1)', 'CASE group_concat(z) WHEN y THEN 1 ELSE 0 END',
    'nullif(group_concat(z), y)', 'max(group_concat(z), y)', '+group_concat(z) = y', 'likely(group_concat(z)) = y',
    '(SELECT group_concat(u.z) = w.y FROM u AS w)',
  ].flatMap((value) => [
    `SELECT ${value}, sum(1) OVER () FROM u GROUP BY y`,
    `SELECT sum(1) OVER (ORDER BY ${value}) FROM u GROUP BY y`,
  ]),
  'SELECT group_concat(z) OVER (ORDER BY x, z ROWS CURRENT ROW) = y, sum(1) OVER () FROM u',
  'SELECT sum(1) OVER (), group_concat(z) OVER (ORDER BY x, z ROWS CURRENT ROW) IN (SELECT y FROM u) FROM u',
  'SELECT sum(1) OVER () FROM u GROUP BY y HAVING group_concat(z) = y ORDER BY group_concat(z) = y',
  // A value that a query reads from beside the window is a column there, by which a search is weighed.
  ...['o.x = o.z', 'o.x = 1'].map((condition) =>
    `SELECT count(*) OVER (), (SELECT i.c FROM t i WHERE ${condition} ORDER BY o.y, i.a) FROM u o`),
];

// SQLite finds the types of the sources of a query with windows twice, and the second time it knows more of a column of
// the query around. What reads the query from outside goes by the first types or by the second ones. s is such a source.
const typedSources = [
  { around: "(SELECT 'a' COLLATE nocase AS y)", other: "'A'" },
  { around: '(SELECT x AS y FROM u)', other: "'1'" },
];
const typed = typedSources.flatMap(({ around, other }) => [
  `(SELECT s.b = ${other} FROM s)`,
  `(SELECT max(s.b = ${other}) OVER () FROM s)`,
  `(SELECT count(*) OVER () FROM s WHERE s.b = ${other})`,
  `(SELECT max(s.b = ${other}) OVER () FROM s JOIN (SELECT 1) ON s.b = ${other})`,
  `(SELECT v.b = ${other} FROM (SELECT s.b, row_number() OVER () FROM s) AS v)`,
  `(SELECT count(*) FROM (SELECT s.b, count(*) OVER () FROM s UNION SELECT ${other}, 1))`,
  `(SELECT s.b FROM s ORDER BY row_number() OVER ()) = ${other}`,
  `(${other}, 1) = (SELECT s.b, row_number() OVER () FROM s)`,
  `CASE ${other} WHEN (SELECT s.b FROM s ORDER BY row_number() OVER ()) THEN 1 END`,
  `${other} IN (SELECT s.b FROM s LIMIT 1)`,
  `${other} IN (SELECT s.b FROM s ORDER BY row_number() OVER ())`,
  `EXISTS (SELECT 1 FROM s WHERE s.b = ${other} ORDER BY row_number() OVER ())`,
  `EXISTS (SELECT row_number() OVER () FROM s WHERE s.b = ${other})`,
  // A query within one with windows, which is written once the types of s are known.
  `(SELECT (SELECT max(v.d = ${other}) OVER () FROM (SELECT s.b AS d) AS v) + row_number() OVER () FROM s)`,
  `(SELECT (${other} IN (SELECT v.d FROM (SELECT s.b AS d) AS v ORDER BY rank() OVER ())) + rank() OVER () FROM s)`,
  `(SELECT (SELECT count(*) FROM (SELECT s.b UNION SELECT ${other})) + row_number() OVER () FROM s)`,
  '(WITH RECURSIVE r(b, n) AS ' +
    `(SELECT o.y, 1 UNION ALL SELECT b, n + (b = ${other}) + 1 FROM r WHERE n < 4) ` +
    `SELECT group_concat((b = ${other}) || n) OVER () FROM r)`,
].map((value) => `SELECT ${value.replaceAll('FROM s', 'FROM (SELECT o.y AS b) AS s')} FROM ${around} AS o`));

const ordered = [
  'SELECT a, sum(b) OVER (ORDER BY c) AS x FROM t ORDER BY x',
  'SELECT a, sum(b) OVER (ORDER BY c) AS x FROM t ORDER BY 2 DESC, 1',
  'SELECT a, sum(b) OVER (ORDER BY c) AS x FROM t ORDER BY x + 1, a',
  'SELECT a, sum(b) OVER (ORDER BY c) AS x FROM t ORDER BY sum(b) OVER (ORDER BY c), a',
  // The rows are in this order for the window already, or not.
  'SELECT a, sum(b) OVER (ORDER BY c) FROM t ORDER BY c',
  'SELECT a, sum(b) OVER (ORDER BY c, a) FROM t ORDER BY c',
  'SELECT a, sum(b) OVER (ORDER BY c, a) FROM t ORDER BY c DESC',
  'SELECT a, b, sum(a) OVER (PARTITION BY b) FROM t ORDER BY b, a',
  'SELECT a, sum(b) OVER (ORDER BY a COLLATE nocase) FROM t ORDER BY 1 COLLATE nocase',
  'SELECT x FROM (SELECT a AS x, rank() OVER (PARTITION BY a) FROM t ORDER BY 1) ORDER BY x',
  'SELECT a FROM t ORDER BY sum(b) OVER (ORDER BY c, a)',
  'SELECT a FROM t ORDER BY row_number() OVER (ORDER BY c DESC, a), a',
  'SELECT * FROM t ORDER BY rank() OVER (ORDER BY b), a LIMIT 2',
  'SELECT a, sum(b) OVER w1 AS p, sum(b) OVER w2 AS q FROM t WINDOW w1 AS (ORDER BY a), w2 AS (ORDER BY b, a) ' +
    'ORDER BY q, p',
  "SELECT a, sum(b) OVER (ORDER BY a) x, count(*) OVER (ORDER BY b) y FROM t ORDER BY y + 1, x || 'q'",
  'SELECT DISTINCT sum(b) OVER (ORDER BY c) FROM t',
  'SELECT DISTINCT sum(b) OVER (ORDER BY c) AS x FROM t ORDER BY x LIMIT 2',
  'SELECT DISTINCT c, count(*) OVER (PARTITION BY c) FROM t ORDER BY 1',
  'SELECT DISTINCT count(*) OVER (PARTITION BY c) FROM t ORDER BY c',
  'SELECT DISTINCT b, sum(b) OVER (PARTITION BY b) x FROM t ORDER BY x, b LIMIT 3 OFFSET 1',
  'SELECT a, sum(b) OVER () FROM t LIMIT 3',
  'SELECT a, sum(b) OVER () FROM t LIMIT 3 OFFSET 2',
  'SELECT a, sum(b) OVER (ORDER BY c) FROM t ORDER BY a DESC LIMIT 3 OFFSET 1',
  'SELECT a, sum(b) OVER (ORDER BY c) FROM t ORDER BY a DESC LIMIT 0',
];

const plain = [
  'SELECT sum(1) OVER ()',
  'SELECT row_number() OVER (), 5 WHERE 0',
  'SELECT row_number() OVER (ORDER BY 1 COLLATE nocase), 1 ORDER BY 1',
  'SELECT a, sum(b) OVER (ORDER BY a) FROM t WHERE b = 3 OR a = 2',
  'SELECT a, b, sum(a) OVER (ORDER BY b) FROM t',
  'SELECT p, sum(n) OVER (ORDER BY p DESC) FROM k ORDER BY p',
  'SELECT rowid, *, sum(x) OVER (PARTITION BY y) FROM u ORDER BY rowid',
  'SELECT t.a, u.x, sum(t.a) OVER (PARTITION BY u.y ORDER BY t.a) FROM t, u WHERE t.b = u.x',
  'SELECT t.a, u.x FROM t LEFT JOIN u ON u.x = t.b AND u.z > 3 ORDER BY sum(u.x) OVER (ORDER BY t.a, u.z), 1',
  'SELECT t.a, count(u.x) OVER w, group_concat(u.y) OVER (w ORDER BY u.z) FROM t RIGHT JOIN u ON u.x = t.b ' +
    'WINDOW w AS (PARTITION BY t.a)',
  'SELECT t.a, sum(u.x) OVER (ORDER BY t.a, u.z) FROM t FULL JOIN u ON u.x = t.b',
  "SELECT a + sum(b) OVER (ORDER BY a), CASE WHEN count(*) OVER () > 3 THEN 'm' ELSE 'f' END FROM t",
  'SELECT a, sum(b) OVER (ORDER BY a) IN (3, 7, 9), (sum(b) OVER (ORDER BY a), 1) = (3, 1) FROM t',
  "SELECT a, max(c) OVER (ORDER BY a) COLLATE nocase = 'X', max(c) OVER (ORDER BY a) LIKE 'x' FROM t",
  'SELECT typeof(sum(b) OVER (ORDER BY a)), c = lag(c) OVER (ORDER BY a), c < 5 FROM t',
  "SELECT q, sum(n) OVER (ORDER BY q), q = 1, q || '' FROM numbers",
  'SELECT json_array(json_group_array(a) OVER (ORDER BY a), json_array(a), lag(json_array(a)) OVER (ORDER BY a)) ' +
    'FROM t',
];

const grouped = [
  'SELECT b, sum(count(*)) OVER (ORDER BY b), count(*) FROM t GROUP BY b',
  'SELECT b, sum(count(*)) OVER (ORDER BY b), group_concat(a) FROM t GROUP BY b HAVING count(*) > 1 ORDER BY b DESC',
  'SELECT b, rank() OVER (ORDER BY sum(a)) FROM t GROUP BY b',
  'SELECT sum(sum(a)) OVER (), max(a) FROM t',
  'SELECT count(*) OVER (PARTITION BY b) FROM t GROUP BY b ORDER BY count(*)',
  'SELECT b, count(*) AS n, rank() OVER (ORDER BY count(*) DESC) AS r FROM t GROUP BY 1 HAVING n > 1 ORDER BY r + 0, b',
  'SELECT b, count(DISTINCT c), sum(count(DISTINCT c)) OVER (ORDER BY b) FROM t GROUP BY b',
  'SELECT b, a, max(a), sum(max(a)) OVER (ORDER BY b), sum(a) OVER (ORDER BY b) FROM t GROUP BY b',
  'SELECT b % 2 AS p, sum(a), sum(sum(a)) OVER (PARTITION BY b % 2 ORDER BY b) FROM t GROUP BY b, p',
  'SELECT count(*), sum(count(*)) OVER () FROM t WHERE 0',
  'SELECT max(a), c, first_value(c) OVER () FROM t',
  'SELECT min(c) OVER w FROM t GROUP BY c COLLATE nocase WINDOW w AS (ORDER BY c COLLATE nocase)',
  'SELECT min(b) OVER w FROM t GROUP BY b WINDOW w AS (ORDER BY b COLLATE nocase)',
  // Which calls of a function over the rows are one.
  'SELECT sum(DISTINCT a) AS y, max(sum(DISTINCT a)) OVER (ORDER BY c) FROM t ORDER BY sum(DISTINCT a)',
  'SELECT sum(DISTINCT a) AS y, max(sum(DISTINCT a)) OVER (ORDER BY sum(DISTINCT a)) FROM t ORDER BY y',
  'SELECT max(sum(DISTINCT a)) OVER (ORDER BY count(DISTINCT a)), count(DISTINCT a), sum(DISTINCT a) FROM t GROUP BY b',
  'SELECT json_group_array(sum(DISTINCT a)) OVER (), sum(DISTINCT a) FROM t',
  'SELECT json_array(sum(DISTINCT a)) AS x, max(1) OVER (), sum(DISTINCT a) FROM t ORDER BY x || 1',
  // Whether the query within still has a function over the rows decides whether it may have a HAVING.
  'SELECT count(*) OVER (ORDER BY sum(a)) FROM t HAVING count(*) > 0',
  'SELECT sum(1) FILTER (WHERE sum(a)) OVER () FROM t HAVING count(*) > 0',
  'SELECT sum(1) OVER w, sum(b) FROM t HAVING count(*) > 0 WINDOW w AS (PARTITION BY sum(a))',
  'SELECT json_group_array(sum(a)) OVER () FROM t HAVING count(*) > 0',
  'SELECT sum(sum(a)) OVER () AS x FROM t HAVING count(*) > 0 ORDER BY x + max(a)',
  'SELECT sum(sum(a)) OVER () FROM t GROUP BY b HAVING count(*) > 0',
];

const aroundQueries = [
  'SELECT a, sum((SELECT x FROM u WHERE x = b)) OVER (ORDER BY a) FROM t',
  'SELECT a, sum(a) OVER (ORDER BY (SELECT max(x) FROM u WHERE x <= b)) FROM t',
  'SELECT a, sum(a) OVER (PARTITION BY (SELECT max(x) FROM u WHERE x <= b)) FROM t',
  'SELECT a, sum(a) OVER (ORDER BY a) + (SELECT max(x) FROM u WHERE x <= b) AS q FROM t ORDER BY q',
  'SELECT b, (SELECT sum(x) FROM u WHERE x < b), sum(a) OVER (ORDER BY b) FROM t GROUP BY b',
  'SELECT x, sum(x IN (SELECT a FROM t)) OVER (ORDER BY z), EXISTS (SELECT 1 FROM t WHERE a = x) FROM u',
  'SELECT x, sum(x) FILTER (WHERE x IN (SELECT a FROM t WHERE b > 1)) OVER (ORDER BY z ROWS 1 PRECEDING) FROM u',
  // The arguments of a function that reads subtypes are computed wherever a row comes or goes.
  ...['ROWS BETWEEN 1 PRECEDING AND 1 FOLLOWING', 'RANGE BETWEEN 1 PRECEDING AND 1 FOLLOWING EXCLUDE TIES',
    'GROUPS BETWEEN 2 PRECEDING AND 1 PRECEDING', 'RANGE BETWEEN 2 FOLLOWING AND 3 FOLLOWING'].flatMap((frame) =>
    ['SELECT a FROM t WHERE a = x', 'SELECT count(*) FROM t'].map((query) =>
      `SELECT x, json_group_array((${query})) OVER (ORDER BY z ${frame}) FROM u`)),
  // SQLite copies the first operand of these each time that it writes one, with the queries in it.
  ...[
    '(SELECT 1) BETWEEN 1 AND 1', 'CASE (SELECT a) WHEN 1 THEN 1 END', '((SELECT 1), 1) IN (SELECT 1, 1)',
    '(SELECT 1) = 1',
  ].flatMap((value) => ['', 'ORDER BY a ROWS 1 PRECEDING'].map((window) =>
    `SELECT json_group_array(${value}) OVER (${window}) FROM t`)),
  ...['ORDER BY (SELECT i FROM c)', 'PARTITION BY (SELECT i FROM c) ORDER BY a'].map((window) =>
    `WITH c(i) AS (SELECT x FROM u) SELECT sum(a) OVER (${window}) FROM t`),
  ...['sum((SELECT i FROM c))', 'sum(a) FILTER (WHERE (SELECT i FROM c) > 0)', 'json_group_array((SELECT i FROM c))']
    .map((call) => `WITH c(i) AS (SELECT x FROM u) SELECT a, ${call} OVER (ORDER BY a) FROM t`),
  ...['q', 'q + 1'].map((term) =>
    'WITH c(i) AS (SELECT x FROM u) SELECT a, sum(a) OVER (ORDER BY a) + (SELECT i FROM c) AS q FROM t ' +
      `ORDER BY ${term}`),
];

const withinQueries = [
  'SELECT a, (SELECT sum(x) OVER (ORDER BY x) FROM u WHERE x <= b ORDER BY 1 DESC LIMIT 1) FROM t',
  'SELECT a, (SELECT sum(x + t.a) OVER (ORDER BY x) FROM u) FROM t',
  'SELECT a FROM t WHERE a IN (SELECT sum(x) OVER (ORDER BY x) FROM u)',
  'SELECT a FROM t WHERE (a, b) IN (SELECT x, count(*) OVER () FROM u)',
  'SELECT a FROM t WHERE EXISTS (SELECT sum(x) OVER (ORDER BY x) FROM u WHERE x = b)',
  'SELECT EXISTS (SELECT DISTINCT sum(b) OVER () FROM t ORDER BY 1 LIMIT 1 OFFSET 1)',
  'SELECT * FROM sums WHERE s > 5 ORDER BY b',
  'SELECT sums.a, sum(sums.s) OVER (ORDER BY sums.a) FROM sums JOIN u ON sums.b = u.x',
  'SELECT * FROM u LEFT JOIN sums ON sums.a = u.x',
  'SELECT * FROM (SELECT a, sum(b) OVER (ORDER BY a) AS s FROM t) WHERE s > 4',
  'SELECT p.a, q.r FROM (SELECT a, rank() OVER (ORDER BY b) r FROM t) p ' +
    'JOIN (SELECT a, rank() OVER (ORDER BY c) r FROM t) q USING (a)',
  'WITH c AS (SELECT a, b, rank() OVER (ORDER BY b) r FROM t) SELECT * FROM c AS p, c AS q WHERE p.r = q.a',
  'WITH RECURSIVE r(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM r WHERE i < 6) ' +
    'SELECT i, sum(i) OVER (ORDER BY i ROWS 2 PRECEDING) FROM r',
  'WITH RECURSIVE r(i) AS (SELECT sum(x) OVER () FROM u UNION ALL SELECT i + 1 FROM r WHERE i < 10) SELECT * FROM r',
  'WITH RECURSIVE r(i) AS (SELECT 1 UNION ALL SELECT i + sum(i) OVER () FROM r WHERE i < 10) SELECT * FROM r',
  ...['UNION ALL', 'UNION', 'EXCEPT', 'INTERSECT'].flatMap((operator) => ['', ' ORDER BY 2, 1 LIMIT 4'].map((order) =>
    `SELECT a, sum(b) OVER (ORDER BY a) FROM t ${operator} SELECT x, count(*) OVER (ORDER BY x) FROM u${order}`)),
  'VALUES (1), (2), (sum(1) OVER ()), (row_number() OVER ()) ORDER BY 1',
  'VALUES (sum(1) OVER ()), (count(*))',
  'SELECT * FROM (VALUES (sum(1) OVER ()), (3)) LIMIT 1',
  'SELECT (VALUES (sum(1) OVER ()), (3)), 7 IN (VALUES (sum(1) OVER ()), (3))',
  'SELECT json_array((SELECT json_group_array(a) OVER (ORDER BY a) AS q FROM t ORDER BY q DESC))',
  // Functions over the rows of the query around.
  ...['ORDER BY max(t.a)', 'PARTITION BY max(t.a)', 'ORDER BY t.a'].map((window) =>
    `SELECT (SELECT max(1) OVER (${window}) AS r FROM u ORDER BY r) FROM t`),
  'SELECT (SELECT max(1) OVER w + max(2) OVER w FROM u WINDOW w AS (ORDER BY sum(t.a))) FROM t',
  'SELECT max(b) OVER (PARTITION BY (SELECT max(1) OVER w + max(2) OVER w WINDOW w AS (ORDER BY sum(t.b)))) FROM t',
  'SELECT (SELECT DISTINCT max(t.b) FROM u ORDER BY 1), 1 FROM t ORDER BY lead(t.a) OVER ()',
];

// An ORDER BY that names a result has a copy of it, and so have several places that SQLite writes a query for.
const copied = [
  'SELECT a IN (SELECT lag(a) OVER (ORDER BY d) FROM t ORDER BY 1 DESC) FROM t',
  'SELECT a IN (SELECT lag(a) OVER (ORDER BY d) AS r FROM t ORDER BY lag(a) OVER (ORDER BY d) DESC) FROM t',
  'SELECT (SELECT lag(a) OVER (ORDER BY d) AS r FROM t ORDER BY r DESC)',
  'SELECT (SELECT lag(a) OVER (ORDER BY d) FROM t ORDER BY 1 DESC) BETWEEN 1 AND 3 FROM t',
  'SELECT CASE (SELECT lag(a) OVER (ORDER BY d) FROM t ORDER BY 1 DESC) WHEN 1 THEN 2 ELSE 3 END FROM t',
  'SELECT sum(sum((SELECT lag(a) OVER (ORDER BY d) FROM t ORDER BY 1 DESC))) OVER () FROM t',
  'SELECT a FROM t WHERE a = 1 OR a = (SELECT lag(a) OVER (ORDER BY d) FROM t ORDER BY 1 DESC)',
  'SELECT string_agg(1, (SELECT r FROM (SELECT count(*) OVER () AS r, b FROM t ORDER BY r))) FROM u',
  'SELECT (1, 1) <> (SELECT 1 AS r, min(t.a) OVER () FROM t ORDER BY 2, +1) FROM u ORDER BY 1 LIMIT 3',
  'SELECT (SELECT max(1) OVER (ORDER BY t.a) + max(1) OVER () AS r FROM u) FROM t',
  'SELECT max((SELECT 1)) AS x, max(1) OVER () ORDER BY x + 1, 2, 1, 1',
  'SELECT 1, sum(1) OVER (), (SELECT max(t.b) FILTER (WHERE (SELECT 1))) FROM t EXCEPT SELECT 1, 1, 1',
  'SELECT sum(1) OVER (), (SELECT count((SELECT count(*) OVER () FROM u ORDER BY 1) AND t.b)) FROM t',
];

// An ORDER BY of a query that names a result, where the result has a function over the rows of a query with windows
// around it.
const copiedAcross = [
  ...['x', '1', 'x + 1', 'min(t.b IN (SELECT 1))'].map((term) =>
    `SELECT (SELECT min(t.b IN (SELECT 1)) AS x ORDER BY ${term}), avg(t.b) OVER () FROM t`),
  'SELECT max((SELECT count(t.b IN (SELECT 1)) ORDER BY 1)) OVER w AS r FROM t WINDOW w AS () ORDER BY r',
  ...[
    'sum(x) OVER (PARTITION BY max(t.a))', 'sum(x) OVER (PARTITION BY y) + max(t.a)', 'x + max(t.a)',
    'sum(x) OVER (ORDER BY max(t.a)) + (SELECT 1)', 'sum(x) OVER (ORDER BY max(t.a)) + (SELECT u.x)',
    'x + max(t.a) + (SELECT 1)', 'avg((SELECT 1)) OVER (PARTITION BY max(t.a))',
  ].flatMap((value) => ['', 'DISTINCT '].flatMap((distinct) => [
    `SELECT count(*) OVER (), (SELECT ${distinct}${value} AS s FROM u ORDER BY s DESC LIMIT 1 OFFSET 1) FROM t`,
    // The query around takes the rows for ordered.
    `SELECT count(*) OVER (), (SELECT s FROM (SELECT ${distinct}${value} AS s FROM u ORDER BY s) GROUP BY s) FROM t`,
  ])),
  // A function over the rows whose value is asked for a subtype in one place is another one than without.
  ...['json_group_object(1, json_group_array(c)) OVER ()', 'json(json_group_array(c))', 'json_group_array(c)']
    .map((value) => `(SELECT ${value}) OR json_group_array(c)`)
    .map((value) => `SELECT lag(1) OVER (), group_concat(${value}) OVER (PARTITION BY count(c)) FROM t`),
];

// The statistics have a filter over the rows of u, whatever stands around the query.
const sampledSetup = [
  ...setup,
  "WITH n(i) AS (VALUES (10) UNION ALL SELECT i + 1 FROM n WHERE i < 60) INSERT INTO t(a, b) SELECT i, i % 9 FROM n",
  'ANALYZE',
];
const overStatistics = [
  'SELECT ntile(7) OVER (ORDER BY u.z) FROM t LEFT JOIN u ON u.rowid = 1',
  'SELECT (SELECT ntile(7) OVER (ORDER BY u.z) FROM t LEFT JOIN u ON u.rowid = 1) FROM k',
  'SELECT (SELECT ntile(7) OVER (ORDER BY u.z, k.n) FROM t LEFT JOIN u ON u.rowid = 1) FROM k',
  ...['ntile(7) OVER (ORDER BY u.z)', 'u.z'].map((value) =>
    'UPDATE k SET n = 2 RETURNING ' +
      `(SELECT p FROM (SELECT p, n FROM k UNION SELECT 1, ${value} FROM t LEFT JOIN u ON u.rowid = 1))`),
];

const inserts = [
  'INSERT INTO u SELECT a, c, sum(b) OVER (ORDER BY a) FROM t',
  'SELECT * FROM u',
  'INSERT INTO t(b, c) SELECT b, row_number() OVER (ORDER BY a) FROM t',
  'SELECT * FROM t',
  'INSERT INTO u VALUES (4, 5, count(*) OVER ()), (1, 2, sum(4) OVER ())',
  'SELECT * FROM u',
  'INSERT INTO t SELECT x, row_number() OVER (ORDER BY z), y, z FROM u WHERE true ' +
    'ON CONFLICT DO UPDATE SET b = (SELECT max(m) FROM (SELECT sum(x) OVER (ORDER BY z) m FROM u))',
  'SELECT * FROM t',
  'CREATE TABLE made AS SELECT a, sum(b) OVER (ORDER BY a) AS s, rank() OVER (ORDER BY c) FROM t',
  'SELECT * FROM made',
];

const setsAndConditions = [
  'UPDATE t SET b = (SELECT sum(x) OVER (ORDER BY x) FROM u ORDER BY 1 DESC LIMIT 1) ' +
    'WHERE a IN (SELECT rank() OVER (ORDER BY x) FROM u)',
  'SELECT * FROM t',
  'UPDATE t SET (b, d) = (SELECT sum(x) OVER (ORDER BY z), count(*) OVER () FROM u WHERE x <= t.a ORDER BY z DESC)',
  'SELECT * FROM t',
  'UPDATE t SET b = (SELECT s FROM (SELECT x, sum(z) OVER (ORDER BY x) s FROM u) WHERE x = t.a)',
  'SELECT * FROM t',
  'DELETE FROM t WHERE a IN ' +
    '(SELECT a FROM (SELECT a, row_number() OVER (PARTITION BY c ORDER BY a) r FROM t) WHERE r > 1)',
  'SELECT * FROM t',
  'UPDATE t SET b = sum(b) OVER ()',
  'DELETE FROM t WHERE sum(b) OVER () > 1',
];

const returned = [
  "INSERT INTO u VALUES (7, 'q', 8), (8, 'r', 9) RETURNING x, (SELECT count(*) OVER () FROM t)",
  'INSERT INTO u VALUES (5, 6, 7), (7, 8, 9) RETURNING (SELECT count(*) OVER (ORDER BY u.x) FROM t ORDER BY 1)',
  'UPDATE t SET b = 1 WHERE a < 3 RETURNING a, (SELECT max(r) FROM (SELECT row_number() OVER (ORDER BY x) r FROM u))',
  'DELETE FROM t WHERE a > 4 RETURNING (SELECT count(*) OVER () FROM u ORDER BY 1)',
  'UPDATE t SET b = 1 RETURNING sum(b) OVER ()',
  'SELECT * FROM t',
];

const joinedChanges = [
  'UPDATE t SET b = q.s FROM (SELECT a, sum(b) OVER (ORDER BY a) AS s FROM t) AS q WHERE q.a = t.a',
  'SELECT * FROM t',
  'UPDATE t SET b = r FROM (SELECT x, row_number() OVER (ORDER BY z DESC) r FROM u) WHERE x = a RETURNING a, b',
  'SELECT * FROM t',
  'UPDATE t SET b = sum(b) OVER () FROM u',
];

const triggered = [
  'CREATE TRIGGER first AFTER INSERT ON u ' +
    'BEGIN INSERT INTO empty SELECT row_number() OVER (ORDER BY a DESC), new.x FROM t WHERE a < 4; END',
  'CREATE TRIGGER second AFTER DELETE ON t ' +
    'BEGIN UPDATE u SET z = (SELECT max(q) FROM (SELECT rank() OVER (ORDER BY b) + old.a AS q FROM t)); END',
  "INSERT INTO u VALUES (7, 'q', 8), (8, 'r', 9)",
  'SELECT * FROM empty',
  'DELETE FROM t WHERE a < 3',
  'SELECT * FROM u',
];

const faults = [
  'SELECT nosuch(a) OVER () FROM t',
  'SELECT abs(a) OVER () FROM t',
  'SELECT row_number() FROM t',
  'SELECT sum(a, b) OVER () FROM t',
  'SELECT sum(DISTINCT a) OVER () FROM t',
  'SELECT lag(a, 1) FILTER (WHERE a > 1) OVER (ORDER BY a) FROM t',
  'SELECT sum(a) OVER (PARTITION BY nosuch ORDER BY a) FROM t',
  'SELECT sum(a) OVER (ORDER BY c COLLATE nosuch) FROM t',
  'SELECT sum(sum(a) OVER ()) OVER () FROM t',
  'SELECT sum(a) OVER (ORDER BY sum(a) OVER ()) FROM t',
  'SELECT a FROM t WHERE sum(a) OVER () > 1',
  'SELECT 1 FROM t GROUP BY sum(a) OVER ()',
  'SELECT 1 FROM t LIMIT sum(1) OVER ()',
  'SELECT a, sum(a) OVER (ORDER BY a, b RANGE 1 PRECEDING) FROM t',
  'SELECT a, sum(a) OVER (GROUPS 1 PRECEDING) FROM t',
  'SELECT sum(a) OVER (ORDER BY a ROWS a PRECEDING) FROM t',
  'SELECT sum(a) OVER (ORDER BY a ROWS (SELECT 1) PRECEDING) FROM t',
  'SELECT sum(a) OVER (ORDER BY a ROWS BETWEEN UNBOUNDED FOLLOWING AND CURRENT ROW) FROM t',
  'SELECT sum(a) OVER (ORDER BY a ROWS BETWEEN CURRENT ROW AND 1 PRECEDING) FROM t',
  'CREATE INDEX bad ON t(sum(b) OVER ())',
];

const wideSetup = [
  'CREATE TABLE t(a TEXT, b INT, c INTEGER PRIMARY KEY)',
  'CREATE TABLE o(x INT, y INT)',
  'CREATE VIEW v AS SELECT x, (SELECT x) AS z FROM o',
  'INSERT INTO t VALUES (1, 2, 3), (2, 2, 4), (3, 1, 2)',
  'INSERT INTO o VALUES (1, 2), (2, 3), (2, 4)',
];

// From 31 columns on SQLite counts more for a sort (whereSortingCost in where.c), and reads t by its rowid. So the plan
// tells how many columns the rows have that go through a window.
const wideQueries = ({ results, order = '' }) =>
  Array.from({ length: 9 }, (_, step) =>
  {
    const others = Array.from({ length: 21 + step }, (_unused, place) => `sum(q.c + ${place})`);
    const columns = [...results, ...others];

    return {
      columnCount: columns.length,
      query: `SELECT ${columns.join(', ')} FROM t AS q WHERE (q.c BETWEEN 1 AND 4 OR q.c IS x'b4') ` +
        `AND q.c BETWEEN 2 AND q.c GROUP BY q.c ${order}`,
    };
  });

const runningCount = 'count(*) OVER (ORDER BY q.a)';

const wide = [
  { results: [runningCount] },
  { results: [runningCount, 'count(*)'], order: 'ORDER BY 2' },
  { results: [runningCount, 'count(*) + 1', 'q.b'], order: 'ORDER BY count(*) + 1, max(q.a)' },
  { results: ['count(*) OVER (ORDER BY count(*))', 'sum(1) OVER (ORDER BY count(*) + 1)'], order: 'ORDER BY count(*)' },
  { results: ['sum(1) OVER (PARTITION BY +count(*) ORDER BY count(*))', 'sum(1) OVER (ORDER BY sum(q.c), count(*))'] },
  { results: [runningCount, '(SELECT count(q.b) ORDER BY 1)'] },
  { results: [runningCount, '(SELECT count(*) FROM (SELECT count(q.b) AS z ORDER BY 1))'] },
  { results: [runningCount, '(SELECT q.b ORDER BY 1)'] },
].flatMap(wideQueries).map(({ query }) => query);

const wideWithin = [
  { results: [runningCount, 'o.x', 'o.y', 'o.x'], around: 'o WHERE o.rowid = 1' },
  { results: [runningCount, '(SELECT o.x + o.y)'], around: 'o WHERE o.rowid = 1' },
  { results: ['count(*) OVER (ORDER BY o.x)', 'sum(o.y) OVER (ORDER BY q.a)'], around: 'o WHERE o.rowid = 1' },
  { results: [runningCount, 'o.y', 'o.x'], around: 'o GROUP BY o.y' },
  { results: [runningCount, 'count(o.x)', 'o.y'], order: 'ORDER BY 2, 3', around: 'o GROUP BY o.y' },
  { results: [runningCount, '(SELECT count(o.x) ORDER BY 1)'], around: 'o GROUP BY o.y' },
  { results: ['count(*) OVER (ORDER BY count(o.x))', 'sum(o.y) OVER (ORDER BY q.a)'], around: 'o GROUP BY o.y' },
].flatMap(({ around, ...form }) =>
  wideQueries(form).map(({ columnCount, query }) =>
    `SELECT (${Array(columnCount).fill(1).join(', ')}) IN (${query}) FROM ${around}`));

// A value of an outer join that holds a query goes through the window as a whole.
const optional = ['LEFT', 'FULL'].flatMap((join) => [
  `SELECT count(*) FROM v ${join} JOIN t ON substr(1, (SELECT 1 FROM (SELECT v.z, cume_dist() OVER ())))`,
  `SELECT (SELECT count(*) OVER () + v.z) FROM o ${join} JOIN v ON v.x = o.y`,
  `SELECT (SELECT sum(v.z) OVER (ORDER BY v.z) + (SELECT v.z)) FROM o ${join} JOIN v ON v.x = o.y`,
]);

// abs fails for the second row of u, which only a common table that is computed as a whole comes to.
const commonTableSetup = [
  'CREATE TABLE t(a, b)',
  'CREATE TABLE u(x, y)',
  'INSERT INTO t VALUES (1, 2)',
  'INSERT INTO u VALUES (1, 2), (-9223372036854775808, 3)',
];

const overCommonTable = [
  'WITH c AS (SELECT abs(x) AS x FROM u) ' +
    'SELECT (SELECT sum(x) OVER w FROM u WINDOW w AS (ORDER BY sum((SELECT x FROM c) + o.a))) FROM t AS o',
];

export const plannerWindowCases = createPlannerCases([
  ...frameUnits.map((unit) => ({ name: `every frame of ${unit}`, statements: framed(unit), setup: frameSetup })),
  { name: 'the bounds of a frame', statements: frameForms, setup: frameSetup },
  { name: 'the functions over windows', statements: functions, setup: setup },
  { name: 'sums over windows that overflow', statements: sums, setup: setup },
  { name: 'windows with a name', statements: named, setup: setup },
  { name: 'several windows of a query', statements: several, setup: setup },
  { name: 'the order behind windows', statements: ordered, setup: setup },
  { name: 'windows over plain rows', statements: plain, setup: setup },
  { name: 'windows over groups', statements: grouped, setup: setup },
  { name: 'queries within windows', statements: aroundQueries, setup: setup },
  { name: 'windows within queries', statements: withinQueries, setup: setup },
  { name: 'windows in copies of queries', statements: copied, setup: setup },
  { name: 'windows in copies of what a query around gathers', statements: copiedAcross, setup: setup },
  { name: 'windows and what their values compare by', statements: compared, setup: setup },
  { name: 'windows and the types of a query below them', statements: typed, setup: setup },
  { name: 'windows over tables with statistics', statements: overStatistics, setup: sampledSetup },
  { name: 'windows in the query of an INSERT', statements: inserts, setup: setup },
  { name: 'windows in SET and in the WHERE of a change', statements: setsAndConditions, setup: setup },
  { name: 'windows in RETURNING', statements: returned, setup: setup },
  { name: 'windows in the FROM of an UPDATE', statements: joinedChanges, setup: setup },
  { name: 'windows in a trigger', statements: triggered, setup: setup },
  { name: 'faults of windows', statements: faults, setup: setup },
  { name: 'a common table within a window with a name', statements: overCommonTable, setup: commonTableSetup },
  { name: 'the number of columns that go through a window', statements: wide, setup: wideSetup },
  { name: 'the number of columns of the rows around windows', statements: wideWithin, setup: wideSetup },
  { name: 'windows over values of an outer join', statements: optional, setup: wideSetup },
]);

// What losesFilteredRows tells of.
const filteredFrames = [
  {
    name: 'a count of filtered rows',
    statements: [
      'SELECT count(*) FILTER (WHERE a > 2) OVER (ORDER BY a ROWS BETWEEN 1 FOLLOWING AND 2 FOLLOWING) FROM t',
    ],
    sqliteAnswer: ['i:0', 'i:1', 'i:2', 'i:2', 'i:2', 'i:1', 'i:0'],
    packageAnswer: ['i:1', 'i:2', 'i:2', 'i:2', 'i:2', 'i:1', 'i:0'],
  },
  {
    name: 'a sum of filtered rows up to the last one',
    statements: [
      'SELECT sum(a) FILTER (WHERE a % 2) OVER (ORDER BY a ROWS BETWEEN 2 FOLLOWING AND UNBOUNDED FOLLOWING) ' +
        'FROM t LIMIT 1',
    ],
    sqliteAnswer: ['i:12'],
    packageAnswer: ['i:15'],
  },
];

export const plannerFilteredFrameCases = createBothAnswersCases({
  subject: 'planner: FILTER over a frame behind its row',
  commandSet: 'planner',
  setup: setup,
  topics: filteredFrames,
});
