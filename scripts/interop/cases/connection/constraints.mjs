import { compareConnectionTopic } from '../../connection/sessions.mjs';
import { conflictActions } from '../../planner/sql-parts.mjs';
import { createTopicCases } from '../../topics.mjs';

// The text and the code of each constraint that a change can break, by every way that a statement fails. The values
// that the package gives beside them stand in tests/sqlite/src/broken_constraints.rt, over the same tables.

const RESTRICTED_TEXT = 'FOREIGN KEY constraint failed';

// p is kept by a key with RESTRICT, and what r raises for q has the same text.
const restrictedTables = [
  'PRAGMA foreign_keys = ON',
  'CREATE TABLE p(id INTEGER PRIMARY KEY, code UNIQUE)',
  'CREATE TABLE child(id REFERENCES p ON DELETE RESTRICT, code REFERENCES p(code) ON UPDATE RESTRICT)',
  'CREATE TABLE q(id INTEGER PRIMARY KEY)',
  `CREATE TRIGGER r BEFORE DELETE ON q BEGIN SELECT RAISE(ABORT, '${RESTRICTED_TEXT}'); END`,
  'CREATE TABLE log(what)',
  'INSERT INTO p VALUES (1, 10), (2, 20), (3, 30), (4, 40)',
  'INSERT INTO child VALUES (3, NULL), (NULL, 40)',
  'INSERT INTO q VALUES (1)',
];

const topics = [
  {
    name: 'names that read two ways',
    setup: [
      'CREATE TABLE "a.b"("c.d", "e, f", "it\'s" UNIQUE, "say ""x""" NOT NULL DEFAULT 1, UNIQUE ("c.d", "e, f"))',
      'INSERT INTO "a.b" VALUES (1, 1, 1, 1)',
      'CREATE TABLE people(age CHECK (age), years CONSTRAINT age CHECK (years < 9), CHECK (\'odd text\' > age + 0), '
        + 'CONSTRAINT "it\'s, ""so""" CHECK (years + age < 12))',
    ],
    statements: [
      'INSERT INTO "a.b" VALUES (1, 1, 2, 2)',
      'INSERT INTO "a.b" VALUES (2, 2, 1, 2)',
      'INSERT INTO "a.b" VALUES (2, 2, 2, NULL)',
      'INSERT INTO people VALUES (0, 1)',
      'INSERT INTO people VALUES (1, 9)',
      'INSERT INTO people VALUES (5, 8)',
    ],
  },
  {
    name: 'keys and indexes',
    setup: [
      'CREATE TABLE named(id INTEGER PRIMARY KEY, a UNIQUE)',
      'CREATE TABLE plain(a)',
      'CREATE TABLE keyed(a, b, PRIMARY KEY (a, b))',
      'CREATE TABLE without_rowid(a, b, PRIMARY KEY (b, a)) WITHOUT ROWID',
      'CREATE TABLE computed(a, b)',
      'CREATE UNIQUE INDEX "by sum\'s" ON computed(a + b)',
      'CREATE UNIQUE INDEX by_both ON computed(a, abs(b))',
      'CREATE UNIQUE INDEX by_part ON computed(b) WHERE a > 5',
      'INSERT INTO named VALUES (1, 1)',
      'INSERT INTO plain VALUES (1)',
      'INSERT INTO keyed VALUES (1, 1)',
      'INSERT INTO without_rowid VALUES (1, 1)',
      'INSERT INTO computed VALUES (1, 2), (6, 7)',
    ],
    statements: [
      'INSERT INTO named VALUES (1, 2)',
      'UPDATE named SET id = 1, a = 1',
      'INSERT INTO named VALUES (2, 1)',
      'INSERT INTO plain(rowid, a) VALUES (1, 1)',
      'INSERT INTO keyed VALUES (1, 1)',
      'INSERT INTO without_rowid VALUES (1, 1)',
      'INSERT INTO without_rowid VALUES (NULL, 1)',
      'INSERT INTO computed VALUES (2, 1)',
      'INSERT INTO computed VALUES (1, -2)',
      'INSERT INTO computed VALUES (8, 7)',
      'CREATE UNIQUE INDEX late ON computed(a > 0)',
      'CREATE TABLE twice(a, b)',
      'INSERT INTO twice VALUES (1, 1), (1, 1)',
      'CREATE UNIQUE INDEX late ON twice(b, a)',
      'CREATE UNIQUE INDEX late ON twice(a) WHERE b > 1',
      'UPDATE twice SET b = 2',
      'REINDEX',
      'SELECT * FROM twice',
    ],
  },
  {
    name: 'strict columns',
    setup: ['CREATE TABLE s(a INT, "b.c" TEXT, d BLOB, e ANY NOT NULL) STRICT'],
    statements: [
      "INSERT INTO s VALUES ('x', 'x', x'00', 1)",
      "INSERT INTO s VALUES (1, x'00', x'00', 1)",
      "INSERT INTO s VALUES (1, 'x', 1.5, 1)",
      "INSERT INTO s VALUES (1, 'x', x'00', NULL)",
    ],
  },
  {
    name: 'below the statement',
    setup: [
      'CREATE TABLE t(a UNIQUE)',
      'CREATE TABLE entry(a)',
      'CREATE TRIGGER into_t AFTER INSERT ON entry BEGIN INSERT INTO t VALUES (new.a); END',
      'INSERT INTO t VALUES (1)',
      'CREATE VIRTUAL TABLE f USING fts5(a)',
      "INSERT INTO f(rowid, a) VALUES (1, 'x')",
      'CREATE VIRTUAL TABLE box USING rtree(id, low, high)',
      'INSERT INTO box VALUES (1, 0, 1)',
    ],
    statements: [
      'INSERT INTO entry VALUES (1)',
      'INSERT INTO entry VALUES (2); INSERT INTO entry VALUES (3), (2); INSERT INTO entry VALUES (4)',
      "INSERT INTO f(rowid, a) VALUES (1, 'y')",
      'INSERT INTO box VALUES (1, 0, 1)',
      'INSERT INTO box VALUES (2, 3, 1)',
      'SELECT * FROM t',
    ],
  },
  {
    name: 'a key that is kept beside a trigger that raises',
    setup: restrictedTables,
    statements: [
      'DELETE FROM p WHERE id = 3',
      'UPDATE p SET code = 41 WHERE id = 4',
      'DELETE FROM q',
      'DELETE FROM p WHERE id = 1',
      'INSERT INTO child VALUES (99, NULL)',
      'UPDATE p SET id = 33 WHERE id = 3',
      'SELECT * FROM p',
    ],
  },
  // SQLite carries the key out as RAISE(ABORT), so no clause of the statement decides what it undoes.
  ...conflictActions.map((action) => ({
    name: `a key that is kept, OR ${action}`,
    setup: [
      ...restrictedTables,
      `CREATE TRIGGER nested AFTER INSERT ON log BEGIN
         UPDATE OR ${action} p SET code = code + 100 WHERE id >= new.what;
         DELETE FROM p WHERE id >= new.what;
       END`,
      'CREATE TRIGGER outer_one AFTER UPDATE ON q BEGIN INSERT INTO log VALUES (new.id); END',
    ],
    statements: [
      'BEGIN',
      "INSERT INTO log VALUES (100), ('200')",
      `UPDATE OR ${action} p SET code = code + 1`,
      'SELECT * FROM p',
      `INSERT OR ${action} INTO log VALUES (300), (2)`,
      'SELECT * FROM log',
      `UPDATE OR ${action} q SET id = 2`,
      'SELECT * FROM p',
      `REPLACE INTO p VALUES (3, 7)`,
      `INSERT OR ${action} INTO p VALUES (5, 50), (3, 8)`,
      'SELECT * FROM p, q',
      'COMMIT',
    ],
  })),
];

export const connectionConstraintCases = createTopicCases({
  subject: 'a broken constraint',
  firstSeed: 0,
  topics: topics,
  check: compareConnectionTopic,
});
