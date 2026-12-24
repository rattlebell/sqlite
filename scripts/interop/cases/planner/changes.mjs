import { createPlannerCases } from '../../planner/sessions.mjs';

// INSERT, UPDATE, and DELETE over one table, on both sides, with the rows of the table behind each change. NOT INDEXED
// stands where sqlite3 would go over an index, since the choice of one is not planned yet.

const clauses = ['', ' OR ABORT', ' OR ROLLBACK', ' OR FAIL', ' OR IGNORE', ' OR REPLACE'];

// A table with what fills it, the columns of an INSERT, sound rows, and rows that break one or two constraints each,
// by the name of what they break. base holds the same rows, so that each statement finds the table as the one before.
const shapes = {
  rowid: {
    creation: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c NOT NULL DEFAULT 7, d CHECK (d > 0), e TEXT COLLATE NOCASE,
        CONSTRAINT "e is short" CHECK (length(e) < 5), UNIQUE (d, e))`,
      'CREATE INDEX ordered ON t(e DESC, c)',
      'CREATE UNIQUE INDEX computed ON t(b + c)',
      'CREATE UNIQUE INDEX partial ON t(e) WHERE c > 5',
    ],
    columns: 'a, b, c, d, e',
    filling: ["(1, 10, 1, 1, 'x')", "(2, 20, 2, 2, 'y')", "(3, NULL, 3, 3, NULL)", "(9, 90, 9, 9, 'z')"],
    sound: ["(4, 40, 4, 4, 'v')", "(NULL, 50.0, 5, 5, 'w')"],
    broken: {
      rowid: "(2, 60, 6, 6, 'u')",
      'a unique column': "(5, 20, 6, 6, 'u')",
      'a unique column by a real': "(5, 20.0, 6, 6, 'u')",
      'a unique pair': "(5, 60, 5, 2, 'Y')",
      'a unique expression': "(5, 60, 39, 6, 'u')",
      'a partial index': "(5, 60, 6, 6, 'Z')",
      'NOT NULL': "(5, 60, NULL, 6, 'u')",
      'a CHECK': "(5, 60, 6, -1, 'u')",
      'a named CHECK': "(5, 60, 6, 6, 'uuuuu')",
      'the type of the rowid': "('x', 60, 6, 6, 'u')",
      'the rowid and a unique column': "(1, 20, 6, 6, 'u')",
      'the rowid and a pair of the same row': "(2, 60, 5, 2, 'y')",
      'three rows': "(1, 20, 6, 9, 'z')",
      'NOT NULL and a CHECK': "(5, 60, NULL, -1, 'u')",
      'NOT NULL and the rowid': "(1, 60, NULL, 6, 'u')",
      'a CHECK and a unique column': "(5, 20, 6, 0, 'u')",
      'a CHECK and the rowid': "(1, 60, 6, 0, 'u')",
    },
  },
  'without rowid': {
    creation: [
      `CREATE TABLE t(a TEXT COLLATE NOCASE, b INT, c NOT NULL DEFAULT 'q', d CHECK (d <> 0), e REAL UNIQUE,
        PRIMARY KEY (b DESC, a)) WITHOUT ROWID`,
      'CREATE UNIQUE INDEX other ON t(d, a)',
      'CREATE INDEX plain ON t(c COLLATE NOCASE DESC)',
    ],
    columns: 'a, b, c, d, e',
    filling: ["('x', 1, 'p', 1, 1)", "('y', 1, 'q', 2, 2.5)", "('x', 2, 'r', 3, NULL)"],
    sound: ["('z', 1, 'P', 4, 4)", "('z', '3', 's', 5, NULL)"],
    broken: {
      'the key': "('X', 1.0, 'n', 6, 6)",
      'a unique column': "('w', 6, 'n', 6, '1')",
      'a unique pair': "('Y', 6, 'n', 2, 6)",
      'a key that is NULL': "(NULL, 6, 'n', 6, 6)",
      'NOT NULL': "('w', 6, NULL, 6, 6)",
      'a CHECK': "('w', 6, 'n', 0, 6)",
      'the key and a unique column': "('x', 1, 'n', 6, 2.5)",
      'the key and a CHECK': "('x', 1, 'n', 0, 6)",
    },
  },
  'a key alone': {
    creation: ['CREATE TABLE t(a, b, PRIMARY KEY (a)) WITHOUT ROWID'],
    columns: 'a, b',
    filling: ["(1, 'x')", "('1', 'y')", "(x'31', 'z')"],
    sound: ['(2, 2)', '(3, 3)'],
    broken: { 'the key': "(1.0, 'n')", 'a key that is NULL': "(NULL, 'n')" },
  },
  strict: {
    creation: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, b INT NOT NULL, c TEXT UNIQUE, d REAL, e ANY, f BLOB,
        g ANY AS (b || c), h INT AS (b * 2) STORED, CHECK (h <> 14)) STRICT`,
      'CREATE INDEX generated ON t(g, h)',
    ],
    columns: 'a, b, c, d, e, f',
    filling: ["(1, 1, 'x', 1, '1', x'31')", '(2, 2, NULL, 2.5, 2, NULL)'],
    sound: ["(3, '3', 3, '3', '3', NULL)", '(4, 4.0, 4, 4, 4.0, NULL)'],
    broken: {
      INT: "(5, 'x', 'n', 5, 5, NULL)",
      'INT by a real': "(5, 5.5, 'n', 5, 5, NULL)",
      TEXT: "(5, 5, x'35', 5, 5, NULL)",
      REAL: "(5, 5, 'n', 'x', 5, NULL)",
      BLOB: "(5, 5, 'n', 5, 5, 5)",
      'two types': "(5, 5, x'35', 'x', 5, NULL)",
      'NOT NULL and a type': "(5, NULL, 'n', 'x', 5, NULL)",
      'a unique column and a type': "(5, 5, 'x', 'x', 5, NULL)",
      'a CHECK': "(5, 7, 'n', 5, 5, NULL)",
      'the rowid and a type': "(1, 5, 'n', 'x', 5, NULL)",
      'the rowid': "(1, 5, 'n', 5, 5, NULL)",
    },
  },
  generated: {
    creation: [
      `CREATE TABLE t(a, b AS (c + 1) UNIQUE, c AS (a * 2) STORED NOT NULL, d REAL AS (c) CHECK (d < 100),
        e DEFAULT 5)`,
      'CREATE INDEX computed ON t(d, b || e)',
    ],
    columns: 'a, e',
    filling: ['(1, 1)', '(2, 2)', '(3.5, 3)'],
    sound: ['(4, 4)', "('5', NULL)"],
    broken: { 'a unique column': '(1.0, 6)', 'NOT NULL': '(NULL, 6)', 'a CHECK': '(50, 6)' },
  },
  'clauses of its own': {
    creation: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY ON CONFLICT REPLACE, b UNIQUE ON CONFLICT IGNORE,
        c UNIQUE ON CONFLICT REPLACE, d NOT NULL ON CONFLICT REPLACE DEFAULT 4, e NOT NULL ON CONFLICT IGNORE, f UNIQUE ON CONFLICT FAIL,
        g NOT NULL ON CONFLICT REPLACE DEFAULT NULL, h NOT NULL ON CONFLICT REPLACE, i AS (d + 1) NOT NULL,
        CHECK (d <> 0))`,
    ],
    columns: 'a, b, c, d, e, f, g, h',
    filling: ['(1, 1, 1, 1, 1, 1, 1, 1)', '(2, 2, 2, 2, 2, 2, 2, 2)', '(3, 3, 3, 3, 3, 3, 3, 3)'],
    sound: ['(4, 4, 4, 4, 4, 4, 4, 4)', '(NULL, 5, 5, 5, 5, 5, 5, 5)'],
    broken: {
      REPLACE: '(6, 6, 1, 6, 6, 6, 6, 6)',
      IGNORE: '(6, 1, 6, 6, 6, 6, 6, 6)',
      FAIL: '(6, 6, 6, 6, 6, 1, 6, 6)',
      'the rowid': '(1, 6, 6, 6, 6, 6, 6, 6)',
      'the rowid and IGNORE': '(1, 2, 6, 6, 6, 6, 6, 6)',
      'the rowid and FAIL': '(1, 6, 6, 6, 6, 2, 6, 6)',
      'the rowid and REPLACE': '(1, 6, 2, 6, 6, 6, 6, 6)',
      'REPLACE and FAIL': '(6, 6, 1, 6, 6, 2, 6, 6)',
      'NOT NULL with a DEFAULT': '(6, 6, 6, NULL, 6, 6, 6, 6)',
      'NOT NULL with IGNORE': '(6, 6, 6, 6, NULL, 6, 6, 6)',
      'NOT NULL with a DEFAULT that is NULL': '(6, 6, 6, 6, 6, 6, NULL, 6)',
      'NOT NULL without a DEFAULT': '(6, 6, 6, 6, 6, 6, 6, NULL)',
      'a CHECK': '(6, 6, 6, 0, 6, 6, 6, 6)',
    },
  },
};

const setUp = ({ creation, columns, filling }) =>
{
  return [
    ...creation,
    `INSERT INTO t(${columns}) VALUES ${filling.join(', ')}`,
    `CREATE TABLE base AS SELECT ${columns} FROM t`,
  ];
};

const restore = ({ columns }) =>
{
  return ['DELETE FROM t', `INSERT INTO t(${columns}) SELECT * FROM base`];
};

// Each broken row alone, and behind a sound one and before another, under each clause.
const buildConflicts = (shape) =>
{
  const { columns, sound: [before, after], broken } = shape;

  return clauses.flatMap((clause) => Object.values(broken).flatMap((row) => [
    ...restore(shape),
    `INSERT${clause} INTO t(${columns}) VALUES ${row}`,
    ...restore(shape),
    `INSERT${clause} INTO t(${columns}) VALUES ${[before, row, after].join(', ')}`,
  ]));
};

// The rows of each table in a transaction, which a failure ends under ROLLBACK alone.
const buildTransactions = (shape) =>
{
  const { columns, sound: [before, after], broken } = shape;

  return clauses.flatMap((clause) => [
    ...restore(shape),
    'BEGIN',
    `INSERT INTO t(${columns}) VALUES ${after}`,
    `INSERT${clause} INTO t(${columns}) VALUES ${before}, ${Object.values(broken)[0]}`,
    'COMMIT',
  ]);
};

const updates = {
  rowid: [
    'a = a + 1', 'a = a - 1', 'a = -a', 'a = 3', 'a = NULL', "a = 'x'", 'a = 2.0', 'a = a', 'rowid = a + 10, b = a',
    'b = b + 1', 'b = 10', 'b = b * 1.0', 'b = NULL', 'c = c + 1', 'c = NULL', 'c = 1', 'c = 39 - b', 'd = d + 1',
    'd = -1', 'd = 9', "e = 'Z'", 'e = upper(e)', 'e = e || e || e || e || e', 'b = a, a = b', 'b = 1, b = a + 100',
    "c = 6, e = 'z'", "d = 2, e = 'y'", 'a = 9, b = 20', "b = 'x' || a, c = 'y' || a", 'b = c, c = b', 'c = 10 - c',
  ],
  'without rowid': [
    "a = 'q' || a", 'b = b + 1', 'b = 1', "a = upper(a)", "a = 'X'", 'a = NULL', 'b = -b, a = a', "c = 'n'", 'c = NULL',
    'c = upper(c)', 'd = d + 1', 'd = 0', 'd = 1', 'e = d', 'e = 1', 'e = NULL', "e = '7'", "a = 'x', d = 1",
    'b = d, d = b',
  ],
  'a key alone': ['a = b', 'a = 1', "a = a || ''", 'b = a', 'a = a, b = 5', 'b = 1, b = 2', 'a = NULL'],
  strict: [
    'a = a + 1', 'b = b + 1', "b = 'x'", 'b = 7', 'c = b', "c = 'x'", "c = x'00'", 'd = b', "d = '1.5'", "d = 'x'",
    'e = d', 'f = c', "f = x'00'", 'b = 8, c = NULL', 'b = b * 1.0',
  ],
  generated: ['a = a + 1', 'a = 1', 'a = NULL', 'a = 50', 'a = e, e = a', 'e = a', 'e = NULL', 'rowid = rowid + 1'],
  'clauses of its own': [
    'a = a + 1', 'a = 1', 'b = b + 1', 'b = 1', 'c = c + 1', 'c = 1', 'd = NULL', 'd = 0', 'e = NULL', 'f = 1', 'g = NULL',
    'h = NULL', 'a = a + 1, b = b + 1', 'a = a + 1, f = f + 1', 'a = a - 1, c = c + 1', 'b = 2, c = 2',
  ],
};

// A bare name of the rowid could be looked up by its range.
const filters = {
  rowid: '+a > 1',
  'without rowid': '+b = 1',
  'a key alone': "b <> 'y'",
  strict: 'b > 1',
  generated: 'e < 3',
};

const buildUpdates = (shape, name) =>
{
  const filter = filters[name] ?? 'e > 1';

  return clauses.flatMap((clause) => updates[name].flatMap((assignment) => [
    ...restore(shape),
    `UPDATE${clause} t NOT INDEXED SET ${assignment}`,
    ...restore(shape),
    `UPDATE${clause} t NOT INDEXED SET ${assignment} WHERE ${filter}`,
  ]));
};

const shapeTopics = Object.entries(shapes).flatMap(([name, shape]) => [
  { name: `conflicts of an INSERT, ${name}`, setup: setUp(shape), statements: buildConflicts(shape) },
  { name: `conflicts in a transaction, ${name}`, setup: setUp(shape), statements: buildTransactions(shape) },
  { name: `UPDATE, ${name}`, setup: setUp(shape), statements: buildUpdates(shape, name) },
]);

const manyRows = 'WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < 3000)';

const topics = [
  ...shapeTopics,
  {
    name: 'values of an INSERT',
    setup: [
      "CREATE TABLE t(a INTEGER PRIMARY KEY, b INT DEFAULT (abs(-3)), c TEXT DEFAULT 'k', d REAL DEFAULT 4, e BLOB)",
      'CREATE TABLE keyless(a, b)',
      'CREATE TABLE generated(a DEFAULT 1, b AS (a + 1), c AS (a || b) STORED, d DEFAULT CURRENT_TIMESTAMP)',
    ],
    tables: ['t', 'keyless', 'generated'],
    columns: 'rowid, *',
    // The clock differs between both sides.
    shown: { generated: 'rowid, a, b, c, d IS NOT NULL' },
    statements: [
      'INSERT INTO t DEFAULT VALUES',
      'INSERT INTO t VALUES (NULL, NULL, NULL, NULL, NULL)',
      "INSERT INTO t VALUES (7, '7', 7, 7, 7)",
      "INSERT INTO t VALUES ('8', 8.0, 8.0, '8', '8')",
      "INSERT INTO t VALUES (9.0, 'x', x'00', 'x', 1.0)",
      'INSERT INTO t(b) VALUES (1), (2), (3)',
      'INSERT INTO t(e, a) VALUES (1, -5)',
      'INSERT INTO t(rowid, b) VALUES (20, 1)',
      'INSERT INTO t(rowid, a, b) VALUES (21, 22, 1)',
      'INSERT INTO t(a, rowid, b) VALUES (31, 32, 1)',
      'INSERT INTO t(b, b) VALUES (1, 2)',
      'INSERT INTO t(_rowid_) VALUES (NULL)',
      'INSERT INTO t VALUES (1)',
      'INSERT INTO t(a) VALUES (1, 2)',
      'INSERT INTO t(z) VALUES (1)',
      'INSERT INTO t(a) VALUES (abs(-40))',
      'INSERT INTO t(a) VALUES (?)',
      "INSERT INTO t(a) VALUES ('1x')",
      'INSERT INTO t(a) VALUES (1.5)',
      "INSERT INTO t(a) VALUES (x'31')",
      'INSERT INTO t(a) VALUES (1e300)',
      'INSERT INTO t(d) VALUES (9007199254740993), (1e15), (140737488355327), (140737488355329), (-0.0)',
      'INSERT INTO t(b) VALUES (9223372036854775808), (1e18), (0.1)',
      'INSERT INTO t(b) VALUES (random() * 0)',
      // The next rowid that the table chooses would be a random one.
      'INSERT INTO t(a) VALUES (9223372036854775807)',
      'DELETE FROM t WHERE a = 9223372036854775807',
      'INSERT INTO keyless VALUES (1, 2)',
      'INSERT INTO keyless(oid, b) VALUES (NULL, 1), (5, 2), (NULL, 3)',
      'INSERT INTO keyless(rowid) VALUES (5)',
      'INSERT OR REPLACE INTO keyless(rowid) VALUES (5)',
      'INSERT INTO keyless DEFAULT VALUES',
      'INSERT INTO generated DEFAULT VALUES',
      'INSERT INTO generated VALUES (1, 2)',
      'INSERT INTO generated(a) VALUES (3), (NULL)',
      'INSERT INTO generated(b) VALUES (3)',
    ],
  },
  {
    name: 'the first fault of an INSERT',
    setup: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, b NOT NULL DEFAULT (abs(-9223372036854775807 - 1)), c UNIQUE,
        CHECK (abs(c) < 10), CHECK (c <> 3))`,
      'INSERT INTO t VALUES (1, 1, 1)',
    ],
    statements: [
      'INSERT INTO t(c) VALUES (2)',
      'INSERT INTO t VALUES (1, NULL, 20)',
      'INSERT INTO t VALUES (1, 2, 20)',
      'INSERT INTO t VALUES (1, 2, 3)',
      'INSERT INTO t VALUES (1, 2, 1)',
      "INSERT INTO t VALUES ('x', NULL, 20)",
      "INSERT INTO t VALUES ('x', abs(-9223372036854775808), 1)",
      'INSERT INTO t VALUES (2, 2, -9223372036854775808)',
      "INSERT INTO t VALUES ('x', json('['), 1)",
      "INSERT INTO t VALUES (abs(-9223372036854775808), json('['), 1)",
      "INSERT INTO t VALUES (json('['), abs(-9223372036854775808), 1)",
      "INSERT INTO t VALUES (2, 2, 2), (3, abs(-9223372036854775808), 3)",
      'INSERT INTO t VALUES (2, 2, 2), (2, 2, 3), (4, 2, -9223372036854775808)',
      'INSERT OR IGNORE INTO t VALUES (2, 2, 2), (2, 2, 3), (4, 2, -9223372036854775808)',
      'INSERT OR REPLACE INTO t VALUES (5, NULL, 5)',
      'UPDATE t SET b = NULL, c = 20',
      'UPDATE t SET a = NULL, b = abs(-9223372036854775808)',
      'UPDATE t SET b = abs(-9223372036854775808), a = NULL',
      'UPDATE t SET c = -9223372036854775808',
      'UPDATE t SET b = abs(-9223372036854775808) WHERE 0',
      'UPDATE t SET b = 1 WHERE abs(-9223372036854775808)',
      'UPDATE t SET b = 1 WHERE abs(b - 9223372036854775807 - 2) AND +rowid IS NULL',
      'UPDATE t SET b = 1 WHERE abs(b - 9223372036854775807 - 2) AND b COLLATE nocase IS NULL',
      'DELETE FROM t WHERE abs(b - 9223372036854775807 - 2) AND -b IS NULL',
      'DELETE FROM t WHERE abs(b - 9223372036854775807 - 2) AND +c IS NULL',
      'UPDATE OR REPLACE t SET b = NULL',
    ],
  },
  {
    // Whether a row can be replaced decides if every row is found before the first one changes.
    name: 'the first fault under a constraint with REPLACE',
    setup: [
      'CREATE TABLE keyed(a PRIMARY KEY ON CONFLICT REPLACE, b) WITHOUT ROWID',
      'CREATE TABLE indexed(a INTEGER PRIMARY KEY, b UNIQUE ON CONFLICT REPLACE, c)',
      'CREATE TABLE filled(a, b NOT NULL ON CONFLICT REPLACE DEFAULT 1)',
      'INSERT INTO keyed VALUES (1, 1), (2, -9223372036854775808)',
      'INSERT INTO indexed SELECT a, b, a FROM keyed',
      'INSERT INTO filled SELECT * FROM keyed',
    ],
    tables: ['keyed', 'indexed', 'filled'],
    statements: [
      "UPDATE keyed SET b = json('[') WHERE abs(b)",
      "UPDATE keyed SET a = json('[') WHERE abs(b)",
      "UPDATE OR ABORT keyed SET b = json('[') WHERE abs(b)",
      "UPDATE OR REPLACE keyed SET b = json('[') WHERE abs(b)",
      "UPDATE indexed NOT INDEXED SET b = json('[') WHERE abs(b)",
      "UPDATE indexed NOT INDEXED SET c = json('[') WHERE abs(b)",
      "UPDATE OR FAIL indexed NOT INDEXED SET b = json('[') WHERE abs(b)",
      "UPDATE filled SET b = json('[') WHERE abs(b)",
    ],
  },
  {
    // One side of each OR has a fault and stands beside a NULL test that no row fulfils.
    name: 'NULL tests below an OR',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c NOT NULL, d TEXT, e AS (b + 1))',
      'CREATE INDEX i ON t(abs(b))',
      "INSERT INTO t VALUES (1, 1, 1, 'x')",
    ],
    statements: [
      '(FAULT AND c IS NULL) OR b = 99',
      '(FAULT AND c COLLATE nocase IS NULL) OR b = 99',
      "(FAULT AND c IS NULL) OR b = 'x' COLLATE nocase",
      '(FAULT AND rowid IS NULL) OR b = 99',
      '(FAULT AND -a IS NULL) OR b = 99',
      '(FAULT AND 1 IS NULL) OR b = 99',
      "(FAULT AND -'x' COLLATE nocase IS NULL) OR b = 99",
      '(FAULT AND true IS NULL) OR b = 99',
      '(FAULT AND NULL IS NULL) OR b = 99',
      '(FAULT AND likely(c IS NULL)) OR b = 99',
      'likely((FAULT AND c IS NULL)) OR b = 99',
      '(FAULT AND (c IS NULL OR 0)) OR b = 99',
      '(FAULT AND (likely(c IS NULL) OR 0)) OR b = 99',
      '(FAULT AND (c IS NULL OR a IS NULL)) OR b = 99',
      'b AND ((FAULT AND c IS NULL) OR b = 99)',
      '(b = 1 AND (b = 99 OR (FAULT AND c IS NULL))) OR b = 99',
      '(b = 1 AND (abs(c) = 99 OR (FAULT AND c IS NULL))) OR b = 99',
      ...[
        '99 = b', 'e = 99', 'rowid = 99', 'abs(b) = 99', 'abs(c) = 99', 'b + 1 = 99', 'b <> 1', 'b IS NOT 1', 'b IS 99',
        'b > 1', 'b IS NULL', 'c IS NULL', '(NULL AND b IS NOT NULL)', '(NULL AND a IS NOT NULL)', 'b IN (5, 6)',
        '5 IN (6, b)', 'b NOT IN (1, 6)', 'b BETWEEN 5 AND 6', '5 BETWEEN 6 AND b', 'b NOT BETWEEN 0 AND 6',
        '(5, c) = (6, 6)', '(b, c) > (5, 6)', '(5, c) > (6, 6)', '(b = 5 AND b + 1)', "d LIKE '%y'",
      ].map((side) => `${side} OR (FAULT AND c IS NULL)`),
    ].flatMap((filter) =>
    {
      const condition = filter.replaceAll('FAULT', 'abs(-9223372036854775807 - b)');

      return ["UPDATE t NOT INDEXED SET d = d || 'x'", 'DELETE FROM t NOT INDEXED']
        .map((change) => `${change} WHERE ${condition}`);
    }),
  },
  {
    name: 'the rows of a query',
    setup: [
      "CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c DEFAULT 'k')",
      "INSERT INTO t VALUES (1, 1, 'x'), (2, 2, 'y'), (5, 5, 'z')",
      'CREATE TABLE other(p, q REAL, r TEXT)',
      "INSERT INTO other VALUES (10, 10, 'a'), (NULL, 11, 'b'), ('12', 12, 'c'), (1, 13, 'd')",
      'CREATE TABLE keyed(x, y, PRIMARY KEY (x)) WITHOUT ROWID',
    ],
    tables: ['t', 'other', 'keyed'],
    statements: [
      'INSERT INTO t(b) SELECT b + 10 FROM t NOT INDEXED',
      'INSERT INTO t SELECT a + 100, b + 100, c FROM t WHERE +a < 3',
      'INSERT INTO t(c) SELECT c FROM t NOT INDEXED ORDER BY b DESC LIMIT 2',
      'INSERT INTO t(b, c) SELECT q, r FROM other WHERE r > ?',
      'INSERT INTO t(b, c) SELECT q, r FROM other',
      'INSERT INTO t(a, b) SELECT p, q + 50 FROM other',
      'INSERT OR IGNORE INTO t(a, b) SELECT p, q + 50 FROM other',
      'INSERT OR REPLACE INTO t(a, b) SELECT p, q FROM other ORDER BY r DESC',
      'INSERT OR FAIL INTO t(a, b) SELECT p + 1000, q + 500 * (r = ?) FROM other WHERE p IS NOT NULL',
      'INSERT INTO t(a) SELECT 1 WHERE 0',
      'INSERT INTO t(a) SELECT 77',
      'INSERT INTO t SELECT * FROM other',
      'INSERT INTO t(a, b) SELECT * FROM other',
      'INSERT INTO other SELECT * FROM other',
      'INSERT INTO other SELECT * FROM t',
      'INSERT INTO other(r, p) SELECT rowid, r FROM other LIMIT 3 OFFSET 1',
      'INSERT INTO other SELECT p, q, r FROM other ORDER BY q LIMIT 2',
      'INSERT INTO keyed SELECT a, b FROM t NOT INDEXED',
      'INSERT INTO keyed SELECT -x, y FROM keyed',
      'INSERT OR REPLACE INTO keyed SELECT 0 - x, y FROM keyed WHERE +x > 0',
      "INSERT INTO keyed VALUES (1000, 'a'), (1001, abs(-1)), (1002, ?)",
      'INSERT INTO other(p) VALUES (random() * 0), (2)',
    ],
  },
  {
    name: 'the copy of a table',
    setup: [
      "CREATE TABLE t(a INTEGER PRIMARY KEY, b TEXT, c REAL)",
      "CREATE TABLE same(k INTEGER PRIMARY KEY, l TEXT, m REAL)",
      "INSERT INTO same VALUES (3, 'c', 3), (7, 'g', 7.5)",
      'CREATE TABLE plain(a, b)',
      'CREATE TABLE plain2(a, b)',
      "INSERT INTO plain2(rowid, a, b) VALUES (4, 1, 'x'), (9, 2, 'y'), (10, 1, NULL)",
      'CREATE TABLE unique1(a, b UNIQUE)',
      'CREATE TABLE unique2(a, b UNIQUE)',
      "INSERT INTO unique2(rowid, a, b) VALUES (4, 1, 'x'), (9, 2, 'y'), (10, 1, NULL)",
      'CREATE TABLE indexed1(a, b)',
      'CREATE INDEX i1 ON indexed1(a DESC)',
      'CREATE TABLE indexed2(a, b)',
      'CREATE INDEX i2 ON indexed2(a DESC)',
      'CREATE INDEX i3 ON indexed2(b)',
      "INSERT INTO indexed2(rowid, a, b) VALUES (4, 1, 'x'), (9, 2, 'y'), (10, 1, NULL)",
      'CREATE TABLE keyed1(a, b, PRIMARY KEY (b, a)) WITHOUT ROWID',
      'CREATE TABLE keyed2(a, b, PRIMARY KEY (b, a)) WITHOUT ROWID',
      "INSERT INTO keyed2 VALUES (1, 'x'), (2, 'y')",
      'CREATE TABLE numbered1(a INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      'CREATE TABLE numbered2(a INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      "INSERT INTO numbered2 VALUES (5, 'x'), (70, 'y')",
      'DELETE FROM numbered2 WHERE a = 70',
    ],
    tables: ['t', 'keyed1', 'numbered1', 'sqlite_sequence'],
    columns: '*',
    statements: [
      ...['t:same', 'plain:plain2', 'unique1:unique2', 'indexed1:indexed2', 'keyed1:keyed2', 'numbered1:numbered2']
        .map((pair) => pair.split(':'))
        .flatMap(([target, source]) => clauses.flatMap((clause) => [
          `DELETE FROM ${target}`,
          `INSERT${clause} INTO ${target} SELECT * FROM ${source}`,
          `INSERT${clause} INTO ${target} SELECT * FROM ${source}`,
          ...(target.startsWith('keyed') ? [] : [`SELECT rowid, * FROM ${target}`]),
          `DELETE FROM ${target}`,
          `INSERT${clause} INTO ${target} SELECT * FROM ${source} WHERE 1`,
          `INSERT${clause} INTO ${target}(a, b) SELECT * FROM ${source}`,
          ...(target.startsWith('keyed') ? [] : [`SELECT rowid, * FROM ${target}`]),
        ])),
      'INSERT INTO t SELECT * FROM t',
      'INSERT INTO plain SELECT * FROM plain',
      'SELECT rowid, * FROM plain',
      'DELETE FROM same',
      'INSERT INTO t SELECT * FROM same',
    ],
  },
  {
    name: 'AUTOINCREMENT',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      'CREATE TABLE u(b UNIQUE, a INTEGER PRIMARY KEY AUTOINCREMENT)',
    ],
    tables: ['t', 'u', 'sqlite_sequence'],
    columns: 'rowid, *',
    statements: [
      'INSERT INTO t(b) SELECT 1 WHERE 0',
      'INSERT INTO t(b) VALUES (1), (2)',
      'INSERT INTO t VALUES (10, 3)',
      'DELETE FROM t',
      'INSERT INTO t(b) VALUES (4)',
      'INSERT INTO t VALUES (5, 5)',
      'INSERT INTO t VALUES (-5, 5), (NULL, 6)',
      'INSERT INTO t VALUES (50, 5), (NULL, 6), (50, 7)',
      'INSERT OR FAIL INTO t VALUES (50, 5), (NULL, 6), (50, 7)',
      'INSERT OR IGNORE INTO t VALUES (60, 5), (NULL, 6), (60, 7)',
      'INSERT INTO u(b) VALUES (1), (2)',
      'INSERT OR IGNORE INTO u(b) VALUES (1), (3), (2), (4)',
      'INSERT OR REPLACE INTO u(b) VALUES (1), (2)',
      'INSERT INTO u(b) SELECT b + 10 FROM u',
      'UPDATE t SET a = 1000 WHERE a = 5',
      'INSERT INTO t(b) VALUES (8)',
      "UPDATE sqlite_sequence SET seq = 200 WHERE name = 't'",
      'INSERT INTO t(b) VALUES (9)',
      "UPDATE sqlite_sequence SET seq = 'x' WHERE name = 't'",
      'INSERT INTO t(b) VALUES (10)',
      "UPDATE sqlite_sequence SET seq = '3000' WHERE name = 't'",
      'INSERT INTO t(b) VALUES (10)',
      'DELETE FROM sqlite_sequence',
      'INSERT INTO t(b) VALUES (11)',
      'INSERT INTO t VALUES (9223372036854775807, 12)',
      'INSERT INTO t(b) VALUES (13)',
      'DELETE FROM t',
      'INSERT INTO t(b) VALUES (13)',
      'INSERT INTO t(b) SELECT 1 WHERE 0',
    ],
  },
  {
    name: 'DELETE',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c, d AS (b || c))',
      'CREATE INDEX i ON t(b)',
      'CREATE INDEX j ON t(d) WHERE c > 5',
      'CREATE INDEX k ON t(abs(b), c DESC)',
      "INSERT INTO t VALUES (1, 1, 1), (2, 2, 9), (3, 'x', 7), (4, NULL, 6), (5, 2, 2), (6, 1, 8)",
      'CREATE TABLE keyed(x TEXT COLLATE NOCASE, y, z, PRIMARY KEY (y DESC, x)) WITHOUT ROWID',
      'CREATE UNIQUE INDEX l ON keyed(z)',
      "INSERT INTO keyed VALUES ('a', 1, 1), ('b', 1, 2), ('c', 2, NULL), ('d', 3, NULL)",
      'CREATE TABLE base AS SELECT a, b, c FROM t',
      'CREATE TABLE base2 AS SELECT * FROM keyed',
    ],
    tables: ['t', 'keyed'],
    statements: [
      'DELETE FROM t WHERE a = 3',
      'DELETE FROM t WHERE a = 3',
      'DELETE FROM t WHERE a = NULL',
      'DELETE FROM main.t AS q WHERE q.c > 7',
      'DELETE FROM t WHERE d IS NULL',
      'DELETE FROM t WHERE 0',
      'DELETE FROM t WHERE c = 1',
      'DELETE FROM t WHERE 1',
      'DELETE FROM t',
      'INSERT INTO t(a, b, c) SELECT * FROM base',
      'DELETE FROM t',
      'INSERT INTO t(a, b, c) SELECT * FROM base',
      'DELETE FROM t WHERE abs(-9223372036854775806 - c) > 0',
      'DELETE FROM t NOT INDEXED WHERE b = 2',
      'DELETE FROM t WHERE random() IS NOT NULL',
      'DELETE FROM keyed NOT INDEXED WHERE z = 2',
      'DELETE FROM keyed NOT INDEXED WHERE z IS NULL AND x = ?',
      "DELETE FROM keyed NOT INDEXED WHERE z IS NULL AND x = 'C'",
      'DELETE FROM keyed NOT INDEXED WHERE 1',
      'INSERT INTO keyed SELECT * FROM base2',
      'DELETE FROM keyed',
      'DELETE FROM missing',
      'DELETE FROM sqlite_schema',
      'BEGIN',
      'INSERT INTO keyed SELECT * FROM base2',
      'DELETE FROM keyed',
      'ROLLBACK',
    ],
  },
  {
    // The text of a real as large as the smallest integer stays a real, and would be an integer if converted twice. The
    // index then would hold another entry than its row has.
    name: 'values that a second conversion changes',
    setup: [
      'CREATE TABLE t(a INT, b REAL, c, CHECK (a IS NOT 3))',
      'CREATE INDEX plain ON t(a, b)',
      "CREATE INDEX computed ON t(typeof(a), a || 'x', b || 'x', b * 1.0)",
      'CREATE TABLE unchecked(a INT, b REAL, c)',
    ],
    tables: ['t', 'unchecked'],
    columns: 'rowid, *, typeof(a), typeof(b)',
    statements: ['t', 'unchecked'].flatMap((table) => [
      `INSERT INTO ${table} VALUES ('-9223372036854775808.0', '5', 1), ('-9223372036854775809', 5, 2), (-0.0, -0.0, 3)`,
      `UPDATE ${table} SET a = '-9223372036854775808.0' WHERE c = 3`,
      `UPDATE ${table} SET b = '-9223372036854775808.0', c = b`,
      `DELETE FROM ${table} WHERE c = 5`,
    ]),
  },
  {
    // SQLite computes a constant DEFAULT once, so that the second row converts what the first one left.
    name: 'a DEFAULT that every row converts again',
    setup: [
      "CREATE TABLE plain(a INT DEFAULT '-9223372036854775808.0', b)",
      "CREATE TABLE computed(a INT DEFAULT ('-9223372036854775808' || '.0'), b)",
      "CREATE TABLE called(a INT DEFAULT (lower('-9223372036854775808.0')), b)",
      'CREATE TABLE changing(a INT DEFAULT (random() * 0), b)',
      'CREATE INDEX i ON plain(a, b)',
      'CREATE TABLE source(x)',
      'INSERT INTO source VALUES (1), (2), (3)',
    ],
    tables: ['plain', 'computed', 'called', 'changing'],
    columns: 'rowid, *, typeof(a)',
    statements: ['plain', 'computed', 'called', 'changing'].flatMap((table) => [
      `INSERT INTO ${table}(b) VALUES (1)`,
      `INSERT INTO ${table}(b) VALUES (1), (2), (3)`,
      `INSERT INTO ${table}(b) SELECT x FROM source`,
      `INSERT INTO ${table}(b) SELECT b FROM ${table} NOT INDEXED`,
    ]),
  },
  {
    // The entry holds what the generated column was before the column in it became a number, and a change computes it
    // from the number. In `told` no key can be NULL, so SQLite looks for nothing but the key there and finds no entry.
    name: 'entries under another key',
    setup: [
      'CREATE TABLE misplaced(c INTEGER, f AS (typeof(c)))',
      'CREATE INDEX by_type ON misplaced(f)',
      `${manyRows} INSERT INTO misplaced SELECT iif(i % 3, i, '-9223372036854775809') FROM n WHERE i <= 600`,
      "CREATE TABLE twice(a INTEGER UNIQUE, b, c AS (a || 'x') UNIQUE)",
      'INSERT INTO twice(a, b) VALUES (1, 1)',
      "CREATE TABLE told(a INTEGER, b AS (a || 'x') NOT NULL UNIQUE)",
      "INSERT INTO told(a) VALUES (1), ('-9223372036854775809'), (3)",
    ],
    tables: ['misplaced', 'twice', 'told'],
    columns: 'rowid, *',
    statements: [
      'DELETE FROM misplaced WHERE rowid = 300',
      'DELETE FROM misplaced WHERE +rowid IN (3, 301, 1)',
      'UPDATE misplaced SET c = 5 WHERE +rowid > 590',
      'DELETE FROM misplaced WHERE rowid % 2',
      "UPDATE twice SET a = '-9223372036854775808.0'",
      'INSERT OR REPLACE INTO twice(a, b) SELECT a, b FROM twice NOT INDEXED',
      'DELETE FROM told WHERE a = 3',
      'DELETE FROM told WHERE a < 0',
      'UPDATE told SET a = 7',
      'PRAGMA writable_schema = ON',
      'DELETE FROM told WHERE a < 0',
      'UPDATE told SET a = 7',
      'PRAGMA writable_schema = OFF',
      'DELETE FROM told',
    ],
  },
  {
    name: 'savepoints with equal names',
    setup: ['CREATE TABLE t(a INTEGER PRIMARY KEY AUTOINCREMENT, b UNIQUE)', 'CREATE TABLE other(a, b)'],
    tables: ['t', 'other', 'sqlite_sequence'],
    columns: 'rowid, *',
    statements: [
      'BEGIN IMMEDIATE',
      'INSERT INTO t(b) VALUES (1)',
      'SAVEPOINT outer',
      'INSERT INTO t(b) VALUES (2)',
      'SAVEPOINT same',
      'INSERT INTO t(b) VALUES (3)',
      'SAVEPOINT same',
      'INSERT INTO other VALUES (4, 4)',
      'ROLLBACK TO SAME',
      'INSERT INTO t(b) VALUES (5)',
      'INSERT OR FAIL INTO t(b) VALUES (6), (5), (7)',
      'RELEASE same',
      'UPDATE t SET a = a + 10',
      'ROLLBACK TO same',
      'INSERT INTO t(b) VALUES (8)',
      'ROLLBACK TO outer',
      'RELEASE same',
      'INSERT INTO t(b) VALUES (9)',
      'RELEASE outer',
      'COMMIT',
    ],
  },
  {
    name: 'a savepoint is the transaction',
    setup: ['CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE)', 'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3)'],
    statements: [
      'SAVEPOINT whole',
      'INSERT INTO t VALUES (4, 4)',
      'SAVEPOINT inner',
      'DELETE FROM t NOT INDEXED WHERE b > 1',
      'ROLLBACK TO inner',
      'DELETE FROM t NOT INDEXED WHERE b > 3',
      'RELEASE whole',
      'COMMIT',
      'SAVEPOINT whole',
      'DELETE FROM t',
      'INSERT OR ROLLBACK INTO t VALUES (1, 1), (1, 2)',
      'RELEASE whole',
    ],
  },
  {
    name: 'many rows',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c UNIQUE)',
      `${manyRows} INSERT INTO t SELECT i, i % 10, 'text ' || (i * 7919 % 10007) FROM n`,
      'CREATE INDEX i ON t(b)',
      'CREATE TABLE keyed(b, a, c, PRIMARY KEY (c, a)) WITHOUT ROWID',
      'CREATE INDEX j ON keyed(b, a)',
    ],
    tables: ['t', 'keyed'],
    statements: [
      'INSERT INTO keyed SELECT b, a, c FROM t',
      'UPDATE t SET a = a + 1',
      'UPDATE t SET a = a - 1',
      'UPDATE t SET a = a + 5000',
      'UPDATE t SET b = b + 1',
      "UPDATE t SET c = c || ' and a longer text behind it' WHERE +b < 4",
      'DELETE FROM t WHERE +b > 6',
      'UPDATE keyed NOT INDEXED SET a = a + 1',
      'UPDATE keyed NOT INDEXED SET c = a',
      'UPDATE keyed NOT INDEXED SET b = b + 1 WHERE a % 3 = 0',
      'DELETE FROM keyed NOT INDEXED WHERE a % 2',
      'INSERT INTO t(b, c) SELECT b, c || a FROM t',
      'INSERT OR REPLACE INTO t SELECT a + 1, b, c FROM t',
      'DELETE FROM t',
      'DELETE FROM keyed',
    ],
  },
  {
    name: 'definitions that have no value',
    setup: [
      'CREATE TABLE t(a, b)',
      "INSERT INTO t VALUES (1, '[1]'), (2, '[2]')",
      "CREATE INDEX i ON t(json_extract(b, '$[0]'))",
      'CREATE TABLE u(a, b AS (json(a)) UNIQUE, CHECK (json_valid(a)))',
      "INSERT INTO u VALUES ('[1]')",
    ],
    tables: ['t', 'u'],
    statements: [
      "INSERT INTO t VALUES (3, '[')",
      "INSERT INTO t VALUES (3, '[3]')",
      "UPDATE t SET b = '[' WHERE a = 2",
      "UPDATE t SET a = 5 WHERE a = 2",
      "UPDATE t SET b = '[5]' WHERE a = 5",
      "INSERT INTO u VALUES ('[')",
      "INSERT INTO u VALUES ('[ 1 ]')",
      "INSERT OR REPLACE INTO u VALUES ('[ 1 ]')",
      "UPDATE u SET a = '{}'",
      'DELETE FROM t WHERE a = 1',
    ],
  },
  {
    name: 'the schema and its tables',
    setup: [
      'CREATE TABLE t(a)',
      'CREATE VIEW v AS SELECT * FROM t',
      'CREATE TABLE "a ""b"(x UNIQUE, "c.d" CHECK ("c.d"))',
    ],
    tables: ['t', '"a ""b"'],
    statements: [
      'INSERT INTO sqlite_schema DEFAULT VALUES',
      "UPDATE sqlite_schema SET sql = ''",
      'INSERT INTO "a ""b" VALUES (1, 1)',
      'INSERT INTO "a ""b" VALUES (1, 1)',
      'INSERT INTO "a ""b" VALUES (2, 0)',
      'UPDATE "a ""b" AS "q r" SET x = 5',
      'UPDATE t SET z = 1',
      'UPDATE t SET (a) = 1',
      'UPDATE t SET (a) = (1)',
      'UPDATE t SET a = 1 WHERE a = 1',
    ],
  },
];

const readTable = ({ columns = '*', shown = {} }, table) =>
{
  return `SELECT ${shown[table] ?? columns} FROM ${table} NOT INDEXED`;
};

// The statements of a topic, with the rows behind each change. A query shows its rows itself.
export const showTables = (topic) =>
{
  const reads = (topic.tables ?? ['t']).map((table) => readTable(topic, table));

  return topic.statements.flatMap((sql) => (sql.startsWith('SELECT') ? [sql] : [sql, ...reads]));
};

export const plannerChangeCases = createPlannerCases(
  0,
  topics.map((topic) => ({ name: topic.name, statements: showTables(topic), buildSetup: () => topic.setup })),
);
