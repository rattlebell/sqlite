import {
  LOG, clauses, createChangeCases, noteBy, queriedTables, takeBack, withCounters,
} from '../../planner/change-topics.mjs';

// Queries within the expressions of an INSERT, an UPDATE, and a DELETE, on both sides, with the rows of each table
// behind each change.

const orderByAggregate = (aggregate) => `(SELECT max(o.x) FROM u AS o ORDER BY ${aggregate})`;

// Aggregates over u with one more of them, and with one more in that, in a query that they compute for each row.
const aggregatesOverAggregates = [
  `sum(z) FILTER (WHERE ${orderByAggregate('count(DISTINCT u.y)')})`,
  `sum(z) FILTER (WHERE ${orderByAggregate(`count(DISTINCT ${orderByAggregate('total(DISTINCT u.z)')})`)})`,
];

// Statements over a table t(a, b, c) with the key a and rows up to 5, which every shape of t takes.
const listChanges = () =>
{
  return [
    // The values of an INSERT.
    'INSERT INTO t VALUES ((SELECT max(a) + 1 FROM t), (SELECT y FROM u WHERE x = 2), (SELECT count(*) FROM t))',
    `INSERT INTO t VALUES ((SELECT max(a) + 1 FROM t), 1, (SELECT count(*) FROM t)),
      ((SELECT max(a) + 2 FROM t), 2, (SELECT count(*) FROM t)),
      ((SELECT max(a) + 3 FROM t), 3, (SELECT sum(c) FROM t))`,
    `INSERT INTO t VALUES (10, (SELECT n FROM sums WHERE x = 2), EXISTS (SELECT 1 FROM t WHERE a = 10)),
      (11, 3 IN (SELECT x FROM u), EXISTS (SELECT 1 FROM t WHERE a = 10))`,
    'INSERT INTO t(c, a) VALUES ((SELECT y FROM u ORDER BY z DESC LIMIT 1 OFFSET 1), (SELECT 20 + count(*) FROM sums))',
    'INSERT INTO t(a, b) VALUES (7, (SELECT y FROM u WHERE x > 100))',
    'INSERT INTO t VALUES (7, (SELECT x, y FROM u), 1)',
    'INSERT INTO t VALUES (7, (SELECT missing FROM u), 1)',
    'WITH w AS (SELECT max(z) AS m FROM u) INSERT INTO t VALUES (30, (SELECT m FROM w), (SELECT m + 1 FROM w))',
    'INSERT INTO t WITH w(m) AS (VALUES (5), (6)) VALUES (31, (SELECT sum(m) FROM w), (SELECT max(m) FROM w))',

    // The values of an UPDATE, alone and as a row.
    'UPDATE t SET b = (SELECT y FROM u WHERE x = a)',
    'UPDATE t SET b = (SELECT y FROM u WHERE x = a), c = (SELECT z FROM u WHERE x = a)',
    'UPDATE t SET (b, c) = (SELECT y, z FROM u WHERE x = a)',
    'UPDATE t SET (c, b) = (SELECT y, z FROM u WHERE x = a ORDER BY z LIMIT 1 OFFSET 1)',
    'UPDATE t SET (b, c) = (SELECT 1, 2), b = (SELECT max(x) FROM u)',
    'UPDATE t SET (b) = (SELECT max(x) FROM u), (c, b) = (SELECT x, z FROM u WHERE x = a)',
    'UPDATE t SET (b, c) = (SELECT 1)',
    'UPDATE t SET (b, c) = (SELECT 1, 2, 3)',
    'UPDATE t SET (b, c) = (VALUES (a, 2))',
    'UPDATE t SET (c, b) = (VALUES (a, 2), (3, 4))',
    'UPDATE t SET c = c + (SELECT count(*) FROM sums WHERE x <= a)',

    // A query over the table that changes sees the rows that changed before.
    'UPDATE t SET c = (SELECT sum(c) FROM t)',
    'UPDATE t SET c = (SELECT total(c) FROM t AS other WHERE other.a < t.a)',
    'UPDATE t SET c = 1 + (SELECT c FROM t AS other WHERE other.a = t.a - 1) WHERE a > 1',
    'UPDATE t SET b = (SELECT max(b) FROM t AS other WHERE other.a <> t.a)',
    'UPDATE t SET a = a + (SELECT max(a) FROM t)',
    'UPDATE t SET a = (SELECT max(a) + 1 FROM t) WHERE a < 3',
    'UPDATE t SET b = b, c = (SELECT count(*) FROM t AS other WHERE other.b < t.b)',

    // The condition.
    'UPDATE t SET c = 0 WHERE a IN (SELECT x FROM u)',
    'UPDATE t SET c = 0 WHERE a NOT IN (SELECT x FROM u WHERE x IS NOT NULL)',
    'UPDATE t SET c = 0 WHERE EXISTS (SELECT 1 FROM u WHERE x = a AND z > 10)',
    'UPDATE t SET a = a + 10 WHERE a > (SELECT min(a) FROM t)',
    'UPDATE t SET c = c + 1 WHERE c < (SELECT avg(c) FROM t)',
    'UPDATE t SET c = c * 2 WHERE (SELECT sum(c) FROM t AS other WHERE other.a <= t.a) > 30',
    'UPDATE t SET b = 9 WHERE b = (SELECT max(b) FROM t)',
    'UPDATE t SET c = 0 WHERE (a, b) IN (SELECT x, z FROM u)',
    'UPDATE t SET c = 0 WHERE a = (SELECT x FROM u WHERE y = 4) OR b IN (SELECT z FROM u)',
    'DELETE FROM t WHERE a IN (SELECT x FROM u)',
    'DELETE FROM t WHERE a = (SELECT max(a) FROM t)',
    'DELETE FROM t WHERE a > (SELECT min(a) FROM t AS other WHERE other.b = t.b)',
    'DELETE FROM t WHERE (SELECT count(*) FROM t) > 3',
    'DELETE FROM t WHERE EXISTS (SELECT 1 FROM t AS other WHERE other.a = t.a + 1)',
    'DELETE FROM t WHERE a NOT IN (SELECT x FROM sums)',
    'DELETE FROM t WHERE (SELECT 1)',
    // Behind a COLLATE a DELETE still finds the query, and an UPDATE does not.
    'DELETE FROM t WHERE b > 1 AND (SELECT 1) COLLATE rtrim',
    'UPDATE t SET c = 1 WHERE b > 1 AND (SELECT count(*) = 0 FROM t WHERE c = 1) COLLATE rtrim',
    'UPDATE t SET c = 1 WHERE b > 1 AND (SELECT max(c) FROM t AS other WHERE other.a <= t.a) > 1 COLLATE rtrim',
    'DELETE FROM t WHERE b IN (SELECT b FROM t GROUP BY b HAVING count(*) > 1)',
    'WITH w AS (SELECT x FROM u WHERE z > 10) DELETE FROM t WHERE a IN w OR a = (SELECT max(x) + 1 FROM w)',
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 4)
      UPDATE t SET c = (SELECT sum(i) FROM n WHERE i <= a) WHERE a IN (SELECT i FROM n)`,

    // RETURNING.
    `INSERT INTO t VALUES (8, 8, 8), (9, 9, 9)
      RETURNING a, (SELECT count(*) FROM t), (SELECT max(x) FROM u WHERE x < a)`,
    'UPDATE t SET c = c + 1 RETURNING a, (SELECT sum(c) FROM t), (SELECT y FROM u WHERE x = t.a)',
    'UPDATE t SET c = c + 1 WHERE a < 3 RETURNING (SELECT s FROM sums WHERE x = a), (SELECT s FROM sums WHERE x = a)',
    'DELETE FROM t WHERE a > 2 RETURNING a, (SELECT count(*) FROM t), a IN (SELECT x FROM u)',
    'WITH w AS (SELECT max(z) AS m FROM u) DELETE FROM t WHERE a = 1 RETURNING (SELECT m FROM w), (SELECT m FROM w)',
    'DELETE FROM t RETURNING (SELECT missing FROM u)',
    'DELETE FROM t RETURNING count(*)',

    // A FROM beside them.
    'UPDATE t SET c = (SELECT count(*) FROM u AS i WHERE i.x < o.x) FROM u AS o WHERE o.x = a',
    'UPDATE t SET (b, c) = (SELECT max(i.y), o.z FROM u AS i WHERE i.x = o.x) FROM u AS o WHERE o.x = a',
    'UPDATE t SET c = o.z FROM u AS o WHERE o.x = a AND o.z = (SELECT max(z) FROM u WHERE x = o.x)',
    'UPDATE t SET c = (SELECT sum(c) FROM t AS i) FROM u AS o WHERE o.x = a RETURNING a, (SELECT sum(c) FROM t)',
    'UPDATE t SET (b, c) = (VALUES (1, 2)) FROM u WHERE x = a',
    'UPDATE t SET (b, c) = (VALUES (y, z)) FROM u WHERE x = a',
    'UPDATE t SET (b, c) = (VALUES (1, 2), (3, 4)) FROM u WHERE x = a',
    'UPDATE t SET (b, c) = (VALUES (y, z), (3, 4)) FROM u WHERE x = a RETURNING *',
    'UPDATE t SET (b, c) = (VALUES (max(y), count(*)), (3, 4)) FROM u WHERE x = a',
  ];
};

const shapes = [
  {
    name: 'a rowid table',
    creation: ['CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', 'CREATE INDEX by_b ON t(b)'],
  },
  {
    name: 'a rowid table with a unique index',
    creation: ['CREATE TABLE t(a INT UNIQUE, b, c REAL)', 'CREATE INDEX by_c ON t(c, b)'],
  },
  {
    name: 'a table WITHOUT ROWID',
    creation: ['CREATE TABLE t(a PRIMARY KEY, b, c) WITHOUT ROWID', 'CREATE INDEX by_b ON t(b, c)'],
  },
];

const FILLING = "INSERT INTO t VALUES (1, 10, 5), (2, 20, 10), (3, 10, 15), (4, 'x', 20), (5, NULL, 25)";

const overShapes = shapes.map(({ name, creation }) => ({
  name: `queries within a change of ${name}`,
  setup: [...creation, FILLING, ...queriedTables],
  statements: takeBack(listChanges()),
}));

// Rows of which the third one breaks a rule of the table, that for the key, a unique index, NOT NULL, or CHECK, each
// with the clause of the statement.
const failAtThirdRow = (clause) =>
{
  return [
    `INSERT${clause} INTO t VALUES (6, (SELECT max(b) + 1 FROM t), 1, 1), (7, (SELECT max(b) + 1 FROM t), 1, 1),
      ((SELECT min(a) FROM t), (SELECT max(b) + 1 FROM t), 1, 1), (8, (SELECT max(b) + 1 FROM t), 1, 1)`,
    `INSERT${clause} INTO t VALUES (6, 6, 1, 1), (7, 7, 1, 1), (8, (SELECT b FROM t WHERE a = 6), 1, 1), (9, 9, 1, 1)`,
    `INSERT${clause} INTO t VALUES (6, 6, 1, 1), (7, 7, 1, 1), (8, 8, (SELECT c FROM t WHERE a = 99), 1), (9, 9, 1, 1)`,
    `INSERT${clause} INTO t VALUES (6, 6, 1, 1), (7, 7, 1, 1), (8, 8, 1, (SELECT 60 + count(*) FROM t)), (9, 9, 1, 1)`,
    `UPDATE${clause} t SET b = CASE a WHEN 3 THEN (SELECT b FROM t WHERE a = 5) ELSE b + 10 END`,
    `UPDATE${clause} t SET c = (SELECT c FROM t AS other WHERE other.a = t.a AND a <> 3)`,
    `UPDATE${clause} t SET d = d +
      (SELECT 50 FROM t AS other WHERE other.a = t.a AND a = 3 UNION ALL SELECT 1 LIMIT 1)`,
    `UPDATE${clause} t SET a = (SELECT CASE t.a WHEN 3 THEN max(a) ELSE t.a + 10 END FROM t AS other)`,
    `UPDATE${clause} t SET (b, c) = (SELECT CASE t.a WHEN 3 THEN 50 ELSE other.b END, other.c FROM t AS other
      WHERE other.a = t.a)`,
  ];
};

// Each operand that SQLite copies before it computes it, as the rowid of the only row, which it asks for once more behind
// the BEFORE triggers.
const copiedOperands = [
  'CASE (SELECT count(*) FROM u) WHEN 5 THEN 10 ELSE 20 END',
  '10 + ((SELECT max(x) FROM u) BETWEEN 1 AND 4)',
  '10 + (((SELECT count(*) FROM u), 1) IN (VALUES (5, 1), (6, 2)))',
  '10 + (((SELECT count(*) FROM u), 1) IN (SELECT 5, 1))',
];

const changesOfRead = [
  "INSERT INTO u VALUES (new.b, 'new', 5)", 'DELETE FROM u WHERE x = 4', 'UPDATE u SET x = x + 10 WHERE x = 4',
];

const readBehind = ['SELECT count(*), sum(a), sum(b) FROM t'];

const inTransaction = (changes) => changes.flatMap((sql) =>
  ['BEGIN', 'INSERT INTO t VALUES (100, 100, 100, 1)', sql, ...readBehind, 'ROLLBACK']);

const topics = [
  ...overShapes,
  {
    // All columns take their values of one row, and what the index holds is read there within it too.
    name: 'the row of an UPDATE with FROM over an index on an expression',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c, d)', 'INSERT INTO t(a) VALUES (1), (2), (3), (4)', ...queriedTables,
      'CREATE INDEX of_sum ON u(x, z + 1)',
    ],
    statements: takeBack([
      'UPDATE t SET (b, c, d) = (SELECT z + 1, x, z + 1) FROM u WHERE x = a',
      'UPDATE t SET (b, c) = (SELECT z + 1, n FROM sums WHERE sums.x = u.x) FROM u WHERE u.x = a',
      'UPDATE t SET (b, c) = (SELECT s, n FROM sums WHERE s > z + 1 ORDER BY s), d = z + 1 FROM u WHERE u.x = a',
      'UPDATE t SET (b, c) = (VALUES (z + 1, x), (0, 0)), d = z + 1 FROM u WHERE x = a',
      'UPDATE t SET (b, c) = (VALUES (z + 1, x), (0, 0)), (d, c) = (VALUES (z + 1, 1), (0, 0)) FROM u WHERE x = a',
      // An aggregate in a row that several columns share also reads its columns by themselves, which the index lacks.
      'UPDATE t SET (b, c) = (SELECT max(z + 1), count(*)), d = max(z + 1) FROM u WHERE x = a',
      'UPDATE t SET d = max(z + 1), (b, c) = (SELECT max(z + 1), count(*)) FROM u WHERE x = a',
      'UPDATE t SET (b) = (SELECT max(z + 1)), d = max(z + 1) FROM u WHERE x = a',
      'UPDATE t SET (b, c) = (VALUES (max(z + 1), count(*)), (0, 0)) FROM u WHERE x = a',
    ]),
  },
  {
    // SQLite takes an aggregate behind a row for another one than the same in the row, if several columns share that and
    // it reads the rows. Alone, `max()` looks for the first row in its order, and DISTINCT for an index.
    name: 'an aggregate within and beside the row of an UPDATE with FROM',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c, d, e)', 'INSERT INTO t(a) VALUES (1), (2), (3), (4)',
      ...queriedTables, 'CREATE INDEX of_z ON u(z)',
    ],
    statements: takeBack([
      'UPDATE t SET (b, c) = (SELECT max(z), 1), d = max(z) FROM u',
      'UPDATE t SET (c, b) = (SELECT 1, max(z)), d = max(z), e = max(z) FROM u WHERE x = a',
      'UPDATE t SET (b, c) = (SELECT max(z), 1), (d, e) = (SELECT max(z), 1) FROM u',
      'UPDATE t SET (b, c) = (SELECT count(DISTINCT z), 1), d = count(DISTINCT z) FROM u',
      'UPDATE t SET (b) = (SELECT max(z)), d = max(z) FROM u',
      'UPDATE t SET d = max(z), (b, c) = (SELECT max(z), 1), e = max(z) FROM u',
      'UPDATE t SET (b, c) = (SELECT max(7), 1), d = max(7) FROM u',
    ]),
  },
  {
    // Nobody computes such an ORDER BY. Yet each further value of the row leads SQLite one level deeper into it, where
    // it finds one more aggregate of the UPDATE to compute.
    name: 'aggregates within an aggregate in the row of an UPDATE with FROM',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c, d, e)', 'INSERT INTO t(a) VALUES (1), (2), (3), (4)',
      ...queriedTables,
    ],
    statements: takeBack(aggregatesOverAggregates.flatMap((aggregate) => [
      `UPDATE t SET (b) = (SELECT ${aggregate}) FROM u WHERE x = a`,
      `UPDATE t SET (b, c) = (SELECT ${aggregate}, 1) FROM u WHERE x = a`,
      `UPDATE t SET (b, c, d) = (SELECT 1, ${aggregate}, 1) FROM u WHERE x = a`,
      `UPDATE t SET (b, c, d, e) = (SELECT ${aggregate}, 1, ${aggregate}, 1) FROM u WHERE x = a`,
      `UPDATE t SET (b, c) = (SELECT ${aggregate}, 1), d = ${aggregate} FROM u WHERE x = a`,
      `UPDATE t SET (b, c) = (SELECT ${aggregate}, 1), (d, e) = (SELECT 1, ${aggregate}) FROM u WHERE x = a`,
    ])),
  },
  {
    // The clauses of an upsert see the row that is in the way, the new one, and the table with the rows before it.
    name: 'queries within an upsert',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c)', "INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 'x')",
      ...queriedTables,
    ],
    statements: takeBack([
      'INSERT INTO t VALUES (1, 9, 9) ON CONFLICT DO UPDATE SET c = (SELECT count(*) FROM t)',
      'INSERT INTO t VALUES (1, 9, 9), (4, 2, 9) ON CONFLICT DO UPDATE SET c = (SELECT y FROM u WHERE x = excluded.a)',
      'INSERT INTO t VALUES (1, 9, 9), (4, 2, 9) ON CONFLICT DO UPDATE SET (c, b) = (SELECT t.b, excluded.a + 10)',
      `INSERT INTO t VALUES (1, 9, 9), (4, 2, 9), (7, 7, 7)
        ON CONFLICT (a) DO UPDATE SET c = (SELECT max(z) FROM u WHERE x = t.a)
        ON CONFLICT (b) DO UPDATE SET c = (SELECT min(z) FROM u WHERE x = t.a)`,
      `INSERT INTO t VALUES (1, 9, 9), (4, 2, 9) ON CONFLICT DO UPDATE SET c = excluded.c
        WHERE t.a IN (SELECT x FROM u WHERE z > 10)`,
      `INSERT INTO t VALUES (1, 9, 9), (2, 9, 9), (3, 9, 9)
        ON CONFLICT DO UPDATE SET c = (SELECT total(c) FROM t AS other WHERE other.a < t.a)`,
      `INSERT INTO t VALUES (1, 9, 9), (4, 2, 9) ON CONFLICT DO UPDATE SET c = (SELECT s FROM sums WHERE x = t.a)
        RETURNING *, (SELECT s FROM sums WHERE x = a), (SELECT sum(b) FROM t)`,
      `WITH w AS (SELECT max(z) AS m FROM u) INSERT INTO t VALUES (1, 9, (SELECT m FROM w)), (8, 8, (SELECT m FROM w))
        ON CONFLICT DO UPDATE SET c = (SELECT m + excluded.c FROM w) RETURNING *, (SELECT m FROM w)`,
      'INSERT INTO t VALUES (1, 9, 9) ON CONFLICT DO UPDATE SET b = (SELECT b FROM t AS other WHERE other.a = 2)',
      'INSERT INTO t VALUES (1, 9, 9) ON CONFLICT (a) DO UPDATE SET c = (SELECT missing FROM u)',
      'INSERT INTO t VALUES (5, 9, 9) ON CONFLICT (a) DO UPDATE SET c = (SELECT 1, 2)',
    ]),
  },
  {
    // A query behind the first row sees what the triggers did for that one.
    name: 'queries within a change that starts triggers',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', FILLING, ...queriedTables, LOG,
      noteBy('note_insert', 'AFTER INSERT', 'new.a, new.b, new.c'),
      noteBy('note_update', 'BEFORE UPDATE', 'old.a, new.b, new.c'),
      noteBy('note_delete', 'AFTER DELETE', 'old.a, old.b, old.c'),
      'CREATE TRIGGER fills AFTER UPDATE OF c ON t BEGIN INSERT INTO u VALUES (new.a + 1, new.c, new.a); END',
      'CREATE TRIGGER clears BEFORE DELETE ON t WHEN old.a = 2 BEGIN DELETE FROM u WHERE x = 4; END',
      'CREATE TRIGGER doubles AFTER INSERT ON t WHEN new.a < 50 BEGIN INSERT INTO t VALUES (new.a + 50, 0, 0); END',
    ],
    tables: ['t', 'u', 'log'],
    statements: takeBack([
      `INSERT INTO t VALUES (10, (SELECT count(*) FROM t), 1),
        (11, (SELECT count(*) FROM t), (SELECT max(a) FROM log))`,
      'UPDATE t SET c = (SELECT count(*) FROM u)',
      'UPDATE t SET c = (SELECT max(y) FROM u WHERE x = t.a)',
      'UPDATE t SET c = 1 WHERE a IN (SELECT x FROM u)',
      'UPDATE t SET c = 1 WHERE EXISTS (SELECT 1 FROM u WHERE x = t.a AND z < 10)',
      'UPDATE t SET b = (SELECT count(*) FROM log) RETURNING a, (SELECT count(*) FROM log)',
      'DELETE FROM t WHERE a IN (SELECT x FROM u)',
      'DELETE FROM t WHERE EXISTS (SELECT 1 FROM u WHERE x = t.a)',
      'DELETE FROM t WHERE (SELECT count(*) FROM log) < 2 RETURNING a, (SELECT count(*) FROM log)',
    ]),
  },
  {
    name: 'a rowid whose query a BEFORE INSERT trigger changes the rows of',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', 'INSERT INTO t VALUES (10, 1, 1), (11, 2, 2)', ...queriedTables,
    ],
    tables: ['t', 'u'],
    statements: changesOfRead.flatMap((step) => [
      `CREATE TRIGGER x BEFORE INSERT ON t BEGIN ${step}; END`,
      ...takeBack(copiedOperands.flatMap((key) => [
        `INSERT INTO t VALUES (${key} - 5, 7, (SELECT count(*) FROM u)) RETURNING *, (SELECT count(*) FROM u)`,
        `INSERT INTO t VALUES (${key}, 7, 7) ON CONFLICT DO UPDATE SET c = excluded.a + 100`,
      ])),
      'DROP TRIGGER x',
    ]),
  },
  {
    // A condition that is always true writes nothing, so the line of the scan goes with that of the DISTINCT.
    name: 'DISTINCT behind conditions that are always true in a change',
    setup: ['CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', FILLING, ...queriedTables],
    statements: takeBack(['3', '3 IS TRUE', 'NOT 0', '0 IS NOT TRUE', '(1 AND 2 IS TRUE)'].flatMap((condition) => [
      `INSERT INTO t(b, c) SELECT DISTINCT q, q FROM (SELECT x = z AS q FROM u) WHERE 0 = q AND ${condition}`,
      `UPDATE t SET b = m FROM (SELECT DISTINCT q AS m FROM (SELECT x = z AS q FROM u) WHERE ${condition}) WHERE a = 1`,
    ])),
  },
  {
    name: 'queries within a change over foreign keys',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE)', 'INSERT INTO t VALUES (1, 10), (2, 20), (3, 30), (4, 40)',
      `CREATE TABLE child(a REFERENCES t ON DELETE CASCADE ON UPDATE CASCADE,
        b REFERENCES t(b) ON DELETE SET NULL ON UPDATE CASCADE)`,
      'INSERT INTO child VALUES (1, 20), (2, 30), (3, 10), (3, NULL)',
      'CREATE TABLE refuses(a REFERENCES t)', 'INSERT INTO refuses VALUES (4)',
    ],
    tables: ['t', 'child'],
    statements: ['PRAGMA foreign_keys = 1', ...takeBack([
      'INSERT INTO child VALUES ((SELECT max(a) FROM t), (SELECT min(b) FROM t))',
      'INSERT INTO child VALUES ((SELECT max(a) + 1 FROM t), 10)',
      'UPDATE child SET a = (SELECT a FROM t WHERE t.b = child.b)',
      'UPDATE t SET b = b + (SELECT count(*) FROM child WHERE child.b = t.b)',
      'UPDATE t SET a = a + 10 WHERE a IN (SELECT a FROM child)',
      'UPDATE t SET a = a + 10 WHERE a NOT IN (SELECT a FROM child)',
      'DELETE FROM t WHERE a IN (SELECT a FROM child)',
      'DELETE FROM t WHERE a = (SELECT max(a) FROM child) RETURNING (SELECT count(*) FROM child)',
      'DELETE FROM t WHERE (SELECT count(*) FROM child) > 1',
    ])],
  },
  ...clauses.map((clause) => ({
    name: `a change with queries that fails at the third row${clause}`,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b INT UNIQUE, c NOT NULL DEFAULT 77, d CHECK (d < 50))',
      'INSERT INTO t VALUES (1, 10, 1, 1), (2, 20, 2, 2), (3, 30, 3, 3), (4, 40, 4, 4), (5, 50, 5, 5)',
      'CREATE TABLE base AS SELECT * FROM t',
    ],
    statements: [
      ...failAtThirdRow(clause).flatMap((sql) =>
        [sql, ...readBehind, 'DELETE FROM t', 'INSERT INTO t SELECT * FROM base']),
      ...inTransaction(failAtThirdRow(clause)),
    ],
  })),
  {
    name: 'the counters behind a change with queries',
    isPlanLeftOut: true,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b)', 'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3)', ...queriedTables,
    ],
    statements: withCounters([
      'INSERT INTO t VALUES ((SELECT max(a) + 5 FROM t), (SELECT changes()))',
      'INSERT INTO t(b) VALUES ((SELECT last_insert_rowid())), ((SELECT last_insert_rowid()))',
      'UPDATE t SET b = (SELECT total_changes()) WHERE a IN (SELECT x FROM u)',
      'DELETE FROM t WHERE a > (SELECT max(x) FROM u) RETURNING (SELECT changes())',
    ]),
  },
];

export const plannerChangeQueryCases = createChangeCases(topics);
