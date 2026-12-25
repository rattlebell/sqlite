import { clauses, createChangeCases } from '../../planner/change-topics.mjs';

// UPDATE with FROM, on both sides: the ways to the joined rows, and the rows of each table behind the change. Left out
// until the planner plans a query behind FROM: more than one table there, which SQLite reads as such a query.

const LOG = 'CREATE TABLE log(id INTEGER PRIMARY KEY, what, a, b)';

const noteBy = (name, event, values) =>
{
  return `CREATE TRIGGER ${name} ${event} ON t BEGIN INSERT INTO log(what, a, b) VALUES ('${name}', ${values}); END`;
};

// Each statement behind the others and taken back, so that it finds the rows of the setup.
const takeBack = (statements) => statements.flatMap((sql) => ['BEGIN', sql, 'ROLLBACK']);

const topics = [
  {
    name: 'UPDATE FROM over a table with a rowid',
    setup: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, b INT, c REAL, d TEXT COLLATE NOCASE DEFAULT 'x', e AS (b + 1),
        f REAL AS (b) STORED)`,
      'CREATE INDEX i ON t(b)',
      "INSERT INTO t(a, b, c, d) VALUES (1, 30, 1, 'p'), (2, 20, 2.5, NULL), (3, 10, NULL, 7), (4, 10, 4, 'q')",
      'CREATE TABLE s(k, v, w)',
      "INSERT INTO s VALUES (1, 'one', 5), (2, 'two', 6), (2, 'again', 7), (4, 4.0, 8), (9, 'none', 9), (NULL, 0, 0)",
      'CREATE TABLE o(k INTEGER PRIMARY KEY, z)',
      "INSERT INTO o VALUES (5, 'five'), (7, 'seven'), (8, '8')",
    ],
    statements: takeBack([
      'UPDATE t SET b = s.w FROM s WHERE s.k = t.a',
      'UPDATE t SET b = s.v, c = s.v, d = s.v FROM s WHERE s.k = t.a',
      'UPDATE t SET b = b + w FROM s WHERE k = a',
      'UPDATE t SET b = w, d = b FROM s WHERE k = a RETURNING *',
      'UPDATE t SET b = w FROM s WHERE k = a RETURNING w',
      'UPDATE t SET b = w FROM s',
      'UPDATE t SET b = w FROM s WHERE 0',
      'UPDATE t SET b = z FROM o WHERE k = a + 4',
      'UPDATE t SET b = other.b FROM t AS other WHERE other.a = t.a + 1',
      'UPDATE t AS u SET b = t.b FROM t WHERE t.a = u.a + 1',
      'UPDATE t SET b = t.b FROM t WHERE 1',
      'UPDATE t SET a = a + w FROM s WHERE k = a',
      'UPDATE t SET a = w FROM s WHERE k = a',
      'UPDATE t SET rowid = w, b = 0 FROM s WHERE k = a',
      'UPDATE t SET a = v FROM s WHERE k = a',
      'UPDATE t SET a = NULL FROM s WHERE k = a',
      "UPDATE t SET a = '11' FROM s WHERE k = a AND a = 1",
      'UPDATE t SET a = a - 1 FROM s WHERE k = a',
      'UPDATE OR REPLACE t SET a = a - 1 FROM s WHERE k = a',
      'UPDATE OR IGNORE t SET a = a - 1 FROM s WHERE k = a',
      'UPDATE t SET b = 1, b = w FROM s WHERE k = a',
      'UPDATE t SET b = w, b = 1 FROM s WHERE k = a',
      'UPDATE t SET (b, c) = (w, k) FROM s WHERE k = a',
      'UPDATE t SET c = w FROM s WHERE b = 10 AND k = a',
      'UPDATE t SET b = w FROM s WHERE b > 5 AND k = 2',
      'UPDATE t INDEXED BY i SET c = w FROM s WHERE b = 10',
      'UPDATE t NOT INDEXED SET c = w FROM s WHERE b = 10 AND k = a',
      'UPDATE t SET c = w FROM s NOT INDEXED WHERE k = a',
      'UPDATE t SET c = json(d) FROM s WHERE k = a',
      'UPDATE t SET c = count(*) FROM s WHERE missing = a',
      'UPDATE t SET e = w FROM s WHERE k = a',
      'UPDATE t SET b = missing FROM s WHERE k = a',
      'UPDATE t SET b = w FROM missing WHERE k = a',
      'UPDATE t SET b = missing FROM s WHERE k = a RETURNING t.*',
      'UPDATE t SET b = w FROM missing WHERE k = a RETURNING t.*',
      'UPDATE t SET b = w FROM s WHERE missing = a RETURNING missing',
    ]),
  },
  {
    // An aggregate makes one row of all, and one without a key where there are none.
    name: 'UPDATE FROM with aggregates',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b)', 'INSERT INTO t VALUES (1, 1), (2, 2), (5, 5)',
      'CREATE TABLE keyed(a, b, PRIMARY KEY (b, a)) WITHOUT ROWID', 'INSERT INTO keyed VALUES (1, 1), (2, 2), (5, 5)',
      "CREATE TABLE s(k, v)", "INSERT INTO s VALUES (1, 'one'), (2, 'two'), (2, 'last'), (3, 'none')",
    ],
    tables: ['t', 'keyed'],
    statements: takeBack([
      'UPDATE t SET b = max(v) FROM s WHERE k = a',
      'UPDATE t SET b = max(v), a = a + 10 FROM s WHERE k = a RETURNING *',
      'UPDATE t SET b = count(*) FROM s WHERE k = a AND a = 5 RETURNING *',
      'UPDATE t SET b = count(*) FROM s RETURNING *',
      "UPDATE t SET b = group_concat(v, '+') FROM s WHERE k = a AND a = 2",
      'UPDATE keyed SET a = max(v) FROM s WHERE k = b',
      'UPDATE keyed SET a = count(*) FROM s WHERE k = b AND b = 5 RETURNING *',
      'UPDATE t SET b = max(k) FROM s WHERE max(k) = a',
    ]),
  },
  {
    name: 'UPDATE FROM over a table WITHOUT ROWID',
    setup: [
      'CREATE TABLE t(a, b REAL, c TEXT, d ANY AS (c || a), PRIMARY KEY (b DESC, a COLLATE NOCASE)) WITHOUT ROWID',
      'CREATE UNIQUE INDEX i ON t(c)',
      "INSERT INTO t VALUES ('x', 1, 'p'), ('y', 2, 'q'), ('z', 3.5, 'r')",
      'CREATE TABLE s(k, v)',
      "INSERT INTO s VALUES (1, 'one'), (2, 'two'), (2, 'again'), (3.5, 9)",
    ],
    statements: takeBack([
      'UPDATE t SET c = v FROM s WHERE k = b',
      'UPDATE t SET c = v FROM s WHERE k = b RETURNING *',
      'UPDATE t SET c = c || v, a = v FROM s WHERE k = b',
      'UPDATE t SET b = b + 1 FROM s WHERE k = b',
      'UPDATE OR REPLACE t SET b = b + 1, a = 1 FROM s WHERE k = b',
      "UPDATE t SET c = 'same' FROM s WHERE k = b",
      "UPDATE OR REPLACE t SET c = 'same' FROM s WHERE k = b",
      "UPDATE OR IGNORE t SET c = 'same' FROM s WHERE k = b",
      'UPDATE t SET a = NULL FROM s WHERE k = b',
      "UPDATE t SET c = other.a FROM t AS other WHERE other.b > t.b",
      "UPDATE t SET c = v FROM s WHERE k = b AND a = 'Y'",
      'UPDATE t SET c = v FROM s',
    ]),
  },
  {
    name: 'UPDATE FROM a table WITHOUT ROWID with an index',
    setup: [
      'CREATE TABLE t(a, b, c)', 'CREATE INDEX i ON t(b)',
      'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3), (1, 4, 4)',
      'CREATE TABLE s(k, v, w, PRIMARY KEY (k, v)) WITHOUT ROWID', 'CREATE INDEX j ON s(w)',
      'INSERT INTO s VALUES (1, 1, 10), (1, 2, 20), (2, 1, 30), (3, 1, NULL)',
    ],
    statements: takeBack([
      'UPDATE t SET b = w FROM s WHERE k = a',
      'UPDATE t SET b = v FROM s WHERE w = b * 10',
      'UPDATE t SET c = w FROM s WHERE k = a AND v = 1',
      'UPDATE t SET a = w, b = a FROM s WHERE k = a',
      'UPDATE t SET b = w FROM s WHERE k = b AND w IS NOT NULL',
      'UPDATE t SET rowid = rowid + 10 FROM s WHERE k = a',
      'UPDATE t SET b = w FROM s INDEXED BY j WHERE w > 10 AND k = a',
    ]),
  },
  {
    name: 'constraints of an UPDATE FROM',
    setup: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, b INT UNIQUE, c NOT NULL DEFAULT 'd', d CHECK (d <> 9))`,
      'CREATE UNIQUE INDEX i ON t(c) WHERE d > 2',
      'INSERT INTO t VALUES (1, 1, 1, 1), (2, 2, 2, 2), (3, 3, 3, 3), (4, 4, 4, 4)',
      'CREATE TABLE s(k, v)', 'INSERT INTO s VALUES (1, 2), (2, NULL), (3, 9), (4, 3)',
    ],
    statements: clauses.flatMap((clause) => takeBack([
      `UPDATE${clause} t SET b = v FROM s WHERE k = a`,
      `UPDATE${clause} t SET c = v FROM s WHERE k = a`,
      `UPDATE${clause} t SET d = v FROM s WHERE k = a`,
      `UPDATE${clause} t SET c = 5, d = 5 FROM s WHERE k = a`,
      `UPDATE${clause} t SET a = v FROM s WHERE k = a AND v < 9`,
    ])),
  },
  {
    name: 'triggers of an UPDATE FROM',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', 'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3)',
      'CREATE TABLE s(k, v)', 'INSERT INTO s VALUES (1, 10), (2, 20), (2, 21), (3, 30)', LOG,
      noteBy('before_b', 'BEFORE UPDATE OF b', "old.b || '>' || new.b, new.c"),
      noteBy('after_any', 'AFTER UPDATE', "old.a || '>' || new.a, new.b"),
      `CREATE TRIGGER skips BEFORE UPDATE ON t WHEN new.b = 30 BEGIN SELECT RAISE(IGNORE); END`,
      `CREATE TRIGGER changes_others AFTER UPDATE OF b ON t WHEN old.a = 1
        BEGIN UPDATE t SET c = 'other' WHERE a = 2; DELETE FROM t WHERE a = 3; UPDATE s SET v = 0; END`,
      `CREATE TRIGGER changes_itself BEFORE UPDATE OF c ON t WHEN old.a = 1
        BEGIN UPDATE t SET b = 'itself' WHERE a = 1; END`,
    ],
    tables: ['t', 's', 'log'],
    statements: takeBack([
      'UPDATE t SET b = v FROM s WHERE k = a',
      'UPDATE t SET c = v FROM s WHERE k = a',
      'UPDATE t SET b = v, a = a + 10 FROM s WHERE k = a RETURNING a, b, c',
      'UPDATE t SET b = v FROM s WHERE k = a AND k < 0',
    ]),
  },
  {
    name: 'foreign keys of an UPDATE FROM',
    setup: [
      'PRAGMA foreign_keys = 1',
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE)', 'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3)',
      'CREATE TABLE cascades(x REFERENCES t(b) ON UPDATE CASCADE)', 'INSERT INTO cascades VALUES (1), (2), (2)',
      'CREATE TABLE refuses(x REFERENCES t(a))', 'INSERT INTO refuses VALUES (3)',
      'CREATE TABLE s(k, v)', 'INSERT INTO s VALUES (1, 10), (2, 20), (3, 30)',
    ],
    tables: ['t', 'cascades'],
    statements: takeBack([
      'UPDATE t SET b = v FROM s WHERE k = a',
      'UPDATE t SET a = v FROM s WHERE k = a AND k < 3',
      'UPDATE t SET a = v FROM s WHERE k = a',
      'UPDATE cascades SET x = b FROM t WHERE a = 3',
      'UPDATE cascades SET x = v FROM s WHERE k = x',
    ]),
  },
  {
    name: 'the counters behind an UPDATE FROM',
    isPlanLeftOut: true,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b)', 'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3)',
      'CREATE TABLE s(k, v)', 'INSERT INTO s VALUES (1, 10), (2, 20), (2, 21)',
    ],
    statements: [
      'UPDATE t SET b = v FROM s WHERE k = a',
      'SELECT changes(), total_changes(), last_insert_rowid()',
      'UPDATE t SET a = a + 10 FROM s WHERE k = a RETURNING changes(), total_changes()',
      'SELECT changes(), total_changes(), last_insert_rowid()',
      'UPDATE t SET b = 0 FROM s WHERE 0',
      'SELECT changes(), total_changes()',
      'UPDATE t SET b = total_changes() FROM s',
    ],
  },
];

export const plannerUpdateFromCases = createChangeCases(topics);
