import { createPlannerCases } from '../../planner/sessions.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';

// The rows and the plans of queries that gather rows: by an aggregate, by GROUP BY, and by DISTINCT.

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT COLLATE NOCASE, d REAL)',
  `INSERT INTO t VALUES (-3, NULL, 'b', 1), (1, 2, 'B', 2.5), (2, 'x', 'a', NULL), (5, 2.0, NULL, 1),
    (6, x'00ff', 'A', -4), (7, NULL, 'ab', 1e300), (8, 'X', char(233), 0), (9, 2, 'b', 1)`,
  // Some of its rows are equal, and 1 and 1.0 are in one group.
  'CREATE TABLE i(k, x, y INT, z TEXT COLLATE NOCASE, n INT NOT NULL)',
  `WITH RECURSIVE s(r) AS (VALUES(0) UNION ALL SELECT r + 1 FROM s WHERE r < 59)
    INSERT INTO i
      SELECT r % 4 + iif(r % 3 = 0, 0.0, 0), iif(r % 7 = 0, NULL, r % 5), r % 6 / 2, char(97 + r % 3), r FROM s`,
  'CREATE INDEX i_k ON i(k, x)',
  'CREATE INDEX i_z ON i(z DESC, y)',
  'CREATE INDEX i_e ON i(x + 1, y)',
  'CREATE UNIQUE INDEX i_n ON i(n)',
  'CREATE TABLE keyed(x TEXT, y INT, z, PRIMARY KEY(y DESC, x COLLATE NOCASE)) WITHOUT ROWID',
  "INSERT INTO keyed VALUES ('a', 1, 'p'), ('B', 1, 'q'), ('c', 1, NULL), ('A', 2, 'r'), ('b', -1, 's')",
  'CREATE INDEX keyed_z ON keyed(z)',
  'CREATE TABLE j(k INT, v)',
  "INSERT INTO j VALUES (0, 'p'), (1, 'q'), (1, 'r'), (9, 's')",
  'CREATE TABLE generated(a INTEGER PRIMARY KEY, b AS (c + 1), c, d AS (c * 2) STORED, e)',
  'INSERT INTO generated(a, c, e) VALUES (1, 10, 1), (2, NULL, 2), (3, 7, 3)',
  'CREATE TABLE empty(a INTEGER PRIMARY KEY, b)',
  'CREATE INDEX empty_b ON empty(b)',
];

// The same with what ANALYZE counts, over a table in which few values stand in many rows.
const countedSetup = [
  'CREATE TABLE w(p INT, q INT, r TEXT)',
  `WITH RECURSIVE s(r) AS (VALUES(0) UNION ALL SELECT r + 1 FROM s WHERE r < 1999)
    INSERT INTO w SELECT nullif(r % 4, 2), r % 8, 'r' || r FROM s`,
  'CREATE INDEX w_pq ON w(p, q)',
  'CREATE INDEX w_qp ON w(q DESC, p DESC)',
  'CREATE TABLE v(m INT)',
  'INSERT INTO v VALUES (0), (1), (5)',
  'ANALYZE',
];

const functions = [
  'SELECT count(*), count(b), sum(b), total(b), avg(d), min(c), max(c) FROM t',
  'SELECT count(*) FROM t WHERE a > 100',
  'SELECT sum(a), max(b), count(*), group_concat(c) FROM t WHERE 0',
  'SELECT sum(a) + 1, abs(sum(-a)) || count(b) FROM t',
  "SELECT group_concat(b, '-'), string_agg(c, ';'), json_group_array(b) FROM t WHERE typeof(b) <> 'blob'",
  'SELECT sum(a) FILTER (WHERE b = 2), count(*) FILTER (WHERE c > \'a\'), sum(a) FROM t',
  'SELECT count(DISTINCT b), count(DISTINCT c), count(DISTINCT c COLLATE BINARY), sum(DISTINCT d) FROM t',
  'SELECT count(DISTINCT b) FROM t',
  'SELECT count(DISTINCT x) FROM i',
  'SELECT count(DISTINCT k) FROM i',
  'SELECT count(DISTINCT n) FROM i',
  'SELECT count(DISTINCT a) FILTER (WHERE a > 1) FROM t',
  'SELECT count(DISTINCT z) FROM i WHERE y = 1',
  'SELECT sum(1) FROM t WHERE a = 5',
  'SELECT count(*), 1',
  'SELECT count(DISTINCT 1)',
  'SELECT DISTINCT count(DISTINCT 1)',
  'SELECT max(1), min(2), sum(3)',
  'SELECT count(*) WHERE 0',
  'SELECT max(3) WHERE 0',
  'SELECT sum(b.v), count(*) FROM i JOIN j AS b ON b.k = i.y',
  'SELECT count(b.v), count(*) FROM i LEFT JOIN j AS b ON b.k = i.y AND b.v > \'p\'',
  "SELECT count(*) FROM i LEFT JOIN j ON j.k = i.n",
  // The same function twice is computed once.
  'SELECT sum(a), sum(a), sum(+a), sum(a) FILTER (WHERE 1) FROM t',
  `SELECT json_group_array(json(b)), json_array(json_group_array(b)), json_group_array(b) FROM t
    WHERE typeof(b) = 'integer'`,
  // A call is another one where its subtype is read, also through what hands it on.
  ...['%', 'iif(1, %, 0)', 'CAST(% AS TEXT)', '% COLLATE NOCASE', '+%', "coalesce(%, 'x')", "% || ''"].map((form) =>
    `SELECT max(json(k)), json_array(${form.replace('%', 'max(json(k))')}) FROM j`),
  "SELECT json_group_object(c, json('[1]')) FROM t WHERE c IS NOT NULL",
  'SELECT sum(b), sum(e), sum(d) FROM generated',
  'SELECT sum(x + 1), max(x + 1) FROM i',
  `SELECT count(*), sum(${FAILING}) FROM empty`,
  `SELECT sum(iif(a = 9, ${FAILING}, a)) FROM t`,
  'SELECT sum(9223372036854775807) FROM t',
  `SELECT count(*) FROM t ORDER BY ${FAILING}`,
  `SELECT count(*) FROM t ORDER BY sum(iif(a = 9, ${FAILING}, a))`,
];

const orderedFunctions = [
  'SELECT group_concat(a ORDER BY b), group_concat(a ORDER BY c DESC, a) FROM t',
  'SELECT group_concat(a ORDER BY b NULLS LAST), group_concat(a ORDER BY d DESC NULLS FIRST) FROM t',
  'SELECT group_concat(c ORDER BY c), group_concat(DISTINCT c ORDER BY c) FROM t',
  'SELECT group_concat(DISTINCT c ORDER BY c NULLS LAST), group_concat(DISTINCT c ORDER BY c DESC) FROM t',
  'SELECT group_concat(DISTINCT c ORDER BY a), group_concat(DISTINCT b ORDER BY a DESC) FROM t',
  'SELECT group_concat(DISTINCT c ORDER BY c COLLATE BINARY) FROM t',
  "SELECT group_concat(a, '/' ORDER BY b), group_concat(c, c ORDER BY c) FROM t",
  'SELECT group_concat(a ORDER BY a) FILTER (WHERE a > 1) FROM t',
  'SELECT min(b ORDER BY a), max(DISTINCT b ORDER BY b), count(b ORDER BY a), sum(a ORDER BY b) FROM t',
  // Nothing of the order that `min()` passes over is computed, so the index alone does.
  ...['', ' GROUP BY j.rowid'].flatMap((clause) => ['LEFT JOIN', 'JOIN'].map((join) =>
    `SELECT min(j.k ORDER BY i.x + 1 DESC) FROM j ${join} i INDEXED BY i_e ON i.x + 1 = j.k${clause}`)),
  "SELECT json_group_array(json('[' || k || ']') ORDER BY k DESC, v), count(DISTINCT k ORDER BY v) FROM j",
  "SELECT json_group_array(iif(k = 1, json('[1]'), '[1]') ORDER BY v DESC) FROM j",
  "SELECT json_group_array(DISTINCT iif(k = 1, json('[1]'), '[1]') ORDER BY iif(k = 1, json('[1]'), '[1]')) FROM j",
  'SELECT z, group_concat(n ORDER BY x, n DESC), group_concat(DISTINCT y ORDER BY y DESC) FROM i GROUP BY z',
  'SELECT z, group_concat(x + 1 ORDER BY x + 1) FROM i GROUP BY z',
  'SELECT group_concat(a ORDER BY b) FROM empty',
];

// In an order by the argument alone SQLite computes the term and not the argument, so it reads JSON from the entry of an
// index and loses its subtype. bOBPayload in sqliteInt.h. A row of q that an outer join has without an entry, such as one
// in the last pass of a RIGHT JOIN, keeps it.
const argumentOrderSetup = [
  'CREATE TABLE q(a INTEGER PRIMARY KEY, b, c)',
  'CREATE TABLE o(k)',
  "INSERT INTO q VALUES (1, 2, 3), (2, 1, 'x'), (3, 5, NULL), (4, 1, 3)",
  'INSERT INTO o VALUES (1), (1), (7)',
  'CREATE INDEX q_e ON q(json_quote(typeof(c)))',
  'CREATE INDEX q_be ON q(b, json_quote(typeof(c)))',
];

const argumentOrders = ['json_quote(typeof(c))', '+json_quote(typeof(c))', 'json_quote(json_quote(typeof(c)))'].flatMap(
  (value) => [
    ...[
      `json_group_array(${value} ORDER BY ${value})`,
      `json_group_array(${value} ORDER BY ${value} DESC)`,
      `json_group_array(DISTINCT ${value} ORDER BY ${value})`,
      `json_group_array(${value} ORDER BY ${value}) FILTER (WHERE a > 1)`,
      `json_group_array(${value} ORDER BY ${value}, a)`,
      `json_array(group_concat(${value} ORDER BY ${value}))`,
      `json_array(min(${value} ORDER BY ${value}))`,
    ].flatMap((call) => [
      `SELECT ${call} FROM q INDEXED BY q_e`,
      `SELECT ${call} FROM q INDEXED BY q_be GROUP BY b`,
      `SELECT ${call} FROM q INDEXED BY q_be GROUP BY b + 1`,
      ...['LEFT', 'RIGHT', 'FULL'].flatMap((join) => [
        `SELECT ${call} FROM o ${join} JOIN q INDEXED BY q_be ON b = k`,
        `SELECT ${call} FROM o ${join} JOIN q INDEXED BY q_be ON b = k GROUP BY b`,
        `SELECT ${call} FROM o ${join} JOIN q INDEXED BY q_be ON b = o.k ${join} JOIN o AS n ON n.k = b`,
      ]),
    ]),
    `SELECT json_group_array(${value} ORDER BY ${value}), json_group_array(${value}) FROM q INDEXED BY q_e`,
  ]);

const bareColumns = [
  'SELECT a, b, count(*) FROM t',
  'SELECT a, max(d) FROM t',
  'SELECT a, min(d) FROM t',
  'SELECT a, min(d), max(d) FROM t',
  'SELECT a, max(d) FILTER (WHERE a < 6) FROM t',
  'SELECT a, max(d) FILTER (WHERE a < 6), min(d) FROM t',
  'SELECT a, max(d) FILTER (WHERE 0) FROM t',
  'SELECT a, sum(d) FILTER (WHERE a > 6) FROM t',
  'SELECT a, max(DISTINCT d), count(*) FROM t',
  'SELECT a, count(DISTINCT d) FROM t',
  'SELECT a, max(b) FROM t WHERE 0',
  'SELECT n, max(x), min(k) FROM i',
  'SELECT n, max(x) FROM i',
  'SELECT n, y, min(x) FROM i WHERE k = 1',
  'SELECT b, sum(e) FROM generated',
  'SELECT a, count(*) FROM t ORDER BY b',
  'SELECT count(*) FROM t ORDER BY max(d), a',
  'SELECT k, max(n), x FROM i GROUP BY y',
  'SELECT k, max(n) FILTER (WHERE n < 9), x FROM i GROUP BY y',
  'SELECT k, max(DISTINCT x), n FROM i GROUP BY y',
];

const simpleCounts = [
  'SELECT count(*) FROM t',
  'SELECT count(*) AS n FROM t AS other',
  'SELECT count() FROM i',
  'SELECT count(*) FROM i NOT INDEXED',
  'SELECT count(*) FROM i INDEXED BY i_k',
  'SELECT count(*) FROM keyed',
  'SELECT count(*) FROM keyed NOT INDEXED',
  'SELECT count(*) FROM empty',
  'SELECT count(*) + 0 FROM t',
  'SELECT count(*), count(*) FROM t',
  'SELECT count(*) FROM t WHERE 1',
  'SELECT count(*) FROM t HAVING 1',
  'SELECT count(*) FROM t HAVING count(*) > 100',
  'SELECT count(*) FILTER (WHERE 1) FROM t',
  'SELECT count(*) FROM t ORDER BY count(*)',
  'SELECT count(*) FROM t ORDER BY a',
  'SELECT count(*) FROM t LIMIT 0',
  'SELECT count(*) FROM t LIMIT 1 OFFSET 1',
  'SELECT DISTINCT count(*) FROM t',
  'SELECT count(1) FROM t',
  'SELECT count(*) FROM t, keyed',
  'SELECT count(*) FROM main.i',
];

const extremes = [
  ...['min', 'max'].flatMap((name) => [
    `SELECT ${name}(a) FROM t`,
    `SELECT ${name}(b) FROM t`,
    `SELECT ${name}(k) FROM i`,
    `SELECT ${name}(x) FROM i WHERE k = 1`,
    `SELECT ${name}(x) FROM i WHERE k IN (3, 1, 2)`,
    `SELECT ${name}(n) FROM i`,
    `SELECT ${name}(z) FROM i`,
    `SELECT ${name}(z COLLATE BINARY) FROM i`,
    `SELECT ${name}(y) FROM i WHERE z = 'B'`,
    `SELECT ${name}(x + 1) FROM i`,
    `SELECT ${name}(+k) FROM i`,
    `SELECT ${name}(k), n FROM i`,
    `SELECT ${name}(DISTINCT k) FROM i`,
    `SELECT ${name}(k) FILTER (WHERE 1) FROM i`,
    `SELECT ${name}(k) FROM i HAVING 1`,
    `SELECT ${name}(k) + 1 FROM i ORDER BY 1`,
    `SELECT ${name}(k), count(*) FROM i`,
    `SELECT ${name}(b) FROM empty`,
    `SELECT ${name}(a) FROM empty`,
    `SELECT ${name}(y) FROM keyed`,
    `SELECT ${name}(rowid) FROM i`,
    `SELECT ${name}(i.k) FROM i JOIN j ON j.k = i.x`,
    `SELECT ${name}(i.k) FROM j LEFT JOIN i ON j.k = i.k`,
    `SELECT ${name}(i.n) FROM j LEFT JOIN i ON j.k = i.n`,
    `SELECT ${name}(k) FROM i WHERE k > 1`,
    `SELECT ${name}(k) FROM i WHERE k IS NOT NULL AND n > 50`,
  ]),
];

const groups = [
  'SELECT b, count(*) FROM t GROUP BY b',
  'SELECT c, count(*), sum(a) FROM t GROUP BY c',
  'SELECT c, a FROM t GROUP BY c COLLATE BINARY',
  'SELECT a, count(*) FROM t GROUP BY a',
  'SELECT k, count(*) FROM i GROUP BY k',
  'SELECT k, x, count(*) FROM i GROUP BY x, k',
  'SELECT k, y, count(*) FROM i GROUP BY k, y',
  'SELECT z, count(*) FROM i GROUP BY z',
  'SELECT typeof(k), k + 0, max(n) FROM i GROUP BY k + 0',
  'SELECT k + 0 AS e, max(n) FROM i GROUP BY e',
  'SELECT k + 0 AS e, typeof(k + 0), max(n) FROM i GROUP BY 1',
  'SELECT k || \'\', max(n) FROM i GROUP BY 1',
  'SELECT (x + 1), count(*), sum(x + 1) FROM i GROUP BY x + 1',
  'SELECT x + 1, sum(y) FROM i GROUP BY 1, y',
  'SELECT x, count(*) FROM i GROUP BY x + 1',
  'SELECT sum(x + 1) FROM i GROUP BY z',
  'SELECT max((x + 1) * 2), count((x + 1) IS NULL) FROM i GROUP BY z',
  'SELECT k, count(DISTINCT x) FROM i GROUP BY k',
  'SELECT k, count(DISTINCT x), sum(y) FROM i GROUP BY k',
  'SELECT y, count(DISTINCT x) FROM i GROUP BY y',
  'SELECT y, count(DISTINCT z) FROM i GROUP BY y',
  'SELECT j.v, count(DISTINCT i.k) FROM i JOIN j ON j.k = i.k GROUP BY j.v',
  'SELECT j.k, count(DISTINCT j.k), i.y FROM i JOIN j ON j.k = i.k GROUP BY i.y',
  'SELECT i.k, count(DISTINCT j.v) FROM i CROSS JOIN j ON j.k = i.k GROUP BY i.k',
  'SELECT count(*) FROM i GROUP BY 1 + 1',
  'SELECT count(*) FROM i GROUP BY NULL',
  'SELECT 5, count(*) FROM i GROUP BY 1',
  'SELECT count(*) FROM empty GROUP BY b',
  'SELECT count(*) FROM empty GROUP BY a',
  'SELECT 1 GROUP BY 1',
  'SELECT 1 WHERE 0 GROUP BY 1',
  'SELECT count(*) GROUP BY 1 + 2',
  'SELECT y, z, x FROM keyed GROUP BY y',
  'SELECT y, count(*) FROM keyed GROUP BY y, x',
  'SELECT j.v, count(*), sum(i.n) FROM i JOIN j ON j.k = i.k GROUP BY j.v',
  'SELECT j.v, i.k, count(i.n) FROM j LEFT JOIN i ON j.k = i.n GROUP BY j.v, i.k',
  'SELECT i.x + 1, count(*), sum(i.x + 1) FROM j LEFT JOIN i ON j.k = i.k AND i.y = 1 GROUP BY i.x + 1',
  'SELECT b, count(*) FROM generated GROUP BY b',
  'SELECT k, count(*) FROM i WHERE k IN (1, 3) GROUP BY k',
  'SELECT x, count(*) FROM i WHERE k = 1 GROUP BY x',
  'SELECT x, count(*) FROM i WHERE k IN (1, 2) GROUP BY x',
  'SELECT k, count(*) FROM i GROUP BY k LIMIT 2',
  'SELECT k, count(*) FROM i GROUP BY k LIMIT 2 OFFSET 1',
  'SELECT y, count(*) FROM i GROUP BY y LIMIT 1',
  'SELECT y, count(*) FROM i GROUP BY y LIMIT 0',
  `SELECT count(*) FROM i GROUP BY ${Array(64).fill('k').join(', ')}`,
  `SELECT y, abs(-9223372036854775806 - y) FROM i GROUP BY y`,
  `SELECT y, sum(iif(n = 3, ${FAILING}, n)) FROM i GROUP BY k`,
];

const orderedGroups = [
  ...['', ' DESC', ' ASC NULLS FIRST', ' NULLS LAST', ' DESC NULLS FIRST', ' COLLATE BINARY'].flatMap((order) => [
    `SELECT k, count(*) FROM i GROUP BY k ORDER BY k${order}`,
    `SELECT k AS e, count(*) FROM i GROUP BY k ORDER BY e${order}`,
    `SELECT z, count(*) FROM i GROUP BY z ORDER BY z${order}`,
    `SELECT x, count(*) FROM i GROUP BY x ORDER BY x${order} LIMIT 3`,
    `SELECT x + 1, count(*) FROM i GROUP BY 1 ORDER BY 1${order}`,
    `SELECT y + 1, max(n) FROM i GROUP BY 1 ORDER BY 1${order}`,
  ]),
  'SELECT k, count(*) FROM i GROUP BY k ORDER BY count(*), k DESC',
  'SELECT k, x, count(*) FROM i GROUP BY k, x ORDER BY k, x',
  'SELECT k, x, count(*) FROM i GROUP BY k, x ORDER BY k DESC, x DESC',
  'SELECT k, x, count(*) FROM i GROUP BY k, x ORDER BY k DESC, x',
  'SELECT k, x, count(*) FROM i GROUP BY k, x ORDER BY x, k',
  'SELECT k, x, count(*) FROM i GROUP BY k, x ORDER BY k',
  'SELECT k + 0 AS e, max(n) FROM i GROUP BY 1, y ORDER BY 1',
  'SELECT k + 0 AS e, max(n) FROM i GROUP BY 1, y ORDER BY e, y DESC LIMIT 4',
  'SELECT count(*) FROM i GROUP BY k ORDER BY max(n) DESC LIMIT 2 OFFSET 1',
  'SELECT y FROM i WHERE n = 5 GROUP BY y ORDER BY y',
  'SELECT 1 GROUP BY 1 ORDER BY 1',
  ...['x IS TRUE COLLATE nocase', 'x IS TRUE COLLATE NOCASE', 'x IS TRUE COLLATE rtrim', 'x IS true', 'x IS TRUE'].map(
    (term) => `SELECT count(*) FROM i GROUP BY x IS TRUE COLLATE nocase ORDER BY ${term}`),
  // The COLLATE of a result counts for the groups and for the order.
  ...['e', '1', 'z COLLATE BINARY', 'z'].flatMap((term) => [
    `SELECT z COLLATE BINARY AS e, count(*) FROM i GROUP BY ${term} ORDER BY ${term}`,
    `SELECT z COLLATE BINARY AS e, count(*) FROM i GROUP BY e ORDER BY ${term} DESC`,
    `SELECT x COLLATE NOCASE AS e, count(*) FROM keyed GROUP BY ${term.replace('z', 'x')} ORDER BY e`,
  ]),
];

const havings = [
  'SELECT k, count(*) FROM i GROUP BY k HAVING count(*) > 14',
  'SELECT k, count(*) FROM i GROUP BY k HAVING k = 1',
  'SELECT k, count(*) FROM i GROUP BY k HAVING k > 1 AND count(*) > 1 AND k < 3',
  'SELECT z, count(*) FROM i GROUP BY z HAVING z = \'A\'',
  'SELECT z, count(*) FROM i GROUP BY z COLLATE BINARY HAVING z = \'A\'',
  'SELECT k, count(*) FROM i GROUP BY k HAVING typeof(k) = \'real\'',
  'SELECT k, count(*) FROM i GROUP BY k HAVING k + 1 = 2',
  'SELECT k, count(*) FROM i GROUP BY k HAVING +k = 2',
  'SELECT k, count(*) FROM i GROUP BY k HAVING k IS NOT NULL',
  'SELECT k, count(*) FROM i GROUP BY k HAVING k IN (1, 2)',
  'SELECT k, count(*) FROM i GROUP BY k HAVING k BETWEEN 1 AND 2',
  'SELECT k, count(*) FROM i GROUP BY k HAVING 1 IN (k, 2)',
  "SELECT k, count(*) FROM i GROUP BY k HAVING k = CAST('1' AS TEXT)",
  "SELECT x + 1, count(*) FROM i GROUP BY x + 1 HAVING x + 1 = CAST('2' AS TEXT)",
  'SELECT x + 1, count(*) FROM i GROUP BY x + 1 HAVING x + 1 = 2',
  'SELECT x + 1 AS e, count(*) FROM i GROUP BY e HAVING e > 2',
  "SELECT y || 'q', count(*) FROM i GROUP BY 1 HAVING length(y || 'q') = 2",
  'SELECT k, count(*) FROM i GROUP BY k HAVING k OR 0',
  'SELECT k, count(*) FROM i GROUP BY k HAVING k IS TRUE',
  'SELECT k, count(*) FROM i GROUP BY k HAVING 0',
  'SELECT k, count(*) FROM i GROUP BY k HAVING 1',
  'SELECT k, count(*) FROM i GROUP BY k HAVING false AND k = 1',
  'SELECT k, count(*) FROM i WHERE 0 GROUP BY k HAVING k = 1',
  'SELECT k, count(*) FROM i WHERE 0 GROUP BY k HAVING k = abs(1)',
  // An ON that never holds takes the conditions behind it, where a WHERE does not.
  'SELECT r.v, count(*) FROM j JOIN j AS r ON 0 GROUP BY r.v HAVING r.v',
  'SELECT r.v, count(*) FROM j JOIN j AS r WHERE 0 GROUP BY r.v HAVING r.v',
  'SELECT k, count(*) FROM i WHERE n > 7 GROUP BY k HAVING k = 1 AND x = 2',
  'SELECT k, count(*) FROM i GROUP BY k HAVING k = 1 OR count(*) > 14',
  'SELECT k, count(*) FROM i GROUP BY k HAVING random() IS NOT NULL AND k = 1',
  `SELECT k FROM i GROUP BY k HAVING k = 7 AND ${FAILING}`,
  `SELECT k FROM i GROUP BY k HAVING ${FAILING} AND k = 7`,
  'SELECT j.v, count(*) FROM j LEFT JOIN i ON j.k = i.k GROUP BY j.v, i.k HAVING i.k = 1',
  'SELECT j.k, count(*) FROM i JOIN j ON j.k = i.k GROUP BY j.k, i.y HAVING i.y = 1 AND j.k = 1',
  // WHERE makes the LEFT JOIN an inner one, yet HAVING still takes its columns for some that can be NULL.
  'SELECT i.n, count(*) FROM j LEFT JOIN i ON j.k = i.k WHERE i.y = 1 GROUP BY i.n HAVING i.n IS NULL',
  'SELECT t.a, count(*) FROM j LEFT JOIN t ON j.k = t.a WHERE t.d > 0 GROUP BY t.a HAVING t.a IS NULL',
  'SELECT i.n, count(*) FROM j JOIN i ON j.k = i.k WHERE i.y = 1 GROUP BY i.n HAVING i.n IS NULL',
  // The word behind IS is an operand, so a term of GROUP BY that is the same word keeps the condition with the groups.
  ...['TRUE', 'FALSE', 'false', '0', '1', 'FALSE COLLATE nocase', 'FALSE COLLATE binary', '+FALSE'].flatMap((term) =>
    ['IS FALSE', 'IS NOT FALSE', 'IS TRUE', 'IS NOT TRUE', 'IS FALSE COLLATE nocase', 'IS 0', '= FALSE'].map((test) =>
      `SELECT k, count(*) FROM i WHERE n > 1000 GROUP BY k, ${term} HAVING abs(-9223372036854775807 - 1) ${test}`)),
  // A column of a query around that gathers rows stays with the groups, so that WHERE is computed and fails.
  ...['i.k', 'i.k AND count(*) > 0', '+i.k', 'i.k + 0', 'i.k COLLATE nocase', 'i.k = 7'].flatMap((condition) => {
    const count =
      `(SELECT count(*) FROM j WHERE abs(-9223372036854775807 - j.k) GROUP BY i.k HAVING ${condition})`;
    return [
      `SELECT k, ${count} FROM i WHERE k = 0 GROUP BY k`,
      `SELECT max(n), ${count} FROM i WHERE k = 0`,
      `SELECT max(${count}) FROM i WHERE k = 0`,
      `SELECT k, (SELECT ${count} FROM t LIMIT 1) FROM i WHERE k = 0 GROUP BY k`,
      `SELECT k, ${count} FROM i WHERE k = 0`,
      `SELECT k FROM i WHERE k = 0 AND ${count} IS NULL GROUP BY k`,
    ];
  }),
  'SELECT max(a) FROM t HAVING max(a) > 100',
  'SELECT max(a), b FROM t HAVING b = 2',
  'SELECT sum(a) FROM t HAVING 0',
];

const distinctRows = [
  'SELECT DISTINCT b FROM t',
  'SELECT DISTINCT c FROM t',
  'SELECT DISTINCT c, d FROM t',
  'SELECT DISTINCT a FROM t',
  'SELECT DISTINCT a, b FROM t',
  'SELECT DISTINCT k FROM i',
  'SELECT DISTINCT x, k FROM i',
  'SELECT DISTINCT k, y FROM i',
  'SELECT DISTINCT n, y FROM i',
  'SELECT DISTINCT rowid FROM i',
  'SELECT DISTINCT y, x COLLATE NOCASE FROM keyed',
  'SELECT DISTINCT z FROM keyed',
  'SELECT DISTINCT x + 1 FROM i',
  'SELECT DISTINCT 1 FROM i',
  'SELECT DISTINCT 1',
  'SELECT DISTINCT 1 WHERE 0',
  'SELECT DISTINCT 1 GROUP BY 1',
  'SELECT DISTINCT 1 ORDER BY abs(2)',
  'SELECT DISTINCT b FROM t LIMIT 2',
  'SELECT DISTINCT b FROM t LIMIT 2 OFFSET 2',
  'SELECT DISTINCT k FROM i LIMIT 2 OFFSET 1',
  'SELECT DISTINCT a FROM t LIMIT 2 OFFSET 2',
  `SELECT DISTINCT iif(a = 9, ${FAILING}, 1) FROM t`,
  'SELECT DISTINCT j.k FROM i JOIN j ON j.k = i.k',
  'SELECT DISTINCT i.k FROM i JOIN j ON j.k = i.k',
  'SELECT DISTINCT j.v FROM j LEFT JOIN i ON i.k = j.k',
  'SELECT DISTINCT i.k FROM j LEFT JOIN i ON i.k = j.k',
  'SELECT DISTINCT j.k FROM j LEFT JOIN i ON i.k = j.k WHERE i.n IS NOT 3',
  'SELECT DISTINCT k FROM i WHERE k IN (3, 1)',
  'SELECT DISTINCT x FROM i WHERE k = 1',
  'SELECT DISTINCT x FROM i WHERE k IN (1, 2)',
  `SELECT DISTINCT ${Array(64).fill('k').join(', ')} FROM i`,
  // There is one row at most, which OFFSET passes over before anything of it is computed.
  `SELECT DISTINCT iif(count(*) > 0, ${FAILING}, 0) FROM i LIMIT 1 OFFSET 1`,
  `SELECT DISTINCT iif(count(*) > 0, ${FAILING}, 0) FROM i`,
  `SELECT DISTINCT iif(b = 2, ${FAILING}, 0) FROM t WHERE a = 1 LIMIT 1 OFFSET 1`,
  `SELECT DISTINCT iif(n >= 0, ${FAILING}, 0) FROM i GROUP BY k LIMIT 1 OFFSET 9`,
  'SELECT DISTINCT count(*) FROM i GROUP BY k',
  'SELECT DISTINCT count(*), k > 1 FROM i GROUP BY k ORDER BY 1',
  'SELECT DISTINCT max(n) % 2 AS e FROM i GROUP BY k + 0 ORDER BY e DESC LIMIT 1',
  'SELECT DISTINCT k + 0, max(n) FROM i GROUP BY 1 ORDER BY 1 DESC',
];

const orderedDistinctRows = [
  ...['', ' DESC', ' NULLS LAST', ' COLLATE BINARY'].flatMap((order) => [
    `SELECT DISTINCT b FROM t ORDER BY b${order}`,
    `SELECT DISTINCT c AS e FROM t ORDER BY e${order}`,
    `SELECT DISTINCT k FROM i ORDER BY k${order}`,
    `SELECT DISTINCT z FROM i ORDER BY 1${order}`,
    `SELECT DISTINCT k, x FROM i ORDER BY k${order}, x${order}`,
    `SELECT DISTINCT k, y FROM i ORDER BY k${order}`,
    `SELECT DISTINCT x + 1 FROM i ORDER BY x + 1${order} LIMIT 3`,
    `SELECT DISTINCT a FROM t ORDER BY a${order}`,
  ]),
  'SELECT DISTINCT k, x FROM i ORDER BY x, k',
  'SELECT DISTINCT k, x FROM i ORDER BY k, x DESC',
  'SELECT DISTINCT b FROM t ORDER BY a',
  'SELECT DISTINCT b FROM t ORDER BY a DESC LIMIT 2 OFFSET 1',
  'SELECT DISTINCT b, a > 5 AS e FROM t ORDER BY e, b DESC LIMIT 3',
  'SELECT DISTINCT 1 ORDER BY 1',
  'SELECT DISTINCT a FROM t WHERE a = 5 ORDER BY a',
  'SELECT DISTINCT i.k, j.v FROM i JOIN j ON j.k = i.k ORDER BY i.k, j.v',
];

// Most of them skip the entries that are equal to the one before.
const countedRows = [
  'SELECT DISTINCT p FROM w',
  'SELECT DISTINCT p FROM w ORDER BY p',
  'SELECT DISTINCT p FROM w ORDER BY p DESC',
  'SELECT DISTINCT q FROM w',
  'SELECT DISTINCT q FROM w ORDER BY q DESC LIMIT 3',
  'SELECT DISTINCT p, q FROM w',
  'SELECT DISTINCT p FROM w WHERE q = 1',
  'SELECT DISTINCT p FROM w WHERE p > 0',
  'SELECT DISTINCT p FROM w WHERE p IN (3, 0, 7)',
  'SELECT DISTINCT q FROM w WHERE p = 1',
  'SELECT DISTINCT q FROM w WHERE p IN (1, 3)',
  'SELECT DISTINCT p FROM w WHERE r > \'r5\'',
  'SELECT DISTINCT w.p FROM v JOIN w ON w.p = v.m',
  'SELECT DISTINCT v.m, w.p FROM v LEFT JOIN w ON w.p = v.m',
  'SELECT DISTINCT v.m, w.p FROM v LEFT JOIN w ON w.p = v.m ORDER BY 1, 2',
  'SELECT DISTINCT p FROM w ORDER BY p NULLS LAST',
  'SELECT count(DISTINCT p) FROM w',
  'SELECT count(DISTINCT p) FROM w WHERE q > 2',
  'SELECT p, count(DISTINCT q) FROM w GROUP BY p',
  'SELECT q, count(DISTINCT p) FROM w GROUP BY q',
  'SELECT p, count(*) FROM w GROUP BY p',
  'SELECT min(p) FROM w',
  'SELECT max(p), r FROM w',
  'SELECT count(*) FROM w',
];

const WIDTH = 1500;

const writeNames = (count, write) => Array.from({ length: count }, (_, i) => write(i));

// Two tables with more columns than a query may gather.
const wideSetup = ['wide', 'other'].flatMap((table) => [
  `CREATE TABLE ${table}(${writeNames(WIDTH, (i) => `${table[0]}${i} DEFAULT ${i % 7}`).join(', ')})`,
  `INSERT INTO ${table} DEFAULT VALUES`,
]);

const HALF = 500;

const writeSum = (terms) =>
{
  const halves = Array.from({ length: Math.ceil(terms.length / HALF) }, (_, i) =>
    terms.slice(HALF * i, HALF * (i + 1)).join(' + '));

  return halves.map((half) => `(${half})`).join(' + ');
};

const writeWideColumns = (count) =>
  writeNames(count, (i) => (i < WIDTH ? `w${i}` : `o${i - WIDTH}`));

const wideQueries = [2001, 2002].flatMap((count) => [
  `SELECT ${writeSum(writeNames(count, (i) => `sum(w0 + ${i})`))} FROM wide`,
  `SELECT count(*), ${writeSum(writeWideColumns(count))} FROM wide, other`,
  `SELECT sum(${writeSum(writeWideColumns(count))}) FROM wide, other`,
  `SELECT sum(${writeSum(writeWideColumns(1200))}), ${writeSum(writeWideColumns(count).slice(1100))} FROM wide, other`,
  `SELECT count(*) FROM wide, other GROUP BY ${writeSum(writeWideColumns(count))}`,
  `SELECT count(*) FROM wide, other ORDER BY ${writeSum(writeWideColumns(count))}`,
  `SELECT count(*) FROM wide, other GROUP BY w0 HAVING ${writeSum(writeWideColumns(count))}`,
]);

// SQLite exchanges the sides of a comparison in the tree of the statement also where that came from HAVING, and finds
// it there as an expression of an index. Of a test for NULL that no row passes it reads what that asks for.
const treeSetup = [
  'CREATE TABLE e(a, b, c NOT NULL, d TEXT)',
  `INSERT INTO e VALUES (5, 0, 9, 'xa'), (0, 1, 3, 'xb'), (5, 1, 4, 'yx'), (5, 1, 2, 'x'), (2, 2, 2, NULL),
    (1, 5, 7, 'X')`,
  'CREATE INDEX e_right ON e(b, (a = 5))',
  'CREATE INDEX e_left ON e(c, (5 = a), a)',
  'CREATE INDEX e_filtered ON e(d) WHERE a = 5',
  'CREATE TABLE u(x, y)',
  'INSERT INTO u VALUES (1, 5), (0, 5), (3, 1)',
];

const treeHavings = [
  ...['5 = a', 'a = 5', '5 = a AND 1 = b', '(5 = a OR 0)', '5 = a OR b = 1', '(1 = b OR 5 = a) AND b > 0'].flatMap(
    (condition) => [
      `SELECT b, count(*) FROM e GROUP BY b, a HAVING ${condition}`,
      `SELECT count(*) FROM e INDEXED BY e_right GROUP BY b, a HAVING ${condition}`,
      `SELECT count(*) FROM e INDEXED BY e_left GROUP BY b, a HAVING ${condition}`,
      `SELECT count(b) FROM e GROUP BY b, a HAVING ${condition} AND count(*) > 0`,
    ]),
  'SELECT b, count(*) FROM e GROUP BY b, a = 5 HAVING 5 = a',
  'SELECT b, count(*) FROM e GROUP BY b, a = 5 HAVING a = 5',
  'SELECT b, count(*) FROM e GROUP BY b, 5 = a HAVING a = 5',
  'SELECT b, 5 = a, count(*) FROM e GROUP BY b, a HAVING 5 = a',
  'SELECT b, count(*) FROM e WHERE b > 0 GROUP BY b, a HAVING 5 = a',
  'SELECT d, count(*) FROM e GROUP BY d, a HAVING 5 = a',
  'SELECT count(*) FROM e INDEXED BY e_filtered GROUP BY d, a HAVING 5 = a',
  'SELECT c, count(*) FROM e GROUP BY c HAVING c IS NULL',
  'SELECT c, count(*) FROM e GROUP BY c, b HAVING b = 1 OR c IS NULL',
  // WHERE makes the LEFT JOIN an inner one, and below an OR of HAVING its columns can still be NULL.
  ...['c IS NULL', 'c IS NULL OR b = 1', 'b = 1 OR (c IS NULL AND b = 2)'].flatMap((condition) => [
    `SELECT e.c, count(*) FROM u LEFT JOIN e ON e.b = u.x WHERE e.b > 0 GROUP BY e.c, e.b HAVING ${condition}`,
    `SELECT e.c, count(*) FROM u LEFT JOIN e ON e.b = u.x GROUP BY e.c, e.b HAVING ${condition}`,
  ]),
];

// The ways to the rows by an OR, by a pattern, and past the first column of an index.
const waySetup = [
  'CREATE TABLE s(p INT, q INT, r TEXT COLLATE NOCASE, v)',
  `WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i + 1 FROM n WHERE i < 1999)
    INSERT INTO s SELECT i % 3, i % 200, char(97 + i % 7) || i % 11, nullif(i % 13, 5) FROM n`,
  'CREATE INDEX s_pq ON s(p, q)',
  'CREATE INDEX s_r ON s(r)',
  'CREATE INDEX s_v ON s(v)',
  'ANALYZE',
];

const wayConditions = [
  'q = 7', 'q IN (7, 9)', 'q BETWEEN 7 AND 9', "r LIKE 'b1%'", "r LIKE 'b1%' AND q = 7", 'v = 3 OR r = \'c2\'',
  "(v = 3 AND q < 9) OR r LIKE 'c1%'", 'v = 3 OR v = 4', 'v IS NULL OR q = 7',
];

const waysToGroups = wayConditions.flatMap((condition) => [
  `SELECT p, count(*) FROM s WHERE ${condition} GROUP BY p`,
  `SELECT q, count(*), min(v) FROM s WHERE ${condition} GROUP BY q ORDER BY q DESC LIMIT 5`,
  `SELECT DISTINCT p FROM s WHERE ${condition}`,
  `SELECT DISTINCT r FROM s WHERE ${condition}`,
  `SELECT DISTINCT p, q FROM s WHERE ${condition} ORDER BY p DESC, q DESC`,
  `SELECT min(p) FROM s WHERE ${condition}`,
  `SELECT max(r), q FROM s WHERE ${condition}`,
  `SELECT count(*), sum(q) FROM s WHERE ${condition}`,
  `SELECT count(DISTINCT p) FROM s WHERE ${condition}`,
  `SELECT q, r, v, count(*) FROM s GROUP BY q, r, v HAVING ${condition}`,
]);

export const plannerAggregateCases = createPlannerCases([
  { name: 'functions over all rows', statements: functions, setup: setup },
  { name: 'functions that take the rows in an order', statements: orderedFunctions, setup: setup },
  { name: 'functions in an order by their argument', statements: argumentOrders, setup: argumentOrderSetup },
  { name: 'columns beside functions', statements: bareColumns, setup: setup },
  { name: 'counts of a table', statements: simpleCounts, setup: setup },
  { name: 'the least and the greatest value', statements: extremes, setup: setup },
  { name: 'groups', statements: groups, setup: setup },
  { name: 'groups in an order', statements: orderedGroups, setup: setup },
  { name: 'conditions on groups', statements: havings, setup: setup },
  { name: 'conditions on groups in the tree of the statement', statements: treeHavings, setup: treeSetup },
  { name: 'gathered rows by an OR, a pattern, and a skipped column', statements: waysToGroups, setup: waySetup },
  { name: 'distinct rows', statements: distinctRows, setup: setup },
  { name: 'distinct rows in an order', statements: orderedDistinctRows, setup: setup },
  { name: 'gathered rows with statistics', statements: countedRows, setup: countedSetup },
  { name: 'more than a query gathers', statements: wideQueries, setup: wideSetup },
]);
