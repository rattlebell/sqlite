import { clauses, createChangeCases } from '../../planner/change-topics.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';

// INSERT into a view with INSTEAD OF triggers, on both sides: what the triggers see of a row, what they do with it, and
// what RETURNING gives of it. Left out until the planner plans them: UPDATE and DELETE of a view, and a query behind
// FROM.

const LOG = 'CREATE TABLE log(id INTEGER PRIMARY KEY, what, a, b, c)';

const noteBy = (name, values, event = 'INSTEAD OF INSERT ON v') =>
{
  return `CREATE TRIGGER ${name} ${event} BEGIN INSERT INTO log(what, a, b, c) VALUES ('${name}', ${values}); END`;
};

// Each statement behind the others and taken back, so that it finds the rows of the setup.
const takeBack = (statements) => statements.flatMap((sql) => ['BEGIN', sql, 'ROLLBACK']);

const typesOf = 'typeof(a), typeof(b), typeof(c)';

const topics = [
  {
    name: 'INSERT into a view with columns of each type',
    setup: [
      'CREATE TABLE t(a INT, b TEXT, c REAL DEFAULT 5 NOT NULL)', 'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2)',
      'CREATE VIEW v AS SELECT a, b, c FROM t', LOG,
      noteBy('notes', 'new.a, new.b, new.c'),
      noteBy('notes_types', 'typeof(new.a), typeof(new.b), typeof(new.c)'),
      noteBy('computes', "new.a || '', new.b = 5, new.c + 1"),
    ],
    tables: ['t', 'log'],
    statements: takeBack([
      'INSERT INTO v VALUES (5, 5, 5)',
      'INSERT INTO v VALUES (5, 5, 5.0)',
      "INSERT INTO v VALUES ('5', '5', '5')",
      'INSERT INTO v VALUES (5, 5, 5), (6, 6, 6.5), (NULL, NULL, NULL), (7, 7, 9007199254740993)',
      'INSERT INTO v(c, a) VALUES (7.5, 8)',
      'INSERT INTO v(b) VALUES (7)',
      'INSERT INTO v DEFAULT VALUES',
      'INSERT INTO v DEFAULT VALUES RETURNING *',
      'INSERT INTO v SELECT a + 10, b, a / 2.0 FROM t',
      'INSERT INTO v SELECT * FROM t ORDER BY a DESC LIMIT 1',
      'INSERT INTO v SELECT a, b, c FROM t WHERE 0',
      'INSERT INTO v(a) VALUES (1), (2) RETURNING *, changes(), total_changes()',
      'INSERT INTO v VALUES (1, 2)',
      'INSERT INTO v VALUES (1, 2, 3, 4)',
      'INSERT INTO v(missing) VALUES (1)',
      `INSERT INTO v VALUES (1, ${FAILING}, 3)`,
      'INSERT INTO v VALUES (1, 2, 3) RETURNING rowid',
      'INSERT INTO v VALUES (1, 2, 3) ON CONFLICT DO NOTHING',
      'INSERT INTO v VALUES (1, 2, 3) ON CONFLICT(a) DO NOTHING',
    ]),
  },
  {
    // Nothing converts a value on its way, but a result of type REAL.
    name: 'RETURNING of an INSERT into a view',
    setup: [
      'CREATE TABLE t(a INT, b TEXT, c REAL)', 'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2)',
      'CREATE VIEW v AS SELECT a, b, c FROM t', LOG, noteBy('notes', 'new.a, new.b, new.c || typeof(new.c)'),
    ],
    tables: ['log'],
    statements: takeBack([
      'INSERT INTO v VALUES (5, 5, 5) RETURNING *',
      `INSERT INTO v VALUES (5, 5, 5) RETURNING ${typesOf}`,
      `INSERT INTO v VALUES ('5', '5', '5') RETURNING a, b, c, ${typesOf}`,
      'INSERT INTO v VALUES (5, 5, 5) RETURNING c, +c, c + 0, (c), c COLLATE nocase, CAST(c AS REAL), max(c, 1)',
      'INSERT INTO v SELECT a, b, a FROM t RETURNING c, c || a',
      'INSERT INTO v VALUES (1, 2, 3) RETURNING json(b), json(a || b)',
      "INSERT INTO v VALUES (1, 'x', 3) RETURNING json(b)",
      "INSERT INTO v VALUES (1, 1, 3), (1, 'x', 3) RETURNING json(b)",
    ]),
  },
  {
    name: 'INSERT into a view with a rowid',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', 'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2)',
      'CREATE VIEW v AS SELECT a, b, c FROM t', LOG, noteBy('notes', 'new.a, new.b, new.c'),
    ],
    tables: ['t', 'log'],
    statements: takeBack([
      'INSERT INTO v(rowid, a) VALUES (5, 6)',
      'INSERT INTO v(rowid, a) VALUES (NULL, 6)',
      "INSERT INTO v(rowid, a) VALUES ('x', 6)",
      "INSERT INTO v(rowid, a) VALUES ('7', 6)",
      'INSERT INTO v(rowid, a) VALUES (1.5, 6)',
      "INSERT INTO v(oid, a) VALUES (1, 1), ('x', 6)",
      'INSERT INTO v(_rowid_, a) SELECT b, a FROM t',
      'INSERT INTO v(a, rowid) VALUES (1, 2) RETURNING *',
    ]),
  },
  {
    name: 'the triggers behind an INSERT into a view',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE)', 'CREATE TABLE u(a, c)',
      'INSERT INTO t VALUES (1, 1), (2, 2)', 'INSERT INTO u VALUES (1, 10), (2, 20)',
      'CREATE VIEW v AS SELECT t.a AS a, b, c FROM t JOIN u ON t.a = u.a', LOG,
      `CREATE TRIGGER splits INSTEAD OF INSERT ON v WHEN new.a IS NOT 9
        BEGIN INSERT INTO t VALUES (new.a, new.b); INSERT INTO u VALUES (new.a, new.c); END`,
      `CREATE TRIGGER skips INSTEAD OF INSERT ON v WHEN new.b = 'skip' BEGIN SELECT RAISE(IGNORE); END`,
      `CREATE TRIGGER fails INSTEAD OF INSERT ON v WHEN new.b = 'fail' BEGIN SELECT RAISE(FAIL, 'refused'); END`,
      noteBy('notes', 'new.a, changes(), last_insert_rowid()'),
      noteBy('notes_t', 'new.a, new.b, new.rowid', 'AFTER INSERT ON t'),
    ],
    tables: ['t', 'u', 'log'],
    statements: takeBack([
      'INSERT INTO v VALUES (3, 3, 30)',
      'INSERT INTO v VALUES (3, 3, 30), (9, 9, 90), (4, 4, 40) RETURNING a, c',
      "INSERT INTO v VALUES (3, 'skip', 1), (4, 'x', 2) RETURNING *",
      "INSERT INTO v VALUES (3, 3, 1), (4, 'fail', 2), (5, 5, 5) RETURNING *",
      'INSERT INTO v SELECT a + 10, b + 10, c FROM t JOIN u USING (a)',
      'INSERT INTO v SELECT a + 1, b + 1, 1 FROM t',
      ...clauses.map((clause) => `INSERT${clause} INTO v VALUES (3, 3, 1), (4, 1, 2), (1, 5, 3) RETURNING *`),
    ]),
  },
  {
    name: 'the counters behind an INSERT into a view',
    isPlanLeftOut: true,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b)', 'INSERT INTO t VALUES (1, 1), (2, 2)',
      'CREATE VIEW v AS SELECT * FROM t',
      'CREATE TRIGGER x INSTEAD OF INSERT ON v BEGIN INSERT INTO t VALUES (new.a, new.b), (NULL, 0); END',
      'CREATE VIEW idle AS SELECT 1 AS a', 'CREATE TRIGGER y INSTEAD OF INSERT ON idle BEGIN SELECT 1; END',
    ],
    statements: [
      'SELECT changes(), total_changes(), last_insert_rowid()',
      'INSERT INTO v VALUES (10, 1), (20, 2)',
      'SELECT changes(), total_changes(), last_insert_rowid()',
      'INSERT INTO idle VALUES (5), (6) RETURNING a, changes(), total_changes()',
      'SELECT changes(), total_changes(), last_insert_rowid()',
    ],
  },
  {
    name: 'a view within the trigger of a view',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b REAL)', 'CREATE TEMP TABLE kept(a, b)',
      'CREATE VIEW inner_view AS SELECT a, b FROM t', 'CREATE VIEW v AS SELECT a, b, b AS c FROM inner_view', LOG,
      `CREATE TRIGGER x INSTEAD OF INSERT ON v
        BEGIN INSERT INTO inner_view VALUES (new.a, new.c); INSERT INTO inner_view(b) SELECT b FROM t; END`,
      `CREATE TRIGGER y INSTEAD OF INSERT ON inner_view BEGIN INSERT INTO t VALUES (new.a, new.b);
        INSERT INTO log(what, a, b, c) VALUES ('inner', new.a, new.b, typeof(new.b)); END`,
      'CREATE TEMP VIEW passing AS SELECT * FROM main.t',
      'CREATE TEMP TRIGGER z INSTEAD OF INSERT ON passing BEGIN INSERT INTO kept VALUES (new.a, new.b); END',
      'CREATE TEMP TRIGGER z2 INSTEAD OF INSERT ON main.v BEGIN INSERT INTO kept VALUES (new.b, new.c); END',
    ],
    tables: ['t', 'kept', 'log'],
    statements: [
      'INSERT INTO v VALUES (5, 6.5, 7.5)',
      'INSERT INTO v VALUES (1, 2.0, 3.0), (2, 3.5, 4.5) RETURNING a, b, c, typeof(b)',
      'INSERT INTO passing VALUES (1, 2.5)',
      'INSERT INTO passing SELECT * FROM t',
    ],
  },
  {
    // A view gives each column the type of what it shows.
    name: 'the types of the columns of a view',
    setup: [
      'CREATE TABLE t(a REAL, b INT)',
      `CREATE VIEW v(kept, signed, converted, collated, grouped, computed, whole)
        AS SELECT a, +a, CAST(b AS REAL), a COLLATE nocase, (a), a + b, b FROM t`,
      'CREATE TABLE log(id INTEGER PRIMARY KEY, x)',
      `CREATE TRIGGER x INSTEAD OF INSERT ON v BEGIN
        INSERT INTO log(x) VALUES (new.kept), (new.signed), (new.converted), (new.collated), (new.grouped),
          (new.computed), (new.whole), (typeof(new.computed)); END`,
    ],
    tables: ['log'],
    statements: [
      'INSERT INTO v VALUES (1, 2, 3, 4, 5, 6, 7) RETURNING *',
      "INSERT INTO v VALUES ('1', '2', '3', '4', '5', '6', '7') RETURNING *",
      'INSERT INTO v(computed) VALUES (3) RETURNING computed / 2, kept',
    ],
  },
  {
    name: 'a view without a trigger for INSERT',
    setup: [
      'CREATE TABLE t(a)', 'CREATE VIEW v AS SELECT a FROM t', 'CREATE VIEW w AS SELECT a FROM t',
      'CREATE TRIGGER x INSTEAD OF DELETE ON v BEGIN SELECT 1; END',
    ],
    statements: ['INSERT INTO v VALUES (1)', 'INSERT INTO w VALUES (1)', 'INSERT INTO w SELECT 1 RETURNING a'],
  },
];

export const plannerViewInsertCases = createChangeCases(topics);
