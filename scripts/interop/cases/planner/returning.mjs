import { clauses, createChangeCases } from '../../planner/change-topics.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';

// INSERT, UPDATE, and DELETE with RETURNING, on both sides: the rows that go out, and those of each table behind it.

const LOG = 'CREATE TABLE log(id INTEGER PRIMARY KEY, what, a, b)';

const noteBy = (name, event, values) =>
{
  return `CREATE TRIGGER ${name} ${event} ON t BEGIN INSERT INTO log(what, a, b) VALUES ('${name}', ${values}); END`;
};

// Each statement behind the others and taken back, so that it finds the rows of the setup.
const takeBack = (statements) => statements.flatMap((sql) => ['BEGIN', sql, 'ROLLBACK']);

const COUNTERS = 'changes(), total_changes(), last_insert_rowid()';

const topics = [
  {
    name: 'RETURNING over a table with a rowid',
    setup: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, b INT, c REAL, d TEXT COLLATE NOCASE DEFAULT 'x', e AS (b + 1),
        f REAL AS (b) STORED)`,
      'CREATE INDEX i ON t(b)',
      "INSERT INTO t(a, b, c, d) VALUES (1, 30, 1, 'p'), (2, 20, 2.5, NULL), (3, 10, NULL, 7)",
    ],
    columns: 'rowid, *, typeof(c)',
    statements: takeBack([
      "INSERT INTO t(b, c, d) VALUES ('5', '6', 7) RETURNING *",
      "INSERT INTO t(b, c, d) VALUES ('5', '6', 7), (8, 9, NULL) RETURNING rowid, oid, typeof(b), typeof(c), d, e, f",
      'INSERT INTO t DEFAULT VALUES RETURNING *, a IS rowid, t.d || c AS named, typeof(f)',
      'INSERT INTO t(b, c) SELECT b + 1, a FROM t RETURNING a, b, c, c + 0, CAST(b AS REAL)',
      'INSERT INTO t(b, c) SELECT b, a FROM t WHERE 0 RETURNING *',
      "INSERT INTO t VALUES (9, 1, 1, 'Q') RETURNING d = 'q', d IN ('q'), ? IS NULL, 1, 'text', x'00', 1.0, NULL",
      'UPDATE t SET b = b + 1 RETURNING a, b, c, d, e, f',
      'UPDATE t SET a = a + 10, c = b WHERE b > 10 RETURNING a, rowid, c, typeof(c)',
      'UPDATE t SET b = 1 WHERE a = 2 RETURNING *',
      'UPDATE t SET b = 1 WHERE a = 22 RETURNING *',
      'UPDATE t SET (b, d) = (a, b) RETURNING b, d, typeof(d)',
      'DELETE FROM t RETURNING *',
      'DELETE FROM t RETURNING rowid, c, typeof(c), typeof(f)',
      'DELETE FROM t WHERE b > 10 RETURNING a, e, d',
      'DELETE FROM t WHERE a = 2 RETURNING a',
      'DELETE FROM t WHERE a = 22 RETURNING a',
      'UPDATE t AS u SET b = 2 WHERE u.a = 1 RETURNING t.b',
      'UPDATE t AS u SET b = 2 WHERE u.a = 1 RETURNING u.b',
      'INSERT INTO t(b) VALUES (1) RETURNING t.*',
      'INSERT INTO t(b) VALUES (1) RETURNING excluded.b',
      'INSERT INTO t(b) VALUES (1) RETURNING new.b',
      'INSERT INTO t(b) VALUES (1) RETURNING count(*)',
      'DELETE FROM t RETURNING missing',
    ]),
  },
  {
    name: 'RETURNING over a table WITHOUT ROWID',
    setup: [
      `CREATE TABLE t(a, b REAL, c TEXT, d ANY AS (c || a), PRIMARY KEY (b DESC, a)) WITHOUT ROWID`,
      'CREATE UNIQUE INDEX i ON t(c)',
      "INSERT INTO t VALUES (1, 1, 'x'), (2, 2, 'y'), (3, 3.5, 'z')",
    ],
    statements: takeBack([
      'INSERT INTO t VALUES (4, 4, 4) RETURNING *, typeof(b), typeof(c)',
      'INSERT INTO t VALUES (4, 4, 4), (5, 5, 5) RETURNING d, a',
      'INSERT INTO t VALUES (4, 4, 4) RETURNING rowid',
      'UPDATE t SET a = a + 1 RETURNING *',
      'UPDATE t SET b = b + 1, c = c || a WHERE a > 1 RETURNING *',
      'DELETE FROM t WHERE a <> 2 RETURNING *',
      'DELETE FROM t RETURNING c',
    ]),
  },
  {
    name: 'RETURNING over a STRICT table',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b REAL, c ANY, d TEXT) STRICT',
      "INSERT INTO t VALUES (1, 1, '1', 1)",
    ],
    statements: takeBack([
      "INSERT INTO t VALUES (NULL, '2', '2', 2) RETURNING *, typeof(b), typeof(c), typeof(d)",
      "INSERT INTO t VALUES (NULL, 'x', '2', 2) RETURNING *",
      'UPDATE t SET b = 5, c = b RETURNING b, c, typeof(b), typeof(c)',
    ]),
  },
  {
    name: 'the counters in RETURNING',
    isPlanLeftOut: true,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE)', 'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3)', LOG,
      noteBy('note', 'AFTER INSERT', 'new.a, changes()'),
    ],
    tables: ['t', 'log'],
    statements: [
      `INSERT INTO t(b) VALUES (4), (5) RETURNING a, ${COUNTERS}`,
      `SELECT ${COUNTERS}`,
      `UPDATE t SET b = b + 10 RETURNING a, ${COUNTERS}`,
      `SELECT ${COUNTERS}`,
      `DELETE FROM t WHERE a > 2 RETURNING a, ${COUNTERS}`,
      `SELECT ${COUNTERS}`,
      `INSERT INTO t VALUES (50, 11), (51, 50) ON CONFLICT DO UPDATE SET b = 100 RETURNING *, ${COUNTERS}`,
      `INSERT OR REPLACE INTO t VALUES (1, 12) RETURNING *, ${COUNTERS}`,
      `INSERT OR IGNORE INTO t VALUES (1, 12) RETURNING *, ${COUNTERS}`,
      `DELETE FROM t RETURNING ${COUNTERS}`,
      `DELETE FROM t RETURNING ${COUNTERS}`,
    ],
  },
  {
    // A row goes out as it is behind the change and the actions, and before the triggers behind it.
    name: 'RETURNING beside triggers',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c DEFAULT 5)', LOG,
      'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3), (4, 4, 4)',
      noteBy('bi', 'BEFORE INSERT', 'new.a, new.b'),
      noteBy('ai', 'AFTER INSERT', 'new.a, new.b'),
      noteBy('bu', 'BEFORE UPDATE OF b', "old.a || '-' || new.a, old.b || '-' || new.b"),
      noteBy('au', 'AFTER UPDATE OF b', "old.a || '-' || new.a, old.b || '-' || new.b"),
      noteBy('bd', 'BEFORE DELETE', 'old.a, old.b'),
      noteBy('ad', 'AFTER DELETE', 'old.a, old.b'),
      'CREATE TRIGGER later AFTER INSERT ON t BEGIN UPDATE t SET c = c + 100 WHERE a = new.a; END',
      'CREATE TRIGGER earlier BEFORE UPDATE OF b ON t WHEN new.b = 50 BEGIN UPDATE t SET c = 60 WHERE a = new.a; END',
      'CREATE TRIGGER gone BEFORE UPDATE OF b ON t WHEN new.b = 51 BEGIN DELETE FROM t WHERE a = new.a; END',
      'CREATE TRIGGER next AFTER DELETE ON t BEGIN DELETE FROM t WHERE a = old.a + 1 AND old.b = 2; END',
      `CREATE TRIGGER skip_before BEFORE INSERT ON t WHEN new.b = 52 BEGIN SELECT RAISE(IGNORE); END`,
      `CREATE TRIGGER skip_behind AFTER INSERT ON t WHEN new.b = 53 BEGIN SELECT RAISE(IGNORE); END`,
      `CREATE TRIGGER refuse AFTER INSERT ON t WHEN new.b = 54 BEGIN SELECT RAISE(FAIL, 'refused'); END`,
      `CREATE TRIGGER abort AFTER INSERT ON t WHEN new.b = 55 BEGIN SELECT RAISE(ABORT, 'aborted'); END`,
    ],
    tables: ['t', 'log'],
    statements: takeBack([
      'INSERT INTO t(b) VALUES (9), (10) RETURNING *',
      'INSERT INTO t(b) SELECT b FROM t RETURNING *',
      'UPDATE t SET b = b + 10 RETURNING *',
      'UPDATE t SET b = 50 RETURNING *',
      'UPDATE t SET b = 48 + a RETURNING *',
      'DELETE FROM t RETURNING *',
      'INSERT INTO t(b) VALUES (9), (52), (53), (10) RETURNING *',
      'INSERT INTO t(b) VALUES (9), (54), (10) RETURNING *',
      'INSERT INTO t(b) VALUES (9), (55), (10) RETURNING *',
      'INSERT INTO t VALUES (1, 9, 9) ON CONFLICT DO UPDATE SET b = 50 RETURNING *',
      'INSERT INTO t VALUES (1, 9, 9), (7, 7, 7), (2, 9, 9) ON CONFLICT DO UPDATE SET b = b + 1 RETURNING *',
      'REPLACE INTO t VALUES (1, 9, 9), (7, 7, 7) RETURNING *',
    ]),
  },
  {
    name: 'RETURNING behind each conflict clause',
    setup: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c NOT NULL DEFAULT 'd', d CHECK (d < 100))`,
      'INSERT INTO t VALUES (1, 1, 1, 1), (2, 2, 2, 2), (3, 3, 3, 3)',
    ],
    statements: takeBack(clauses.flatMap((clause) => [
      `INSERT${clause} INTO t VALUES (4, 4, 4, 4), (5, 1, 5, 5), (6, 6, 6, 6) RETURNING *`,
      `INSERT${clause} INTO t VALUES (4, 4, NULL, 4), (5, 5, 5, 5) RETURNING *`,
      `INSERT${clause} INTO t VALUES (4, 4, 4, 4), (5, 5, 5, 500), (6, 6, 6, 6) RETURNING *`,
      `UPDATE${clause} t SET b = 2 RETURNING *`,
      `UPDATE${clause} t SET a = 4 - a RETURNING *`,
      `UPDATE${clause} t SET d = d * 40 RETURNING *`,
    ])),
  },
  {
    name: 'RETURNING behind an upsert',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c REAL, d AS (c + 1))',
      'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3)',
      'CREATE TABLE keyed(a, b UNIQUE, c, PRIMARY KEY (b, a)) WITHOUT ROWID',
      'INSERT INTO keyed VALUES (1, 1, 1), (2, 2, 2)',
    ],
    tables: ['t', 'keyed'],
    statements: takeBack([
      'INSERT INTO t VALUES (1, 9, 9), (4, 4, 4), (9, 2, 9) ON CONFLICT DO UPDATE SET c = excluded.c RETURNING *',
      'INSERT INTO t VALUES (1, 9, 9), (4, 4, 4), (9, 2, 9) ON CONFLICT DO NOTHING RETURNING *',
      `INSERT INTO t VALUES (1, 9, 9), (4, 4, 4), (9, 2, 9)
        ON CONFLICT(a) DO UPDATE SET a = 100 ON CONFLICT(b) DO UPDATE SET c = 0 WHERE excluded.c > 100 RETURNING *, 'x'`,
      `INSERT INTO t VALUES (1, 9, 9), (9, 2, 9) ON CONFLICT DO UPDATE SET b = b + 10 RETURNING a, b, abs(b), abs(-7)`,
      'INSERT INTO t SELECT a + 1, b, c FROM t WHERE 1 ON CONFLICT DO UPDATE SET c = excluded.a RETURNING *',
      'INSERT INTO keyed VALUES (1, 1, 5), (3, 3, 3) ON CONFLICT DO UPDATE SET a = 7, c = 8 RETURNING c, b, a',
    ]),
  },
  {
    // An UPDATE and a DELETE with RETURNING compute every column of the old row. No INSERT lets in a row for which a
    // generated column fails, so that is added behind the rows.
    name: 'the first fault with RETURNING',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b)',
      `INSERT INTO t VALUES (1, '1'), (2, '['), (3, '3')`,
      'ALTER TABLE t ADD COLUMN c AS (json(b))',
      'CREATE TABLE parent(a INTEGER PRIMARY KEY)',
      'CREATE TABLE child(a INTEGER PRIMARY KEY, b REFERENCES parent, c)',
      'INSERT INTO parent VALUES (1)',
    ],
    columns: 'a, b',
    tables: ['t', 'child'],
    statements: ['PRAGMA foreign_keys = 1', ...takeBack([
      'UPDATE t SET b = 1 RETURNING a',
      'UPDATE t SET b = 1 WHERE a <> 2 RETURNING a, c',
      'DELETE FROM t RETURNING a',
      'DELETE FROM t WHERE a = 1 RETURNING a, c',
      `INSERT INTO t VALUES (4, '[') RETURNING a`,
      `INSERT INTO t VALUES (2, 5) ON CONFLICT DO UPDATE SET b = 6 RETURNING a, c`,
      `DELETE FROM t WHERE 0 RETURNING ${FAILING}`,
      `DELETE FROM t WHERE 0 RETURNING -${FAILING}, 9223372036854775807 + 1`,
      `INSERT INTO child VALUES (1, 1, 1) RETURNING ${FAILING}`,
      `INSERT INTO child VALUES (1, 9, '[') RETURNING json(c)`,
      `INSERT INTO child VALUES (1, 9, '1') RETURNING json(c)`,
      `INSERT INTO child VALUES (1, 9, '[')`,
      `INSERT INTO child VALUES (1, 1, 1), (1, 1, 1) RETURNING json(c)`,
      'DELETE FROM t RETURNING a, (SELECT 1',
    ])],
  },
  {
    name: 'RETURNING over foreign keys',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE)',
      'CREATE TABLE child(a REFERENCES t ON UPDATE CASCADE ON DELETE SET NULL, b REFERENCES t(b) ON DELETE CASCADE)',
      `CREATE TABLE own(a INTEGER PRIMARY KEY, b REFERENCES own ON DELETE CASCADE ON UPDATE SET DEFAULT,
        c DEFAULT 1 REFERENCES t DEFERRABLE INITIALLY DEFERRED)`,
      'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3)',
      'INSERT INTO child VALUES (1, 2), (2, 1), (3, NULL)',
      'INSERT INTO own VALUES (1, NULL, NULL), (2, 1, NULL), (3, 2, NULL)',
    ],
    tables: ['t', 'child', 'own'],
    statements: ['PRAGMA foreign_keys = 1', ...takeBack([
      'DELETE FROM t RETURNING *',
      'UPDATE t SET a = a + 10 RETURNING *',
      'UPDATE t SET b = b + 10 RETURNING *',
      'DELETE FROM own RETURNING *',
      'DELETE FROM own WHERE a = 2 RETURNING *',
      'UPDATE own SET a = 9 WHERE a = 1 RETURNING *',
      'INSERT INTO own(a, b, c) VALUES (4, 4, 9), (5, 4, 1) RETURNING *',
      'INSERT INTO own(a, b) VALUES (4, 9) RETURNING *',
      'INSERT INTO child VALUES (1, 1), (9, 9) RETURNING *',
      'REPLACE INTO t VALUES (1, 2) RETURNING *',
    ])],
  },
  {
    name: 'RETURNING beside AUTOINCREMENT',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      'CREATE TABLE other(a INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      'CREATE TRIGGER x AFTER INSERT ON t BEGIN INSERT INTO other(b) VALUES (new.a); END',
    ],
    tables: ['t', 'other', 'sqlite_sequence'],
    statements: [
      'INSERT INTO t(b) VALUES (1), (2) RETURNING a',
      'INSERT INTO t VALUES (10, 1), (5, 2) RETURNING a, a + 1',
      'DELETE FROM t RETURNING *',
      'INSERT INTO t(b) VALUES (1) RETURNING a',
    ],
  },
  {
    // The rows go out in the order in which they changed.
    name: 'the way to the rows with RETURNING',
    setup: [
      'CREATE TABLE t(a, b, c)', 'CREATE INDEX i ON t(b)', 'CREATE INDEX k ON t(c, a)',
      'INSERT INTO t VALUES (1, 30, 1), (2, 20, 1), (3, 10, 2), (4, 25, 2)',
      'CREATE TABLE same(a, b, c)', 'CREATE INDEX same_i ON same(b)',
    ],
    tables: ['t', 'same'],
    statements: takeBack([
      'UPDATE t SET a = a + 1 WHERE b > 15 RETURNING a, b',
      'UPDATE t SET b = b + 1 WHERE b > 15 RETURNING a, b',
      'UPDATE t INDEXED BY k SET a = 9 WHERE c = 1 RETURNING rowid, *',
      'DELETE FROM t WHERE b > 15 RETURNING a, b',
      'DELETE FROM t WHERE c = 2 RETURNING a, b',
      'INSERT INTO same SELECT * FROM t RETURNING *',
      'INSERT INTO same SELECT * FROM t WHERE b > 15 ORDER BY b DESC LIMIT 2 RETURNING rowid, b',
      'INSERT INTO t SELECT * FROM t WHERE b > 15 RETURNING rowid, b',
    ]),
  },
];

export const plannerReturningCases = createChangeCases(topics);
