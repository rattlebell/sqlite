import { LOG, clauses, createChangeCases, noteBy, takeBack } from '../../planner/change-topics.mjs';

// INSERT with the rows of a query over other queries, views, and common tables, on both sides, with the rows of the
// tables behind each change.

const source = [
  'CREATE TABLE u(x INT, y TEXT, z REAL)',
  "INSERT INTO u VALUES (3, 'c', 1.5), (1, 'a', 10), (2, 'b', NULL), (2, 'again', 7), (NULL, '5', 5)",
  'CREATE INDEX by_x ON u(x)',
  'CREATE VIEW sums AS SELECT x, count(*) AS n, total(z) AS s FROM u GROUP BY x',
  'CREATE VIEW plain AS SELECT x, y, z FROM u',
];

const FILLING = "INSERT INTO t VALUES (1, 10, 5), (2, 20, 10), (3, 10, 15), (4, 'x', 20)";

// What can stand behind INSERT INTO t(a, b, c). None of it reads t.
const otherRows = [
  'SELECT x + 10, y, z FROM (SELECT * FROM u WHERE x IS NOT NULL ORDER BY y LIMIT 2)',
  'SELECT n + 10 * x, x, s FROM sums WHERE x IS NOT NULL',
  'SELECT DISTINCT 20 + x, NULL, 1 FROM plain WHERE x > 0 ORDER BY x DESC',
  'SELECT x + 10 * n, y, s FROM plain JOIN sums USING (x) GROUP BY x',
  "SELECT 100 + o.x, i.y, (SELECT max(z) FROM u) FROM sums AS o LEFT JOIN plain AS i ON i.x = o.x AND i.y < 'b'",
  'SELECT * FROM (VALUES (11, 1, 2), (12, 3, 4))',
  'WITH w AS (SELECT x, y FROM u WHERE x < 3) SELECT DISTINCT x + 30, x, 0 FROM w',
  'WITH w AS (SELECT x, y FROM u) SELECT 40 + count(*), min(p.y), max(q.y) FROM w AS p, w AS q',
  `WITH w(i) AS (SELECT 50 UNION ALL SELECT i + 1 FROM w WHERE i < 54)
    SELECT i, i * 2, (SELECT y FROM u WHERE x = i - 50) FROM w`,
  'SELECT x + 60, y, z FROM u WHERE x = 1 UNION ALL SELECT n + 70, x, s FROM sums WHERE x = 2 UNION SELECT 80, 1, 1',
  'SELECT x + 60, y, z FROM u WHERE x > 1 GROUP BY x ORDER BY y LIMIT 3',
  'SELECT x + 90, y, z FROM u WHERE x IN (SELECT x FROM sums WHERE n = 1)',
  'SELECT NULL, y, z FROM (SELECT * FROM plain ORDER BY z DESC)',
];

// Each of these reads t, so that all its rows are gathered before the first one goes in.
const ownRows = [
  'SELECT a + 10, b, c FROM (SELECT * FROM t ORDER BY a DESC LIMIT 3)',
  'SELECT a + 10, b, c FROM mirror',
  'SELECT a + 10, twice, c FROM (SELECT a, b || b AS twice, c FROM mirror WHERE c > 5)',
  'WITH w AS (SELECT max(a) AS m FROM t) SELECT m + 1, m, m FROM w',
  'WITH w AS (SELECT a FROM t) SELECT p.a * 10 + q.a, 0, 0 FROM w AS p, w AS q',
  'SELECT x + 100, (SELECT count(*) FROM t), (SELECT sum(a) FROM t) FROM u WHERE x > 0 GROUP BY x',
  'SELECT x + 100, y, z FROM u WHERE x IN (SELECT a FROM t) GROUP BY x',
  'SELECT x + 100, y, z FROM u WHERE EXISTS (SELECT 1 FROM mirror WHERE a = x) GROUP BY x',
  'SELECT x + 100, y, z FROM u GROUP BY x HAVING x > (SELECT min(a) FROM t)',
  'SELECT x + 100, y, z FROM u WHERE x > 0 GROUP BY x ORDER BY (SELECT b FROM t WHERE a = x), x',
  'SELECT x + 100, y, z FROM u WHERE x > 0 GROUP BY x LIMIT (SELECT count(*) - 2 FROM t)',
  `SELECT x + 100, y, z FROM u WHERE x = 1 UNION ALL SELECT a + 20, b, c FROM t
    UNION ALL SELECT max(a) + 30, 1, 1 FROM mirror`,
  'VALUES ((SELECT max(a) FROM t) + 1, 1, 1), ((SELECT max(a) FROM t) + 2, 2, 2)',
];

const listInserts = () =>
{
  const rows = [...otherRows, ...ownRows];

  return [
    ...rows.map((query) => `INSERT INTO t ${query}`),
    ...rows.map((query) => `INSERT INTO t(a, b, c) ${query} RETURNING a, b`),
    // The columns in another order, some of them alone, and the same one twice.
    'INSERT INTO t(c, a) SELECT z, x + 10 FROM (SELECT * FROM u WHERE x > 0 GROUP BY x)',
    'INSERT INTO t(a, b) SELECT x + 10, y FROM plain WHERE x > 0 GROUP BY x ORDER BY y DESC LIMIT 2',
    'INSERT INTO t(b, a) SELECT y, x + 10 FROM plain WHERE x > 0 GROUP BY x ORDER BY y DESC LIMIT 2',
    'INSERT INTO t(a, b, c, b) SELECT x + 10, y, z, x FROM plain WHERE x > 0 GROUP BY x',
    'INSERT INTO t SELECT x, y FROM plain',
    'INSERT INTO t(a, b) SELECT * FROM plain',
    'INSERT INTO t SELECT missing, y, z FROM plain',
    'INSERT INTO t SELECT * FROM (SELECT * FROM missing)',
    `WITH w AS (SELECT x + 10 AS a FROM u WHERE x > 0 GROUP BY x)
      INSERT INTO t(a, b) SELECT a, (SELECT max(a) FROM w) FROM w`,
    'WITH w AS (SELECT 1 AS i) INSERT INTO t WITH w AS (SELECT 2 AS i) SELECT i + 10, i, i FROM w',
  ];
};

const shapes = [
  { name: 'a rowid table', creation: 'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)' },
  { name: 'a table with affinities', creation: 'CREATE TABLE t(a INTEGER PRIMARY KEY, b TEXT, c INT)' },
  { name: 'a table WITHOUT ROWID', creation: 'CREATE TABLE t(a PRIMARY KEY, b, c) WITHOUT ROWID' },
];

const overShapes = shapes.map(({ name, creation }) => ({
  name: `INSERT with a query over others into ${name}`,
  setup: [creation, 'CREATE INDEX by_b ON t(b, c)', FILLING, ...source, 'CREATE VIEW mirror AS SELECT * FROM t'],
  statements: takeBack(listInserts()),
}));

// The third row of each breaks a rule of the table, that for the key, a unique index, NOT NULL, or CHECK.
const failingRows = [
  "SELECT * FROM (SELECT * FROM good ORDER BY a LIMIT 2) UNION ALL SELECT 1, 99, 1, 1 UNION ALL SELECT 13, 130, 1, 1",
  'SELECT * FROM (SELECT * FROM good LIMIT 2) UNION ALL SELECT 13, 10, 1, 1 UNION ALL SELECT 14, 140, 1, 1',
  'SELECT a, b, iif(a = 13, NULL, c), d FROM good_view',
  'SELECT a, b, c, iif(a = 13, 60, d) FROM good_view',
  'SELECT a, b, c, iif(a = 13, abs(-9223372036854775808), d) FROM good_view',
  'SELECT iif(a = 13, (SELECT max(a) FROM t), a), b, c, d FROM good_view',
];

const topics = [
  ...overShapes,
  ...clauses.map((clause) => ({
    name: `INSERT with a query that fails at the third row${clause}`,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b INT UNIQUE, c NOT NULL DEFAULT 77, d CHECK (d < 50))',
      'INSERT INTO t VALUES (1, 10, 1, 1), (2, 20, 2, 2)',
      'CREATE TABLE good(a, b, c, d)',
      'INSERT INTO good VALUES (11, 110, 1, 1), (12, 120, 1, 1), (13, 130, 1, 1), (14, 140, 1, 1)',
      'CREATE VIEW good_view AS SELECT * FROM (SELECT * FROM good ORDER BY a)',
      'CREATE TABLE base AS SELECT * FROM t',
    ],
    statements: failingRows.map((query) => `INSERT${clause} INTO t ${query}`).flatMap((sql) => [
      sql, 'SELECT changes() > 0', 'DELETE FROM t', 'INSERT INTO t SELECT * FROM base',
      'BEGIN', 'INSERT INTO t VALUES (100, 1000, 1, 1)', sql, 'SELECT count(*) FROM t', 'ROLLBACK',
    ]),
  })),
  {
    name: 'an upsert behind a query over others',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c)', "INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 'x')",
      ...source,
    ],
    statements: takeBack([
      'INSERT INTO t SELECT x, n + 10, s FROM sums WHERE 1 ON CONFLICT DO UPDATE SET c = excluded.c',
      'INSERT INTO t SELECT x, n, s FROM sums WHERE x > 0 ON CONFLICT DO UPDATE SET c = excluded.c || t.c RETURNING *',
      'INSERT INTO t SELECT x, n, s FROM sums WHERE x > 0 ON CONFLICT DO NOTHING',
      `INSERT INTO t SELECT * FROM (SELECT x, z, y FROM u) WHERE 1 ON CONFLICT (a) DO UPDATE
        SET (b, c) = (SELECT n + 100 * t.a, s FROM sums WHERE sums.x = excluded.a) WHERE excluded.a < 3`,
      `WITH w AS (SELECT x, count(*) AS n FROM u GROUP BY x) INSERT INTO t SELECT x, n + 10, 1 FROM w WHERE 1
        ON CONFLICT DO UPDATE SET c = (SELECT sum(n) FROM w)`,
      'INSERT INTO t SELECT a + 1, b + 10, c FROM (SELECT * FROM t) WHERE 1 ON CONFLICT DO UPDATE SET c = t.c || 1',
      'REPLACE INTO t SELECT x, n, s FROM sums WHERE x > 0',
    ]),
  },
  {
    // With a trigger or RETURNING the rows are gathered first, whatever they are read from.
    name: 'INSERT with a query over others and triggers',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', FILLING, ...source, 'CREATE VIEW mirror AS SELECT * FROM t', LOG,
      noteBy('note', 'AFTER INSERT', 'new.a, new.b, new.c'),
      'CREATE TRIGGER fills BEFORE INSERT ON t BEGIN INSERT INTO u VALUES (new.a, new.b, new.c); END',
      `CREATE TRIGGER skips BEFORE INSERT ON t WHEN new.a = 12 BEGIN SELECT RAISE(IGNORE); END`,
    ],
    tables: ['t', 'u', 'log'],
    statements: takeBack([...otherRows, ...ownRows].map((query) => `INSERT INTO t ${query}`)),
  },
  {
    name: 'INSERT with a query over others into a view',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', FILLING, ...source, LOG,
      'CREATE VIEW v AS SELECT a, b, c FROM t', 'CREATE VIEW mirror AS SELECT * FROM t',
      `CREATE TRIGGER passes INSTEAD OF INSERT ON v BEGIN
        INSERT INTO t VALUES (new.a, new.b, new.c);
        INSERT INTO log(what, a, b, c) VALUES ('v', new.a, new.b, new.c); END`,
    ],
    tables: ['t', 'log'],
    statements: takeBack([
      ...[...otherRows, ...ownRows].map((query) => `INSERT INTO v ${query}`),
      'INSERT INTO v SELECT a + 10, b, c FROM v',
      'INSERT INTO v(c, a) SELECT x, x + 10 FROM (SELECT x FROM u WHERE x > 0 GROUP BY x) RETURNING *',
      'INSERT INTO v VALUES (10, (SELECT count(*) FROM v), 1), (11, (SELECT count(*) FROM v), 1)',
    ]),
  },
  {
    // Two tables that differ in one thing each. The plan shows whether the rows are copied as they are.
    name: 'what hinders the copy of a table',
    tables: ['log'],
    setup: [
      LOG,
      ...[
        ['a INTEGER PRIMARY KEY, b', 'a INT PRIMARY KEY, b'], ['a, b INT', 'a, b INTEGER'], ['a, b INT', 'a, b TEXT'],
        ['a, b COLLATE nocase', 'a, b'], ['a, b COLLATE nocase', 'a, b COLLATE NOCASE'],
        ['a, b NOT NULL', 'a, b'], ['a, b', 'a, b NOT NULL'],
        ['a, b DEFAULT 1', 'a, b'], ['a, b DEFAULT 1', 'a, b DEFAULT 1'], ['a, b DEFAULT 1', 'a, b DEFAULT 2'],
        ['a DEFAULT 1, b', 'a, b'], ['a, b, c AS (a + 1)', 'a, b, c AS (a + 1)'],
        ['a, b, c AS (a + 1)', 'a, b, c AS (a + 2)'], ['a, b, c AS (a + 1)', 'a, b, c AS (a + 1) STORED'],
        ['a, b, c AS (a + 1)', 'a, b, c'], ['a, b CHECK (b > 0)', 'a, b'], ['a, b', 'a, b CHECK (b > 0)'],
        ['a, b CHECK (b > 0)', 'a, b CHECK (b > 0)'], ['a, b UNIQUE', 'a, b'], ['a, b', 'a, b UNIQUE'],
        ['a, b, UNIQUE (a, b)', 'a, b, UNIQUE (a, b DESC)'], ['a, b UNIQUE ON CONFLICT IGNORE', 'a, b UNIQUE'],
        ['a INTEGER PRIMARY KEY ON CONFLICT REPLACE, b', 'a INTEGER PRIMARY KEY, b'], ['a, b', 'a, b, c'],
      ].flatMap(([target, from], i) => [`CREATE TABLE t${i}(${target})`, `CREATE TABLE s${i}(${from})`]),
      'CREATE TABLE strict_t(a INT, b ANY) STRICT', 'CREATE TABLE strict_s(a INTEGER, b TEXT) STRICT',
      'CREATE TABLE loose_s(a INT, b TEXT)',
      'CREATE TABLE keyed_t(a PRIMARY KEY, b) WITHOUT ROWID', 'CREATE TABLE rowid_s(a PRIMARY KEY, b)',
      'CREATE TABLE partial_t(a, b)', 'CREATE TABLE partial_s(a, b)', 'CREATE TABLE other_s(a, b)',
      'CREATE INDEX pt ON partial_t(a) WHERE b > 1', 'CREATE INDEX ps ON partial_s(a) WHERE b > 1',
      'CREATE INDEX os ON other_s(a) WHERE b > 2',
      'CREATE VIEW view_s AS SELECT * FROM s2',
      'CREATE TABLE q(a, b)', 'CREATE TABLE r(a, b)', "INSERT INTO r VALUES (1, 'x'), (2, 'y')",
    ],
    statements: takeBack([
      ...Array.from({ length: 24 }, (_, i) => `INSERT INTO t${i} SELECT * FROM s${i}`),
      ...Array.from({ length: 24 }, (_, i) => `INSERT INTO s${i} SELECT * FROM t${i}`),
      'INSERT INTO strict_t SELECT * FROM strict_s', 'INSERT INTO strict_s SELECT * FROM strict_t',
      'INSERT INTO strict_t SELECT * FROM loose_s', 'INSERT INTO loose_s SELECT * FROM strict_s',
      'INSERT INTO keyed_t SELECT * FROM rowid_s', 'INSERT INTO partial_t SELECT * FROM partial_s',
      'INSERT INTO partial_t SELECT * FROM other_s', 'INSERT INTO q SELECT * FROM view_s',
      ...[
        'SELECT * FROM r', 'SELECT r.* FROM r', 'SELECT a, b FROM r', 'SELECT * FROM r WHERE 1',
        'SELECT * FROM r LIMIT 9', 'SELECT DISTINCT * FROM r', 'SELECT ALL * FROM r',
        'SELECT * FROM r ORDER BY a', 'SELECT * FROM r GROUP BY a',
        'SELECT * FROM r UNION ALL SELECT * FROM r', 'SELECT * FROM (SELECT * FROM r)', 'SELECT * FROM r AS other',
        'SELECT * FROM r NOT INDEXED', 'SELECT * FROM main.r', 'SELECT * FROM r, (SELECT 1)',
        'WITH w AS (SELECT 1) SELECT * FROM r', 'WITH r AS (SELECT 5, 6) SELECT * FROM r', 'SELECT * FROM q',
        'SELECT * FROM r HAVING 1',
      ].map((query) => `INSERT INTO q ${query}`),
      'INSERT INTO q(a, b) SELECT * FROM r', 'INSERT INTO q SELECT * FROM r RETURNING a',
      'WITH w AS (SELECT 1) INSERT INTO q SELECT * FROM r',
      'INSERT INTO q SELECT * FROM r WHERE 1 ON CONFLICT DO NOTHING',
    ]),
  },
  {
    name: 'the counters behind INSERT with a query over others',
    isPlanLeftOut: true,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', FILLING, ...source,
      'CREATE TABLE copy(a INTEGER PRIMARY KEY, b, c)', 'CREATE VIEW mirror AS SELECT * FROM t',
    ],
    tables: ['t', 'copy'],
    statements: [
      ...otherRows.slice(0, 5).flatMap((query) =>
        [`INSERT OR REPLACE INTO t ${query}`, 'SELECT changes(), total_changes(), last_insert_rowid()']),
      'INSERT INTO t(b, c) SELECT last_insert_rowid(), total_changes() FROM (SELECT * FROM mirror LIMIT 3)',
      'SELECT changes(), total_changes(), last_insert_rowid()',
      'INSERT INTO copy SELECT * FROM t',
      'SELECT changes(), total_changes(), last_insert_rowid()',
      'INSERT OR IGNORE INTO t SELECT a - 1, b, c FROM (SELECT * FROM t ORDER BY a DESC)',
      'SELECT changes(), total_changes(), last_insert_rowid()',
      'INSERT INTO t SELECT * FROM (SELECT * FROM u) WHERE 0',
      'SELECT changes(), total_changes(), last_insert_rowid()',
      'DELETE FROM copy',
      'INSERT INTO copy DEFAULT VALUES',
      'SELECT changes(), total_changes(), last_insert_rowid()',
    ],
  },
];

export const plannerInsertQueryCases = createChangeCases(topics);
