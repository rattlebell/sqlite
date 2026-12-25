import { createPlannerCases } from '../../planner/sessions.mjs';

// The rows and the plans of queries over one table, on both sides. No table has a further index, since the choice of an
// index is not planned yet.

const setup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT COLLATE NOCASE, d REAL)',
  `INSERT INTO t VALUES (-3, NULL, 'b', 1), (1, 2, 'B', 2.5), (2, 'x', 'a', NULL), (5, 2.0, NULL, 1),
    (6, x'00ff', 'A', -4), (7, NULL, 'ab', 1e300), (9223372036854775807, 'X', char(233), 0)`,
  'CREATE TABLE plain(b, c)',
  'INSERT INTO plain SELECT b, c FROM t',
  'CREATE TABLE keyed(x TEXT, y INT, z, PRIMARY KEY(y DESC, x COLLATE NOCASE)) WITHOUT ROWID',
  "INSERT INTO keyed VALUES ('a', 1, 'p'), ('B', 1, 'q'), ('c', 1, NULL), ('A', 2, 'r'), ('b', -1, 's')",
  'CREATE TABLE generated(a INTEGER PRIMARY KEY, b AS (c + 1), c, d AS (c * 2) STORED, e)',
  'INSERT INTO generated(a, c, e) VALUES (1, 10, 1), (2, NULL, 2), (3, 7, 3)',
  'CREATE TABLE empty(a INTEGER PRIMARY KEY, b)',
];

const withOtherPlan = (reason, statements) => statements.map((sql) => ({ sql: sql, otherPlan: reason }));

const scans = [
  'SELECT * FROM t',
  'SELECT * FROM t AS "q r"',
  'SELECT main.t.a FROM main.t',
  'SELECT rowid, * FROM plain',
  'SELECT * FROM keyed',
  'SELECT z, x FROM keyed NOT INDEXED WHERE z IS NOT NULL',
  'SELECT * FROM generated',
  'SELECT e, d, b FROM generated WHERE d > 10',
  'SELECT * FROM empty',
  'SELECT 1',
  "SELECT 1, 'a', NULL, x'00', 2.5",
  'SELECT 1 WHERE 0',
  'SELECT 1 WHERE NULL',
  "SELECT 1 WHERE 1 AND 'a'",
  'SELECT 1 WHERE random() IS NOT NULL AND 2',
  'SELECT b FROM t WHERE 0',
  'SELECT b FROM t WHERE b = 2 AND 1',
  'SELECT b FROM t WHERE random() IS NOT NULL AND 1',
  'SELECT b FROM t WHERE (b OR c) AND NOT d',
  'SELECT a, abs(b) FROM t WHERE 0 AND abs(-9223372036854775808)',
  'SELECT a FROM t WHERE abs(-9223372036854775808) AND 0',
  'SELECT a FROM empty WHERE abs(-9223372036854775808)',
  // What fails for a row does so once the rows before it went out.
  'SELECT a, abs(-9223372036854775806 - a) FROM t',
];

const lookups = [
  ...['5', '5.0', "'5'", "' 5 '", "'5x'", '5.5', 'NULL', "x'35'", '1e100', '-3', '9223372036854775807', '4 + 1', '?']
    .flatMap((value) => [`SELECT a, b FROM t WHERE a = ${value}`, `SELECT a, b FROM t WHERE ${value} IS rowid`]),
  'SELECT a FROM t WHERE a = CAST(5 AS TEXT)',
  'SELECT a FROM t WHERE a COLLATE NOCASE = 5',
  'SELECT a FROM t WHERE a = 5 COLLATE NOCASE',
  'SELECT a FROM t WHERE likely(a = 5)',
  'SELECT a FROM t WHERE unlikely(b = 2 AND a = 5)',
  'SELECT a FROM t WHERE likely(a) = 5',
  'SELECT a FROM t WHERE +a = 5',
  'SELECT a FROM t WHERE a = b',
  'SELECT a FROM t WHERE a IS NOT DISTINCT FROM 5',
  'SELECT a FROM t WHERE a IN (5)',
  'SELECT a FROM t WHERE a = abs(random() % 1)',
  'SELECT a FROM t WHERE b = 2 AND a = 5 AND d = 1',
  'SELECT a FROM t WHERE a = 5 AND b = 3',
  'SELECT a FROM t WHERE a = 5 AND a = 6',
  'SELECT a FROM t NOT INDEXED WHERE a = 5',
  'SELECT a FROM t WHERE a = 5 OR 0',
  'SELECT a FROM t WHERE 0 OR (a = 5 AND b = 2)',
  'SELECT a FROM t WHERE likely(a = 5 OR 0) OR 0',
  'SELECT a FROM t WHERE (a = 5 COLLATE nocase) OR 0',
  'SELECT rowid, b FROM plain WHERE rowid = 2',
  'SELECT * FROM generated WHERE a = 3',
  'SELECT * FROM empty WHERE a = 1',
  'SELECT b FROM t WHERE a = 5 ORDER BY c, b',
  'SELECT b FROM t WHERE a = abs(-9223372036854775808)',
  `SELECT b FROM t WHERE a = 5 ORDER BY ${Array(63).fill('c').join(', ')}`,
  `SELECT b FROM t WHERE a = 5 ORDER BY ${Array(64).fill('c').join(', ')}`,
  ...withOtherPlan('no search of a range of rowids', ['SELECT a FROM t WHERE a > 5', 'SELECT a FROM t WHERE a < 2.5']),
  ...withOtherPlan('no search by the terms of a row value', ["SELECT a FROM t WHERE (a, b) = (2, 'x')"]),
];

const orders = [
  ...['b', 'c', 'd', 'c COLLATE BINARY', '+a', 'b, c', "'k'", '?', "b, 'k', b, c", '-a', 'c || b'].flatMap((term) => [
    `SELECT a FROM t ORDER BY ${term}`,
    `SELECT a, b FROM t ORDER BY ${term} DESC`,
    `SELECT b, a FROM t ORDER BY ${term} NULLS LAST`,
    `SELECT c, a FROM t ORDER BY ${term} DESC NULLS FIRST LIMIT 4`,
    `SELECT c, a FROM t ORDER BY ${term} NULLS FIRST LIMIT 2 OFFSET 3`,
  ]),
  'SELECT b, c, a FROM t ORDER BY 2, 1 DESC',
  'SELECT b AS k, c FROM t ORDER BY k, 2 DESC NULLS FIRST',
  'SELECT c AS k FROM t ORDER BY k COLLATE BINARY LIMIT 3',
  'SELECT c, c FROM t ORDER BY 2, 1 DESC, 2',
  'SELECT a + 1, typeof(d), d FROM t WHERE b IS NOT NULL ORDER BY 3, 1',
  'SELECT z, y FROM keyed ORDER BY z DESC',
  'SELECT * FROM generated ORDER BY b DESC',
  'SELECT 1 ORDER BY 1',
  'SELECT 1 AS a WHERE 0 ORDER BY a DESC LIMIT 3',
  'SELECT * FROM empty ORDER BY b',
  'SELECT * FROM empty ORDER BY b LIMIT 1',
  // A result behind the sorter is computed only for a row that stays.
  'SELECT abs(-9223372036854775807 - (a = 7)) FROM t ORDER BY b IS NULL LIMIT 2',
  'SELECT abs(-9223372036854775807 - (a = 7)) FROM t ORDER BY b IS NULL',
  // A sorter keeps no subtype.
  "SELECT json_array(json('[1]')), json('[1]') FROM t ORDER BY b, 2 LIMIT 1",
  ...withOtherPlan('a sorter also where the rows come in the order', [
    'SELECT a, b FROM t ORDER BY a',
    'SELECT a, b FROM t ORDER BY a DESC LIMIT 2',
    'SELECT b FROM t WHERE b = 2 ORDER BY b, c',
  ]),
];

const limits = [
  ...['0', '1', '3', '100', '-1', "'2'", '2.0', '1 + 1', 'NULL', "'x'", '1.5', '?', "x'31'", '9223372036854775807']
    .flatMap((count) => [
      `SELECT a FROM t LIMIT ${count}`,
      `SELECT a FROM t LIMIT 2 OFFSET ${count}`,
      `SELECT a FROM t LIMIT ${count} OFFSET 1`,
      `SELECT a FROM t ORDER BY b LIMIT ${count}`,
      `SELECT a FROM t ORDER BY b LIMIT 2 OFFSET ${count}`,
      `SELECT a FROM t ORDER BY b LIMIT ${count} OFFSET 1`,
      `SELECT 1 LIMIT ${count}`,
    ]),
  "SELECT a FROM t LIMIT 0 OFFSET 'x'",
  "SELECT a FROM t LIMIT 1 - 1 OFFSET 'x'",
  'SELECT abs(-9223372036854775808) FROM t LIMIT 0',
  'SELECT 1 LIMIT 5 OFFSET 1',
  'SELECT a, abs(-9223372036854775804 - a) FROM t LIMIT 4',
  'SELECT a FROM t WHERE b IS NULL LIMIT 1 OFFSET 1',
  "SELECT a FROM t WHERE abs(-9223372036854775808) LIMIT 'x'",
];

const values = [
  'VALUES (1)',
  'VALUES (1), (2)',
  "VALUES (1, 'a'), (2.5, NULL), (x'00', 'z')",
  'VALUES (1), (random() * 0), (3)',
  'VALUES (1), (abs(-9223372036854775808)), (3)',
  'VALUES (1), (?)',
];

const buildSetup = () => setup;

export const plannerQueryCases = createPlannerCases(83100, [
  { name: 'scans over one table', statements: scans, buildSetup: buildSetup },
  { name: 'lookups over one table', statements: lookups, buildSetup: buildSetup },
  { name: 'orders over one table', statements: orders, buildSetup: buildSetup },
  { name: 'limits over one table', statements: limits, buildSetup: buildSetup },
  { name: 'values over one table', statements: values, buildSetup: buildSetup },
]);
