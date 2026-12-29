// Tables for the queries that sqlite3 rewrites. Their columns hold the same values as numbers and as texts, with and
// without an affinity, so that a condition which goes to another place, or a value which takes that of a column, shows
// where it compares in another way there.
export const rewrittenTables = [
  'CREATE TABLE t1(a INT, b TEXT, c, d REAL, e BLOB)',
  'CREATE INDEX t1b ON t1(b)',
  'CREATE INDEX t1a ON t1(a)',
  'CREATE INDEX t1x ON t1(a + c, b)',
  'CREATE TABLE t2(x INT, y TEXT, z, w TEXT COLLATE NOCASE)',
  'CREATE INDEX t2x ON t2(x)',
  'CREATE INDEX t2y ON t2(y, x)',
  'CREATE INDEX t2z ON t2(z)',
  'CREATE TABLE t3(p INTEGER PRIMARY KEY, q INT, r)',
  'CREATE INDEX t3q ON t3(q, r)',
  'CREATE TABLE t4(k TEXT PRIMARY KEY, v) WITHOUT ROWID',
  `INSERT INTO t1 VALUES (123, '0123', 10.0, 5, '10'), (39, '39', 39, 39.0, x'3339'), (1, '1', 1, 1, 1),
    (5, '5', '5', 5, 5), (NULL, NULL, NULL, NULL, NULL), (5, 'a', '5.0', 5, 'x'), (6, 'b', 7, 1, 2)`,
  `INSERT INTO t2 VALUES (123, '123', 10, 'A'), (39, '39', 39, 'a'), (5, '5', '5', 'a'), (5, '05', 5, 'B'),
    (1, '1', 1.0, '1'), (6, 'x', 7, 'X')`,
  "INSERT INTO t3 VALUES (1, 1, 1), (5, 5, 5), (39, 39, 39), (123, 10, '10'), (6, 5, '5')",
  "INSERT INTO t4 VALUES ('5', 5), ('39', 39), ('q', NULL)",
];
