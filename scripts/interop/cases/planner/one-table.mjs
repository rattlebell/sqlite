import { createPlannerCases } from '../../planner/sessions.mjs';
import { FAILING, fillByPlace, writeStatistics } from '../../planner/sql-parts.mjs';

// The ways to the rows of one table: which one the planner takes, and which rows it gives in which order.

const rowids = {
  name: 'ranges of rowids',
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
    `INSERT INTO t VALUES (-9223372036854775808, 1, 'least'), (-3, 2, 'x'), (1, 3, 'y'), (2, 4, NULL), (5, 5, 'x'),
      (6, 6, 'z'), (9223372036854775807, 7, 'most')`,
    'CREATE TABLE empty(a INTEGER PRIMARY KEY, b)',
  ],
  statements: [
    ...['5', '2.5', "'5'", "'x'", 'NULL', '1e30', '-1e30', "x'35'", '4 + 1', '?', '9223372036854775807',
      '-9223372036854775808'].flatMap((value) => [
      ...['>', '>=', '<', '<='].flatMap((operator) => [
        `SELECT a, b FROM t WHERE a ${operator} ${value}`,
        `SELECT a, b FROM t WHERE rowid ${operator} ${value} ORDER BY a DESC`,
      ]),
      `SELECT a FROM t WHERE a > ${value} AND a <= 6`,
      `SELECT a FROM t WHERE a BETWEEN -3 AND ${value}`,
      `SELECT a FROM t WHERE a BETWEEN ${value} AND 6 ORDER BY a DESC`,
    ]),
    'SELECT a FROM t WHERE 5 < a',
    'SELECT a FROM t WHERE a > 1 AND a > 2',
    'SELECT a FROM t WHERE a > 1 AND b < 6 AND a < 6',
    'SELECT a FROM t WHERE a > b',
    'SELECT a FROM t WHERE a IS NOT NULL',
    'SELECT a FROM t WHERE a IS NULL',
    'SELECT a FROM t WHERE a IN (5, 1, 1, NULL, 2.0, \'6\', \'x\')',
    'SELECT a FROM t WHERE a IN (5, 1, 2) ORDER BY a',
    'SELECT a FROM t WHERE a IN (5, 1, 2) ORDER BY a DESC',
    'SELECT a FROM t WHERE a IN (5, 1, 2) ORDER BY b LIMIT 1',
    'SELECT a FROM t WHERE a IN ()',
    'SELECT a FROM t WHERE a NOT IN (5, 1)',
    'SELECT a FROM t WHERE (a, b) > (2, 4)',
    'SELECT a FROM t WHERE (a, b) >= (2, 4) AND a < 6',
    'SELECT a FROM t WHERE (a, b) < (5, 5)',
    'SELECT a FROM t WHERE (a, b) = (2, 4)',
    'SELECT a FROM t WHERE (b, a) = (4, 2)',
    'SELECT a FROM t WHERE a > abs(-9223372036854775808)',
    'SELECT a FROM t WHERE a > random() AND 0',
    'SELECT a FROM t WHERE unlikely(a > 2)',
    'SELECT a FROM t WHERE a > 2 LIMIT 2',
    'SELECT a FROM t WHERE a > -4 ORDER BY a LIMIT 2 OFFSET 1',
    'SELECT * FROM empty WHERE a > 1',
    'SELECT a FROM t ORDER BY a',
    'SELECT a FROM t ORDER BY a DESC',
    'SELECT a FROM t ORDER BY rowid, b',
    'SELECT a FROM t ORDER BY a DESC, b LIMIT 3',
    'SELECT a FROM t ORDER BY -a',
    'SELECT a FROM t ORDER BY a NULLS LAST',
    'SELECT a FROM t ORDER BY a DESC NULLS FIRST',
    'SELECT a AS k FROM t ORDER BY k',
    'SELECT b FROM t WHERE b = 2 ORDER BY b, c',
    'SELECT b FROM t WHERE b = 2 ORDER BY b DESC, a',
    'SELECT b FROM t WHERE b IS NULL ORDER BY b, a',
    'UPDATE t SET a = a + 10 WHERE a BETWEEN 1 AND 6',
    'SELECT * FROM t',
    'UPDATE t SET b = b + 1 WHERE a > 12',
    'DELETE FROM t WHERE a > 12 AND a < 16',
    'DELETE FROM t WHERE a IN (11, -3, 99)',
    'SELECT * FROM t',
  ],
};

const indexed = {
  name: 'equalities by an index',
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT COLLATE NOCASE, d REAL, e INT, f)',
    'CREATE INDEX tb ON t(b)',
    'CREATE INDEX tcd ON t(c, d)',
    'CREATE UNIQUE INDEX te ON t(e)',
    'CREATE INDEX tfd ON t(f, e DESC, d)',
    `INSERT INTO t VALUES (1, 1, 'a', 1, 1, 'p'), (2, 1, 'A', 2.5, 2, 'p'), (3, '1', 'b', 1, 3, 'q'),
      (4, NULL, 'B', NULL, NULL, 'q'), (5, 2, NULL, -1, NULL, 'p'), (6, 2.0, 'a', 2.5, 6, NULL),
      (7, x'01', '1', 0, 7, 'p'), (8, 'x', 'c', 9, 8, 'q')`,
  ],
  statements: [
    ...['1', "'1'", '1.0', '2', 'NULL', "x'01'", '?', '+1', 'e'].flatMap((value) =>
      ['b', 'c', 'd', 'e', 'f'].flatMap((column) => [
        `SELECT a, ${column} FROM t WHERE ${column} = ${value}`,
        `SELECT * FROM t WHERE ${column} IS ${value}`,
        `SELECT a FROM t WHERE ${value} = ${column} AND a > 1`,
      ])),
    "SELECT * FROM t WHERE c = 'A'",
    "SELECT * FROM t WHERE c = 'A' COLLATE BINARY",
    "SELECT * FROM t WHERE c COLLATE BINARY = 'A'",
    "SELECT * FROM t WHERE c = 'a' AND d = 2.5",
    "SELECT * FROM t WHERE c = 'a' AND d = '2.5'",
    "SELECT * FROM t WHERE f = 'p' AND e = 2",
    "SELECT * FROM t WHERE f = 'p' AND e = 2 AND d = 2.5",
    "SELECT * FROM t WHERE f = 'p' AND d = 2.5",
    'SELECT * FROM t WHERE b IS NULL',
    'SELECT * FROM t WHERE e IS NULL',
    'SELECT * FROM t WHERE f IS NULL AND e IS NULL',
    'SELECT * FROM t WHERE b = e',
    'SELECT * FROM t WHERE b = e AND e = 1',
    'SELECT * FROM t WHERE b = c AND c = 1',
    'SELECT * FROM t WHERE a = 3 AND b = 1',
    'SELECT * FROM t WHERE b = 1 AND b = 2',
    'SELECT * FROM t WHERE b = 1 AND e = 2',
    "SELECT * FROM t WHERE (f, e) = ('p', 2)",
    'SELECT * FROM t WHERE +b = 1',
    'SELECT * FROM t WHERE likely(b = 1)',
    'SELECT * FROM t WHERE likelihood(b = 1, 0.9) AND e = 2',
    'SELECT * FROM t WHERE b = abs(-9223372036854775808)',
    'SELECT * FROM t WHERE CAST(b AS TEXT) = 1',
    'SELECT * FROM t NOT INDEXED WHERE b = 1',
    'SELECT * FROM t INDEXED BY tb WHERE b = 1 AND e = 2',
    'SELECT * FROM t INDEXED BY te WHERE b = 1',
    'SELECT * FROM t INDEXED BY tb WHERE a = 1',
    'SELECT * FROM t INDEXED BY nothing WHERE b = 1',
    'UPDATE t SET b = b + 1 WHERE b = 1',
    'UPDATE t SET f = b WHERE b = 2',
    'DELETE FROM t WHERE b = 2',
    "DELETE FROM t WHERE f = 'q' AND e = 3",
    'SELECT * FROM t',
  ],
};

const rangeSetup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b INT, c TEXT, d)',
  'CREATE INDEX tb ON t(b)',
  'CREATE INDEX tcb ON t(c, b DESC, d)',
  'CREATE INDEX td ON t(d DESC)',
  'CREATE INDEX tbd ON t(b, d)',
  `INSERT INTO t VALUES (1, 3, 'a', NULL), (2, 1, 'a', 5), (3, NULL, 'b', 2.5), (4, 2, 'b', 'x'), (5, 2, 'a', x'00'),
    (6, NULL, NULL, NULL), (7, 3, 'c', 5), (8, 5, 'b', -1), (9, 2, 'a', 'y'), (10, 'text', 'c', 0)`,
];

const ranges = {
  name: 'ranges and lists by an index',
  setup: rangeSetup,
  statements: [
    ...['b', 'd', 'c'].flatMap((column) => ['2', "'b'", 'NULL', '2.5', '?', '-100'].flatMap((value) => [
      ...['>', '>=', '<', '<='].flatMap((operator) => [
        `SELECT a, ${column} FROM t WHERE ${column} ${operator} ${value}`,
        `SELECT ${column} FROM t WHERE ${column} ${operator} ${value} ORDER BY ${column}`,
        `SELECT ${column} FROM t WHERE ${column} ${operator} ${value} ORDER BY ${column} DESC`,
      ]),
      `SELECT * FROM t WHERE ${column} BETWEEN ${value} AND 'b'`,
      `SELECT * FROM t WHERE ${column} > 1 AND ${column} < ${value}`,
    ])),
    "SELECT * FROM t WHERE c = 'a' AND b > 1",
    "SELECT * FROM t WHERE c = 'a' AND b < 3",
    "SELECT * FROM t WHERE c = 'a' AND b BETWEEN 2 AND 3",
    "SELECT b, d FROM t WHERE c = 'a' AND b BETWEEN 2 AND 3 ORDER BY b",
    "SELECT b, d FROM t WHERE c = 'a' AND b BETWEEN 2 AND 3 ORDER BY b DESC",
    "SELECT * FROM t WHERE c = 'a' AND b = 2 AND d > 'x'",
    'SELECT * FROM t WHERE b IS NOT NULL',
    'SELECT b FROM t WHERE b IS NOT NULL ORDER BY b DESC',
    'SELECT d FROM t WHERE d IS NOT NULL',
    'SELECT d FROM t WHERE d IS NOT NULL ORDER BY d DESC',
    ...['b', 'c', 'd'].flatMap((column) => [
      `SELECT * FROM t WHERE ${column} IN (2, 3, NULL, 'a', 3)`,
      `SELECT * FROM t WHERE ${column} IN (3, 'b', 2) ORDER BY ${column}`,
      `SELECT * FROM t WHERE ${column} IN (3, 'b', 2) ORDER BY ${column} DESC`,
      `SELECT * FROM t WHERE ${column} IN (3, 'b', 2) ORDER BY ${column} DESC, a LIMIT 2`,
      `SELECT * FROM t WHERE ${column} NOT IN (3, 'b', 2)`,
      `SELECT * FROM t WHERE ${column} IN (2)`,
      `SELECT * FROM t WHERE ${column} IN (NULL)`,
    ]),
    "SELECT * FROM t WHERE c IN ('a', 'b') AND b = 2",
    "SELECT * FROM t WHERE c IN ('a', 'b') AND b IN (3, 2, 5)",
    "SELECT * FROM t WHERE c IN ('a', 'b') AND b > 2",
    "SELECT * FROM t WHERE c = 'a' AND b IN (3, 2, 5)",
    "SELECT * FROM t WHERE c IN ('b', 'a') ORDER BY b DESC, d",
    "SELECT * FROM t WHERE c IN ('b', 'a') ORDER BY b DESC, d LIMIT 2",
    "SELECT * FROM t WHERE c IN ('b', 'a') ORDER BY b DESC LIMIT 3",
    "SELECT * FROM t WHERE c IN ('b', 'a') ORDER BY b LIMIT 1 OFFSET 1",
    'SELECT * FROM t WHERE (b, d) > (2, 5)',
    'SELECT * FROM t WHERE (b, d) >= (2, 5)',
    'SELECT * FROM t WHERE (b, d) < (3, 5) AND b > 1',
    "SELECT * FROM t WHERE (b, d) <= (3, 5) AND (b, d) > (2, 'x')",
    'SELECT * FROM t WHERE (b, d, a) > (2, 5, 1)',
    "SELECT * FROM t WHERE (c, b) > ('a', 2)",
    'SELECT * FROM t WHERE (b, d) > (2, NULL)',
    'SELECT * FROM t WHERE (b, d) > (NULL, 2)',
    'UPDATE t SET b = b + 10 WHERE b > 2',
    "UPDATE t SET d = 'z' WHERE b IN (1, 2)",
    'DELETE FROM t WHERE b >= 13',
    "DELETE FROM t WHERE c IN ('b', 'c') AND b = 2",
    'SELECT * FROM t',
  ],
};

const nullsAndDirections = ['', ' DESC', ' NULLS LAST', ' DESC NULLS FIRST'];

const orders = {
  name: 'orders by an index',
  setup: rangeSetup,
  statements: [
    ...['b', 'c', 'd'].flatMap((column) => nullsAndDirections.flatMap((order) => [
      `SELECT ${column} FROM t ORDER BY ${column}${order}`,
      `SELECT * FROM t ORDER BY ${column}${order}`,
      `SELECT * FROM t ORDER BY ${column}${order} LIMIT 3`,
      `SELECT * FROM t ORDER BY ${column}${order}, a LIMIT 4 OFFSET 2`,
      `SELECT ${column}, a FROM t ORDER BY ${column}${order}, a DESC`,
      `SELECT * FROM t ORDER BY ${column}${order}, d${order}`,
      `SELECT b, c, d FROM t INDEXED BY tcb ORDER BY c${order}, d`,
      `SELECT b, c, d FROM t INDEXED BY tcb ORDER BY c${order}, d DESC, b LIMIT 5`,
      `SELECT b, c, d FROM t INDEXED BY tcb ORDER BY c${order}, a DESC, b LIMIT 2 OFFSET 3`,
      `SELECT d FROM t WHERE c = 'a' ORDER BY b${order}, d`,
      `SELECT d FROM t WHERE b = 2 ORDER BY d${order}`,
      `SELECT d FROM t WHERE b > 1 ORDER BY b${order}, d`,
    ])),
    'SELECT b, d FROM t ORDER BY b, d',
    'SELECT b, d FROM t ORDER BY b, d DESC',
    'SELECT b, d FROM t ORDER BY b DESC, d DESC',
    'SELECT b, d FROM t INDEXED BY tbd ORDER BY b, c, a',
    'SELECT b, abs(b) FROM t ORDER BY b COLLATE NOCASE',
    'SELECT c FROM t ORDER BY c COLLATE NOCASE, c',
    "SELECT c FROM t WHERE c = 'a' ORDER BY c, b",
    "SELECT c, a FROM t WHERE c = 'a' ORDER BY b, a",
    'SELECT c, a FROM t WHERE b = 2 AND d IS NULL ORDER BY d, b, a',
    "SELECT b, d FROM t WHERE c = 'a' ORDER BY b DESC LIMIT 0",
    'PRAGMA reverse_unordered_selects = 1',
    'SELECT * FROM t',
    'SELECT * FROM t WHERE b > 1',
    'SELECT * FROM t WHERE b IN (2, 3)',
    'SELECT * FROM t WHERE a > 3',
    'SELECT * FROM t ORDER BY b',
    'SELECT * FROM t ORDER BY c, a',
    'DELETE FROM t WHERE b > 2',
    'SELECT * FROM t',
  ],
};

const coverings = {
  name: 'covering and partial indexes',
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c, d REAL, e, g AS (b || c), s AS (b + 1) STORED)',
    'CREATE INDEX tbc ON t(b, c)',
    'CREATE INDEX td ON t(d) WHERE b = 2',
    'CREATE INDEX te ON t(e) WHERE e IS NOT NULL',
    "CREATE INDEX tce ON t(c, e) WHERE c > 'b' AND e < 9",
    'CREATE INDEX tg ON t(g)',
    'CREATE UNIQUE INDEX tu ON t(e, b) WHERE d > 1',
    `INSERT INTO t(a, b, c, d, e) VALUES (1, 1, 'x', 1, 1), (2, 2, 'c', 2, NULL), (3, 2, 'a', 3, 3),
      (4, NULL, 'z', 4, 4), (5, '2', 'c', 5, 5), (6, 2, NULL, NULL, 6), (7, 3, 'd', 7.5, 7)`,
    'CREATE TABLE never_null(a INTEGER PRIMARY KEY, b NOT NULL, c)',
    'CREATE INDEX nc ON never_null(c) WHERE b = 1',
    'CREATE INDEX nca ON never_null(c, a) WHERE b = 0',
    'INSERT INTO never_null VALUES (1, 1, 1), (2, 0, 2), (3, 1, 3), (4, 2, 4), (5, 1, NULL)',
  ],
  statements: [
    'SELECT b FROM t',
    'SELECT b, c FROM t WHERE c = 1',
    'SELECT a, b, c FROM t WHERE b = 2',
    'SELECT b, c, d FROM t WHERE b = 2',
    'SELECT b FROM t WHERE b = 2 AND d > 1',
    'SELECT c FROM t WHERE c IS NOT NULL',
    'SELECT d FROM t WHERE b = 2',
    'SELECT d, a FROM t WHERE b = 2 AND d > 1',
    'SELECT b, d FROM t WHERE b = 2 AND d > 1',
    "SELECT b, d FROM t WHERE b = '2' AND d > 1",
    'SELECT d FROM t WHERE b IS 2 ORDER BY d',
    'SELECT d FROM t WHERE 2 = b ORDER BY d DESC',
    'SELECT b, d, d + 1 FROM t INDEXED BY td WHERE b = 2',
    'SELECT d FROM t INDEXED BY td',
    'SELECT e FROM t WHERE e = 3',
    'SELECT e FROM t WHERE e > 3',
    'SELECT e FROM t WHERE e IS NOT NULL',
    'SELECT e, a FROM t WHERE e IN (3, 5, 4)',
    'SELECT e FROM t WHERE e IS 3',
    'SELECT e FROM t WHERE e IS NULL',
    'SELECT e FROM t ORDER BY e',
    "SELECT c, e FROM t WHERE c > 'b' AND e < 9",
    "SELECT c, e FROM t WHERE c > 'c' AND e < 9",
    "SELECT * FROM t WHERE c > 'b' AND e < 9 AND c = 'd'",
    'SELECT * FROM t WHERE e = 5 AND b = 2 AND d > 1',
    'SELECT g FROM t',
    "SELECT g, a FROM t WHERE g = '2c'",
    "SELECT * FROM t WHERE g > '2a'",
    'SELECT s, g FROM t WHERE b = 2',
    'SELECT s FROM t WHERE b = 2',
    'SELECT g FROM t WHERE b = 2',
    'SELECT g, b FROM t ORDER BY b, c',
    'SELECT 1 FROM t',
    'SELECT a FROM t',
    'SELECT a FROM t WHERE c = 2 OR b = 3',
    // What the filter of an index says spares the look at one term, but not at the copies of it that an alias brings.
    ...['b = 2', 'b = 2 AND d', 'likely(b = 2)', 'b = 2 AND likely(d > 1)'].flatMap((value) => [
      'n', 'n OR 0', 'likely(n)', 'NOT n AND n', 'n AND NOT n', 'n AND (d OR n)', 'b = 2 AND n', 'b = 2 AND (n OR d)',
      'b = 2 AND d > 1 GROUP BY n', 'b = 2 AND d > 1 ORDER BY n', 'n LIMIT 1',
    ].flatMap((where) => [
      `SELECT ${value} AS n FROM t WHERE ${where}`,
      `SELECT d, ${value} AS n FROM t INDEXED BY td WHERE ${where}`,
    ])),
    ...['b = 2 AND n', 'n AND b = 2', '(0 AND n) OR n', 'b = 2 AND ((0 AND n) OR n)', 'b = 2 OR (0 AND d)'].map(
      (where) => `SELECT d, d > 1 AS n FROM t WHERE ${where}`),
    // The parser or the resolver answers each of these tests for NULL. That number is the one of the partial index.
    'SELECT c FROM never_null WHERE b = (b IS NOT NULL)',
    'SELECT c FROM never_null WHERE b = (b IS NOT NULL) AND c > 1',
    'SELECT c FROM never_null WHERE b = (a IS NOT NULL) ORDER BY c',
    'SELECT c FROM never_null WHERE b = (5 IS NOT NULL) AND c = 3',
    'SELECT c FROM never_null WHERE b = (b IS NULL) AND c > 1',
    'SELECT c FROM never_null WHERE b = +(b IS NOT NULL) AND c > 1',
    'UPDATE t SET d = d + 1 WHERE b = 2 AND d > 1',
    "UPDATE t SET c = 'zz' WHERE b = 2",
    'DELETE FROM t WHERE e = 5',
    'DELETE FROM t WHERE b = 2 AND d > 4',
    'SELECT * FROM t',
  ],
};

const expressions = {
  name: 'indexes on expressions',
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c TEXT, d)',
    'CREATE INDEX tl ON t(length(c))',
    'CREATE INDEX tbd ON t(b + d, c)',
    "CREATE INDEX tj ON t(json_extract(d, '$.x'), b)",
    'CREATE INDEX tu ON t(upper(c) COLLATE NOCASE DESC)',
    'CREATE INDEX tk ON t(CAST(b AS INT))',
    `INSERT INTO t VALUES (1, 1, 'a', 1), (2, 2, 'bb', 2), (3, NULL, 'ccc', 0), (4, 4, NULL, NULL), (5, '5', 'Bb', -2),
      (6, 2.5, 'dddd', 1.5), (7, 3, 'e', '{"x":3}'), (8, 3, 'f', '{"x":[1]}')`,
  ],
  statements: [
    'SELECT a FROM t WHERE length(c) = 2',
    'SELECT length(c) FROM t WHERE length(c) = 2',
    'SELECT length(c), a FROM t WHERE length(c) > 1',
    'SELECT length(c) FROM t',
    'SELECT length(c) + 1 FROM t ORDER BY length(c)',
    'SELECT length(c), c FROM t ORDER BY length(c) DESC',
    'SELECT length(c) FROM t WHERE length(c) IS NULL',
    'SELECT length(c) FROM t WHERE length(c) IS NOT NULL',
    'SELECT length(c) FROM t WHERE length(c) IN (1, 4, 2)',
    'SELECT * FROM t WHERE b + d = 4',
    'SELECT b + d FROM t WHERE b + d > 2 ORDER BY b + d',
    'SELECT b + d, c FROM t WHERE b + d > 2',
    "SELECT * FROM t WHERE b + d = 3 AND c > 'a'",
    'SELECT * FROM t WHERE d + b = 4',
    'SELECT * FROM t WHERE 4 = b + d',
    "SELECT a FROM t WHERE c > 'c' AND json_valid(d) AND json_extract(d, '$.x') = 3",
    "SELECT upper(c) FROM t WHERE upper(c) = 'bb'",
    "SELECT upper(c) FROM t WHERE upper(c) = 'bb' COLLATE NOCASE",
    'SELECT upper(c) FROM t ORDER BY upper(c) COLLATE NOCASE',
    'SELECT upper(c) FROM t ORDER BY upper(c)',
    'SELECT upper(c), a FROM t ORDER BY upper(c) COLLATE NOCASE DESC',
    'SELECT CAST(b AS INT) FROM t WHERE CAST(b AS INT) = 5',
    "SELECT CAST(b AS INT) FROM t WHERE CAST(b AS INT) = '5'",
    'SELECT CAST(b AS INT), b FROM t WHERE CAST(b AS INT) BETWEEN 2 AND 4',
    'SELECT a FROM t WHERE length(c) IN (1, 2)',
    'SELECT a, length(c) = 2, NOT length(c) FROM t WHERE length(c) < 4',
    // Nobody computes the call, but its column still counts among those that an index has to cover.
    ...['length(c)', 'abs(c)', 'c', 'likely(d)'].flatMap((value) => [
      `SELECT a FROM t WHERE ${value} NOT IN ()`,
      `SELECT a FROM t WHERE ${value} IN ()`,
      `SELECT a FROM t INDEXED BY tl WHERE ${value} NOT IN ()`,
      `SELECT a, ${value} NOT IN () FROM t INDEXED BY tl`,
    ]),
    'UPDATE t SET c = c || 1 WHERE length(c) = 2',
    'DELETE FROM t WHERE length(c) = 3',
    'SELECT a, b, c FROM t',
  ],
};

// An operator looks for its operand in the entry without the marks around it, and all else with them. The entry covers
// the row only where each such expression is found.
const marked = 'typeof(c) COLLATE nocase';

const marks = {
  name: 'marks around the expression of an index',
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
    'CREATE INDEX i ON t(b, typeof(c) COLLATE nocase)',
    'CREATE INDEX j ON t(b, abs(c))',
    "INSERT INTO t VALUES (1, 1, 1), (2, 2, 'x'), (3, 3, NULL)",
  ],
  statements: [
    ...[
      marked, 'typeof(c)', `${marked} || 'x'`, `+${marked}`, `-(${marked})`, `CAST(${marked} AS INT)`,
      `NOT (${marked})`, `upper(${marked})`, `coalesce(${marked}, 1)`, `iif(${marked}, 1, 2)`, `iif(b, ${marked}, 2)`,
      `CASE ${marked} WHEN 1 THEN 1 END`, `CASE b WHEN ${marked} THEN 1 END`,
      `CASE b WHEN 1 THEN ${marked} ELSE 3 END`, `CASE b WHEN 1 THEN 5 ELSE ${marked} END`,
      `CASE WHEN ${marked} THEN 5 END`, `(${marked}) IN (1, 2, 3)`, `b IN (1, 2, ${marked})`, `b IN (1, ${marked})`,
      `b BETWEEN 1 AND ${marked}`, `${marked} BETWEEN 1 AND 2`, `(${marked}, b) < (1, 2)`,
      `(${marked}, b) BETWEEN (1, 2) AND (3, 4)`, `(b, 1) BETWEEN (${marked}, 2) AND (3, 4)`, `(${marked}) IS NULL`,
      `(${marked}) IS TRUE`, `(${marked}) AND b`, `b AND (${marked})`, `(${marked}) OR b`, `likely(${marked})`,
      `likely(${marked}) = 'text'`,
      // Behind a query the right side comes first.
      `(SELECT 5) AND (${marked})`, `(SELECT b) OR ${marked}`, `(${marked}) AND (SELECT 5)`,
      `(SELECT 5) AND (${marked} || (SELECT 1))`,
    ].map((value) => `SELECT ${value} FROM t INDEXED BY i`),
    'SELECT likely(abs(c)) FROM t INDEXED BY j',
    'SELECT likely(abs(c)) = 1 FROM t INDEXED BY j',
    `SELECT a FROM t INDEXED BY i ORDER BY ${marked}`,
    'SELECT a FROM t INDEXED BY i ORDER BY typeof(c)',
    `SELECT a FROM t INDEXED BY i WHERE ${marked}`,
    `SELECT a FROM t INDEXED BY i WHERE ${marked} OR b`,
    `SELECT a FROM t INDEXED BY i WHERE b > 1 AND ${marked} IN ('text', 'null')`,
    `SELECT a FROM t INDEXED BY i WHERE b = 1 AND ${marked} BETWEEN 'a' AND 'j'`,
    `UPDATE t INDEXED BY i SET c = 5 WHERE ${marked} = 'NULL'`,
    'SELECT * FROM t',
  ],
};

const keyed = {
  name: 'tables without rowid by their key and by an index',
  setup: [
    'CREATE TABLE t(x TEXT, y INT, z, w, PRIMARY KEY(y DESC, x COLLATE NOCASE)) WITHOUT ROWID',
    'CREATE INDEX tz ON t(z)',
    'CREATE INDEX twx ON t(w, x)',
    `INSERT INTO t VALUES ('a', 1, 'p', 1), ('B', 1, 'q', 2), ('c', 1, NULL, 1), ('A', 2, 'r', NULL), ('b', -1, 'p', 2),
      ('d', 3, 'q', 3), ('e', 3, 5, 1)`,
    'CREATE TABLE u(k PRIMARY KEY, v) WITHOUT ROWID',
    "INSERT INTO u VALUES (1, 'a'), (2, 'b'), ('3', 'c')",
  ],
  statements: [
    'SELECT * FROM t',
    'SELECT * FROM t WHERE y = 1',
    "SELECT * FROM t WHERE y = 1 AND x = 'b'",
    "SELECT * FROM t WHERE y = 1 AND x = 'b' COLLATE NOCASE",
    "SELECT * FROM t WHERE y = 1 AND x COLLATE NOCASE > 'a'",
    'SELECT * FROM t WHERE y > 1',
    'SELECT * FROM t WHERE y < 2 ORDER BY y',
    'SELECT * FROM t WHERE y < 2 ORDER BY y DESC',
    'SELECT * FROM t WHERE y IN (3, 1)',
    'SELECT * FROM t ORDER BY y, x COLLATE NOCASE DESC',
    'SELECT * FROM t ORDER BY y, x',
    'SELECT * FROM t ORDER BY y DESC LIMIT 3',
    "SELECT * FROM t WHERE z = 'p'",
    "SELECT x, y, z FROM t WHERE z = 'p'",
    "SELECT z FROM t WHERE z > 'p'",
    'SELECT z FROM t',
    'SELECT z, w FROM t ORDER BY z',
    'SELECT z, y FROM t ORDER BY z, y DESC',
    "SELECT * FROM t WHERE w = 1 AND x = 'a'",
    'SELECT w, x, y FROM t WHERE w = 1',
    'SELECT w, x, z FROM t WHERE w IN (1, 2) ORDER BY w DESC',
    'SELECT * FROM t NOT INDEXED WHERE z = 5',
    'SELECT * FROM t INDEXED BY tz WHERE z = 5',
    'SELECT * FROM u WHERE k = 2',
    'SELECT * FROM u WHERE k = 3',
    'SELECT * FROM u WHERE k >= 2 AND v > 0',
    // SQLite goes on with the columns behind the key.
    ...['>', '>=', '<', '<='].flatMap((operator) => [
      `SELECT * FROM u WHERE (k, v) ${operator} (2, 'b')`,
      `SELECT * FROM u WHERE (k, v) ${operator} (2, 'a') ORDER BY k DESC`,
      `SELECT * FROM t WHERE y = 1 AND (x, z) ${operator} ('b' COLLATE NOCASE, 'q')`,
    ]),
    'UPDATE t SET w = w + 1 WHERE w = 1',
    'UPDATE t SET z = 0 WHERE y > 1',
    'UPDATE t SET y = y + 1 WHERE y = 1',
    "DELETE FROM t WHERE z = 'p'",
    'DELETE FROM t WHERE y = 2',
    'DELETE FROM t WHERE w = 2 AND y > 0',
    'SELECT * FROM t',
  ],
};

const statisticsQueries = [
  'SELECT * FROM t WHERE b = 1 AND c = 3',
  'SELECT * FROM t WHERE b = 1 AND d = 3',
  'SELECT * FROM t WHERE c = 1 AND d = 1',
  'SELECT * FROM t WHERE b = 1',
  'SELECT * FROM t WHERE b = 1 ORDER BY c',
  'SELECT * FROM t WHERE c = 1 ORDER BY d LIMIT 3',
  'SELECT * FROM t WHERE c > 3 AND d > 3 ORDER BY a',
  'SELECT * FROM t WHERE c > 3 ORDER BY d',
  'SELECT * FROM t WHERE c IN (1, 2, 3) AND d = 1',
  'SELECT * FROM t WHERE b IN (0, 1) AND c = 1',
  'SELECT b, c FROM t WHERE c = 5',
  'SELECT * FROM t WHERE b IN (0, 1) AND c IN (1, 2, 3, 4, 5, 6)',
  'SELECT * FROM t ORDER BY c LIMIT 5',
  'SELECT * FROM t WHERE a > 100 ORDER BY c LIMIT 5',
  'SELECT * FROM t WHERE a > 100 AND b = 1',
];

const statisticsSetup = [
  'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c, d, e)',
  'CREATE INDEX tbc ON t(b, c)',
  'CREATE INDEX tc ON t(c)',
  'CREATE INDEX td ON t(d)',
  fillByPlace('t', 200, (i) => [i, i % 2, i % 10, i % 50, `'text ${i % 7}'`]),
];

const statistics = [
  { name: 'statistics that ANALYZE wrote', analysis: ['ANALYZE'] },
  {
    name: 'statistics of a small table',
    analysis: writeStatistics([['t', 'tbc', '4 2 1'], ['t', 'tc', '4 2'], ['t', 'td', '4 4']]),
  },
  {
    name: 'statistics with words behind the numbers',
    analysis: writeStatistics([
      ['t', 'tbc', '100000 50000 10 unordered'], ['t', 'tc', '100000 9 sz=20'], ['t', 'td', '100000 3 noskipscan'],
    ]),
  },
  { name: 'statistics of a table alone', analysis: writeStatistics([['t', null, '1000000 sz=400']]) },
  {
    name: 'statistics that are damaged',
    analysis: writeStatistics([
      ['t', 'tbc', 'x 7'], ['t', 'tc', ''], ['t', 'td', '99999999999999999999 1'], ['t', 'no', '1 1'],
    ]),
  },
].map(({ name, analysis }) => ({
  name: name,
  setup: [...statisticsSetup, ...analysis],
  statements: statisticsQueries,
}));

// The widths decide between a table and its indexes, where every row is read. 0x190 is 400, and to the base 10 it is 0.
const hexadecimalWidths = {
  name: 'widths to the base 16',
  setup: [
    'CREATE TABLE t(a, b, c)',
    'CREATE INDEX tba ON t(b, a)',
    'INSERT INTO t VALUES (1, 2, 3), (4, 5, 6)',
    'CREATE TABLE u(a VARCHAR(0x190), b VARCHAR(0x190), c INT)',
    'CREATE INDEX ub ON u(b)',
    'CREATE INDEX uca ON u(c, a)',
    "INSERT INTO u VALUES ('a', 'b', 1), ('c', 'd', 2)",
    ...writeStatistics([['t', 'tba', '1000 900 900 sz=0x190']]),
  ],
  statements: ['SELECT b FROM t', 'SELECT count(*) FROM t', 'SELECT count(*) FROM u'],
};

// SQLite takes a test for NULL of what is never NULL for false, before it computes anything.
const impossible = {
  name: 'tests for NULL that no row passes',
  setup: ['CREATE TABLE t(b, c NOT NULL)', 'INSERT INTO t VALUES (1, 1), (2, 2)'],
  statements: [
    'DELETE FROM t WHERE abs(-9223372036854775807 - b) AND rowid IS NULL',
    'DELETE FROM t WHERE abs(-9223372036854775807 - b) AND c IS NULL',
    'DELETE FROM t WHERE (abs(-9223372036854775807 - b) AND c IS NULL) OR b = 99',
    'DELETE FROM t WHERE abs(b) = 99 OR (abs(-9223372036854775807 - b) AND c IS NULL)',
    'DELETE FROM t WHERE b = 99 OR (b = 98 AND (b = 97 OR (abs(-9223372036854775807 - b) AND c IS NULL)))',
    'DELETE FROM t WHERE b = 99 OR c IS NULL OR (abs(-9223372036854775807 - b) AND c IS NULL)',
    'DELETE FROM t WHERE b = 99 OR (abs(-9223372036854775807 - b) AND b IS NULL)',
    'SELECT * FROM t',
  ],
};

// The values of a key that cannot be computed. A value is computed once the loop comes to it, but behind a COLLATE a
// call counts as a constant, which can come before all rows.
const failingValues = [FAILING, `${FAILING} + 1`, `(${FAILING} COLLATE rtrim) + 1`, `+(${FAILING} COLLATE rtrim)`];

const failing = {
  name: 'values of a key that fail',
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c, d)',
    'CREATE INDEX tbc ON t(b, c)',
    'INSERT INTO t VALUES (1, 1, 1, 1), (2, 2, 2, 2)',
    'CREATE TABLE empty(a INTEGER PRIMARY KEY, b, c)',
    'CREATE INDEX ebc ON empty(b, c)',
  ],
  statements: failingValues.flatMap((value) => [
    `SELECT a FROM t WHERE a = ${value}`,
    `SELECT a FROM t WHERE a > ${value}`,
    `SELECT a FROM t WHERE a > 5 AND a < ${value}`,
    `SELECT a FROM t WHERE a > 1 AND a < ${value}`,
    `SELECT a FROM t WHERE a < 0 AND a > ${value} ORDER BY a DESC`,
    `SELECT a FROM t WHERE a IN (1, ${value})`,
    `SELECT a FROM t WHERE b = NULL AND c = ${value}`,
    `SELECT a FROM t WHERE b IS NULL AND c = ${value}`,
    `SELECT a FROM t WHERE b IN () AND c = ${value}`,
    `SELECT a FROM t WHERE b IN (7, NULL) AND c = ${value}`,
    `SELECT a FROM t WHERE b = 7 AND c > ${value}`,
    `SELECT a FROM t WHERE b = NULL AND c > ${value}`,
    `SELECT a FROM t WHERE b = 7 AND c > NULL AND c < ${value}`,
    `SELECT a FROM t WHERE b = 7 AND c > 5 AND c < ${value}`,
    `SELECT a FROM t WHERE b = 7 AND d = ${value}`,
    `SELECT a FROM empty WHERE a > ${value}`,
    `SELECT a FROM empty WHERE a < ${value}`,
    `SELECT a FROM empty WHERE b = ${value}`,
    `SELECT a FROM empty WHERE b > 1 AND b < ${value}`,
    `DELETE FROM t WHERE a > 5 AND a < ${value}`,
    `UPDATE t SET d = 5 WHERE b = NULL AND c = ${value}`,
  ]),
};

// SQLite walks the left spine of a filter to find which terms it makes true, so what nests to the right stays a column
// to read. whereTermImpliedByPartialIndex in where.c.
const nestedFilters = {
  name: 'filters of an index that nest',
  setup: ['t', 'u', 'v'].flatMap((name) => [
    `CREATE TABLE ${name}(a, b, c, d)`,
    `INSERT INTO ${name} VALUES (2, 2, 2, 1), (2, 2, 3, 1), (1, 2, 2, 1), (2, 2, 2, 2)`,
  ]).concat([
    'CREATE INDEX ti ON t(d) WHERE a > 1 AND (b > 1 AND c > 1)',
    'CREATE INDEX ui ON u(d) WHERE a > 1 AND b > 1 AND c > 1',
    'CREATE INDEX vi ON v(d) WHERE (a > 1 AND b > 1) AND (c > 1)',
  ]),
  statements: ['t', 'u', 'v'].flatMap((name) => [
    `SELECT d FROM ${name} INDEXED BY ${name}i WHERE a > 1 AND b > 1 AND c > 1 AND d = 1`,
    `SELECT d FROM ${name} WHERE a > 1 AND b > 1 AND c > 1 AND d = 1`,
    `SELECT d FROM ${name} WHERE a > 1 AND (b > 1 AND c > 1) ORDER BY d`,
    `SELECT d, c FROM ${name} INDEXED BY ${name}i WHERE c > 1 AND (b > 1 AND a > 1)`,
    `SELECT d FROM ${name} WHERE a > 1 AND b > 1 AND d = 1`,
  ]),
};

// SQLite drops the side of an AND or OR that is constant as it computes it, and looks for what is left in the entry.
const simplified = {
  name: 'an AND or OR with a constant side in an index',
  setup: [
    'CREATE TABLE t(a, b)',
    'CREATE INDEX ti ON t(b, (likely(a)))',
    'CREATE INDEX tj ON t(a, (b OR 1))',
    'CREATE INDEX tk ON t(a, (NOT (b OR 1)))',
    'CREATE INDEX tl ON t(b, (0 AND a))',
    'INSERT INTO t VALUES (1, 1), (0, 2), (NULL, 3), (2, NULL)',
  ],
  statements: [
    ...['1 AND likely(a)', '0 OR likely(a)', 'likely(a) AND 1', 'likely(a) OR 0', '0 AND likely(a)', '1 OR likely(a)',
      'b AND likely(a)', 'b OR likely(a)', 'NOT (1 AND likely(a))', '1 AND (0 OR likely(a))', '1 AND +a',
      '(1 AND likely(a)) + 1'].flatMap((value) => [
      `SELECT ${value} FROM t INDEXED BY ti`,
      `SELECT b FROM t INDEXED BY ti WHERE ${value}`,
    ]),
    'SELECT b OR 1 FROM t INDEXED BY tj',
    'SELECT a FROM t INDEXED BY tj WHERE b OR 1',
    'SELECT a FROM t INDEXED BY tj WHERE NOT (b OR 1)',
    'SELECT a FROM t INDEXED BY tk WHERE NOT (b OR 1)',
    'SELECT NOT (b OR 1) FROM t INDEXED BY tk',
    'SELECT 0 AND a FROM t INDEXED BY tl',
    'SELECT b FROM t INDEXED BY tl WHERE 0 AND a',
  ],
};

// A condition looks for a comparison of rows in the entry, and computes one of two values anew.
const rowsInEntries = {
  name: 'a comparison of rows in an index',
  setup: [
    'CREATE TABLE t(a, b, c)',
    'CREATE INDEX ti ON t(b, ((a, c) < (1, 1)))',
    'CREATE INDEX tj ON t(b, ((a, c) = (1, 1)))',
    'CREATE INDEX tk ON t(b, ((a, c) IS (1, 1)))',
    'CREATE INDEX tl ON t(b, (a < 1))',
    'INSERT INTO t VALUES (1, 2, 1), (0, 2, 5), (NULL, 2, 1), (1, 2, 0), (0, 3, 0)',
  ],
  statements: [
    'SELECT b FROM t WHERE b = 2 AND (a, c) < (1, 1)',
    ...[['ti', '(a, c) < (1, 1)'], ['tj', '(a, c) = (1, 1)'], ['tk', '(a, c) IS (1, 1)'], ['tl', 'a < 1']]
      .flatMap(([index, value]) => [
        `SELECT ${value} FROM t INDEXED BY ${index}`,
        ...[value, `NOT (${value})`, `iif(${value}, 1, 0)`, `CASE WHEN ${value} THEN 1 END`, `(${value}) OR b = 3`]
          .map((condition) => `SELECT b FROM t INDEXED BY ${index} WHERE b = 2 AND (${condition})`),
      ]),
  ],
};

// The values of a row that is compared more than once are looked for in the entry with the marks around them, those of
// another row without them. exprCodeVector in expr.c.
const comparedRows = {
  name: 'a row with a marked value of an index',
  setup: [
    'CREATE TABLE t(a, b, c)',
    `CREATE INDEX ti ON t((${marked}), a)`,
    'CREATE INDEX tj ON t((typeof(c)), a)',
    "INSERT INTO t VALUES (1, 2, 'x'), (2, 3, 4), (NULL, 2, NULL)",
  ],
  statements: ['ti', 'tj'].flatMap((index) => [marked, 'typeof(c)'].flatMap((value) => [
    `CASE (a, ${value}) WHEN (1, 'TEXT') THEN 1 END`,
    `CASE (a, ${value}) WHEN (1, 'TEXT') THEN 1 WHEN (2, 'integer') THEN 2 ELSE 3 END`,
    `CASE (1, 'text') WHEN (a, ${value}) THEN 1 END`,
    `CASE ${value} WHEN 'TEXT' THEN 1 END`,
    `(a, ${value}) BETWEEN (1, 'a') AND (2, 'z')`,
    `(a, ${value}) = (1, 'TEXT')`,
  ].map((result) => `SELECT ${result} FROM t INDEXED BY ${index}`))),
};

// An entry keeps no subtype, so a call that asks for one computes the JSON anew, also through what hands it on.
// resolveSetOneExprSubtypeArg in resolve.c.
const subtypes = {
  name: 'the subtype of an expression of an index',
  setup: [
    'CREATE TABLE t(b, d)',
    'CREATE INDEX ti ON t(b, (json(d)))',
    "INSERT INTO t VALUES (1, '[2]'), (1, '{\"x\": 3}'), (0, '4')",
  ],
  statements: [
    'json(d)', '+json(d)', '++json(d)', 'json(d) COLLATE NOCASE', 'CAST(json(d) AS TEXT)',
    'CASE WHEN b THEN json(d) END', 'CASE WHEN b = 5 THEN 1 ELSE json(d) END',
    'CASE json(d) WHEN 1 THEN 2 ELSE json(d) END', "json(d) || ''",
    '-json(d)', 'iif(b, json(d), 1)', 'coalesce(json(d), 1)', 'likely(json(d))', 'max(json(d), 1)',
  ].flatMap((value) => [
    `SELECT json_array(${value}) FROM t WHERE b = 1`,
    `SELECT json_object('k', ${value}) FROM t INDEXED BY ti`,
    `SELECT ${value} FROM t INDEXED BY ti`,
  ]),
};

// Such a value comes from the WHERE of the index and not from the row, and a column has no subtype.
// exprPartidxExprLookup in expr.c.
const fixedSubtypes = {
  name: 'the subtype of a value that a partial index fixes',
  setup: [
    'CREATE TABLE t(a INT, b, c TEXT)',
    'CREATE INDEX ta ON t(b) WHERE a = json_quote(1)',
    "CREATE INDEX tc ON t(b) WHERE c = json('[1]')",
    "INSERT INTO t VALUES (json_quote(1), 1, '[1]'), (json_quote(1), 2, '[2]'), (2, 3, '[1]')",
    'CREATE TABLE s(a TEXT, b ANY) STRICT',
    "CREATE INDEX sa ON s(b) WHERE a = json('[1]')",
    "INSERT INTO s VALUES ('[1]', 1), ('[2]', 2)",
    'CREATE TABLE one(x)',
    'INSERT INTO one VALUES (1)',
  ],
  statements: [
    ['a', 't', 'a = json_quote(1)'],
    ['c', 't', "c = json('[1]')"],
    ['a', 's', "a = json('[1]')"],
  ].flatMap(([column, table, condition]) => [
    `SELECT json_array(${column}), ${column}, b FROM ${table} WHERE ${condition}`,
    `SELECT json_array(+${column}), json_object('k', ${column}) FROM ${table} WHERE ${condition}`,
    `SELECT json_array(max(${column})), json_group_array(${column}) FROM ${table} WHERE ${condition}`,
    `SELECT b FROM ${table} WHERE ${condition} AND json_array(${column}) = '[1]'`,
    `SELECT json_array(${column}) FROM one LEFT JOIN ${table} ON ${condition}`,
  ]),
};

const untrue = {
  name: 'conditions that a row with NULL cannot pass',
  setup: [
    'CREATE TABLE t(a, b)',
    'CREATE INDEX tj ON t(b) WHERE a IS NOT NULL',
    'INSERT INTO t VALUES (1, 2), (2, 2), (NULL, 2), (3, 0)',
  ],
  statements: [
    '0', '-0', '+0', '- -0', '0x0', '-1', 'NULL', '-NULL', '0.0', '-0.0', "'0'", 'FALSE', '(0)', 'b',
  ].flatMap((value) => [
    `SELECT * FROM t WHERE iif(a > 1, b, ${value}) AND b = 2`,
    `SELECT * FROM t WHERE CASE WHEN a > 1 THEN b ELSE ${value} END AND b = 2`,
  ]),
};

const rowidsBehindKeys = {
  name: 'orders by the rowid behind a unique key',
  setup: [
    'CREATE TABLE t(a, b, c, PRIMARY KEY(a, b))',
    'CREATE TABLE u(a, b, c, UNIQUE(a, b))',
    'CREATE TABLE v(a, b, c, PRIMARY KEY(a, b)) WITHOUT ROWID',
    ...['t', 'u', 'v'].map((name) => `INSERT INTO ${name} VALUES (1, 2, 3), (1, 3, 2), (2, 2, 1)`),
    'INSERT INTO t VALUES (NULL, 2, 4), (NULL, 2, 5)',
  ],
  statements: [
    ...['t', 'u'].flatMap((name) => nullsAndDirections.flatMap((order) => [
      `SELECT * FROM ${name} WHERE a IS 1 AND b = 2 ORDER BY rowid${order}`,
      `SELECT * FROM ${name} WHERE a = 1 AND b = 2 ORDER BY rowid${order}`,
      `SELECT * FROM ${name} WHERE a IS NULL AND b = 2 ORDER BY rowid${order}`,
      `SELECT * FROM ${name} WHERE a = 1 ORDER BY b, rowid${order}`,
    ])),
    ...nullsAndDirections.map((order) => `SELECT * FROM v WHERE a IS 1 ORDER BY b${order}`),
  ],
};

// Of a condition SQLite tests the operands, so it does not find the condition itself in an entry. Behind a mark it
// takes the value of the condition, which it finds. default_expr in sqlite3ExprIfTrue in expr.c.
const testedConditions = [
  'b > 1', 'b IS NULL', 'b IN (1, 3)', 'b BETWEEN 1 AND 2', 'NOT b', 'b AND c', '(b, c) > (1, 2)',
];

const markedConditions = {
  name: 'a condition behind a mark in an index',
  setup: [
    'CREATE TABLE t(a, b, c)',
    ...testedConditions.map((condition, i) => `CREATE INDEX t${i} ON t(a, (${condition}))`),
    'INSERT INTO t VALUES (1, 1, 1), (2, 2, 0), (3, NULL, 3), (4, 0, 4), (5, 3, NULL)',
  ],
  statements: testedConditions.flatMap((condition, i) => [
    `(${condition})`, `likely(${condition})`, `NOT (${condition})`, `NOT likely(${condition})`,
    `NOT unlikely(likely(${condition}))`, `NOT (${condition}) COLLATE nocase`, `likely(${condition}) IS NOT TRUE`,
    `NOT likely(NOT (${condition}))`, `a > 1 AND NOT likely(${condition})`, `NOT likely(${condition}) OR a = 2`,
    `iif(likely(${condition}), 0, 1)`, `CASE WHEN likely(${condition}) THEN 0 ELSE 1 END`,
  ].flatMap((where) => [
    `SELECT a FROM t INDEXED BY t${i} WHERE ${where}`,
    `SELECT a FROM t INDEXED BY t${i} GROUP BY a HAVING ${where}`,
  ])),
};

const topics = [
  rowids, indexed, ranges, orders, coverings, expressions, marks, keyed, ...statistics, impossible, failing,
  nestedFilters, simplified, rowsInEntries, comparedRows, subtypes, fixedSubtypes, untrue, rowidsBehindKeys,
  markedConditions, hexadecimalWidths,
];

export const plannerOneTableCases = createPlannerCases(topics);
