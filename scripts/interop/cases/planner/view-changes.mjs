import {
  LOG, clauses, createChangeCases, noteBy, queriedTables, takeBack, withCounters,
} from '../../planner/change-topics.mjs';
import { withReusedSets } from '../../planner/plan-lines.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';

// UPDATE and DELETE of a view with INSTEAD OF triggers, on both sides: which rows of the view the triggers see, what
// they do with them, and what RETURNING gives.

// The triggers that note each change of the view v, and carry it out on the table t.
const passOn = [
  noteBy('notes_update', 'INSTEAD OF UPDATE', "old.a || '>' || new.a, old.b || '>' || new.b, new.c", 'v'),
  noteBy('notes_delete', 'INSTEAD OF DELETE', 'old.a, old.b, old.c', 'v'),
  `CREATE TRIGGER updates INSTEAD OF UPDATE ON v
    BEGIN UPDATE t SET a = new.a, b = new.b, c = new.c WHERE a = old.a; END`,
  'CREATE TRIGGER deletes INSTEAD OF DELETE ON v BEGIN DELETE FROM t WHERE a = old.a; END',
];

// Statements over a view v(a, b, c), whose rows have the keys 1 to 4 in a.
const listChanges = () =>
{
  return [
    'UPDATE v SET b = b + 1',
    'UPDATE v SET b = c, c = b WHERE a > 1',
    'UPDATE v SET a = a + 10 WHERE a IN (1, 3)',
    'UPDATE v SET b = 0 WHERE b > 15 RETURNING *',
    'UPDATE v SET b = 0 WHERE a = 2 RETURNING a, b, v.c',
    'UPDATE v SET b = 0 WHERE 0 RETURNING *',
    'UPDATE v SET (b, c) = (a, a + 1)',
    "UPDATE v SET b = '7', c = '8', a = '9' WHERE a = 1 RETURNING typeof(a), typeof(b), typeof(c)",
    'UPDATE v AS w SET b = w.a WHERE w.a < 3 RETURNING w.b',
    'UPDATE v SET b = 1, b = 2',
    'UPDATE v SET b = (1, 2), b = (SELECT max(z) FROM u), b = 1',
    'UPDATE v SET (b, c) = (SELECT 1), c = 2, b = 1',
    'UPDATE v SET (b, c) = (SELECT max(z), min(z) FROM u), b = 1',
    'UPDATE v SET missing = 1',
    'UPDATE v SET b = 1 WHERE missing = 1',
    'UPDATE v SET b = 1 RETURNING missing',
    'UPDATE v SET b = 1 WHERE rowid = 1',
    'UPDATE v SET rowid = 1',
    `UPDATE v SET b = ${FAILING} WHERE a = 3`,
    'DELETE FROM v',
    'DELETE FROM v WHERE a = 2',
    'DELETE FROM v WHERE a = 2 RETURNING *',
    'DELETE FROM v WHERE b > 10 AND c < 4 RETURNING a, typeof(c)',
    'DELETE FROM v WHERE a = 1 OR b = 20',
    'DELETE FROM v RETURNING (SELECT count(*) FROM t)',
    `DELETE FROM v WHERE ${FAILING}`,

    // Queries in the values and in the condition.
    'UPDATE v SET b = (SELECT max(y) FROM u WHERE x = a)',
    'UPDATE v SET (b, c) = (SELECT y, z FROM u WHERE x = v.a ORDER BY y LIMIT 1)',
    'UPDATE v SET b = (SELECT sum(b) FROM t) WHERE a > 1',
    'UPDATE v SET b = 0 WHERE a IN (SELECT x FROM u)',
    'UPDATE v SET b = 0 WHERE EXISTS (SELECT 1 FROM u WHERE x = v.a AND z > 10) RETURNING (SELECT sum(b) FROM t)',
    'UPDATE v SET b = 0 WHERE b = (SELECT max(b) FROM v)',
    'DELETE FROM v WHERE a IN (SELECT x FROM u WHERE z IS NOT NULL)',
    'DELETE FROM v WHERE a > (SELECT min(a) FROM v)',
    'WITH w AS (SELECT max(x) AS m FROM u) UPDATE v SET b = (SELECT m FROM w) WHERE a < (SELECT m FROM w)',
    'WITH w AS (SELECT x FROM u) DELETE FROM v WHERE a IN w',

    // What an UPDATE joins to the view.
    'UPDATE v SET b = y FROM u WHERE x = a',
    'UPDATE v SET b = y, a = a + 20 FROM u WHERE x = v.a RETURNING a, b, c',
    'UPDATE v SET b = o.b FROM t AS o WHERE o.a = v.a + 1',
    'UPDATE v SET b = o.b FROM v AS o WHERE o.a = v.a + 1',
    'UPDATE v SET b = n FROM (SELECT x, count(*) AS n FROM u GROUP BY x) AS q WHERE q.x = v.a',
    'UPDATE v SET b = u.y || o.c FROM u, t AS o WHERE u.x = v.a AND o.a = u.x',
    'WITH w AS (SELECT x, max(z) AS m FROM u GROUP BY x) UPDATE v SET c = m FROM w WHERE w.x = v.a RETURNING *',
    'UPDATE v SET b = max(y) FROM u WHERE x = v.a',
    'UPDATE v SET b = max(y) FROM u WHERE x = v.a AND 0',
    'UPDATE v SET b = y FROM u WHERE 0',
    'UPDATE v SET (b, c) = (VALUES (y, z), (3, 4)) FROM u WHERE x = v.a',
    'UPDATE v SET (a, b, c) = (SELECT x + 10, y, z) FROM u WHERE x = v.a',
    'UPDATE v SET b = 1, (c, a) = (SELECT max(o.b), x FROM t AS o WHERE o.a < x) FROM u WHERE x = v.a',
  ];
};

// Each way in which a view can give the rows of a table t(a, b, c).
const views = [
  { name: 'over a table', view: 'SELECT a, b, c FROM t' },
  { name: 'with a condition', view: 'SELECT a, b, c FROM t WHERE a < 4' },
  { name: 'in an order', view: 'SELECT a, b, c FROM t ORDER BY b DESC' },
  { name: 'with a limit', view: 'SELECT a, b, c FROM t ORDER BY a LIMIT 2 OFFSET 1' },
  { name: 'with aggregates', view: 'SELECT a, max(b) AS b, count(*) AS c FROM t GROUP BY a' },
  { name: 'over a join', view: 'SELECT t.a, y AS b, c FROM t LEFT JOIN u ON x = t.a' },
  { name: 'of two queries', view: 'SELECT a, b, c FROM t WHERE a > 2 UNION ALL SELECT a, b, c FROM t WHERE a < 3' },
  {
    // SQLite gathers the set of a condition again for the constants. The README of the planner tells of it under "The
    // set of an IN once more".
    name: 'of three queries',
    view: 'SELECT a, b, c FROM t WHERE a > 3 UNION ALL SELECT a, b, c FROM t WHERE a < 2 UNION ALL SELECT 3, 4, 5',
    toComparedPlan: withReusedSets,
  },
  { name: 'of two queries without duplicates', view: 'SELECT a, b, c FROM t UNION SELECT a, c, b FROM t' },
  { name: 'with a common table', view: 'WITH w AS (SELECT * FROM t) SELECT a, b, (SELECT max(c) FROM w) AS c FROM w' },
  { name: 'over a query', view: 'SELECT * FROM (SELECT a, b + 0 AS b, c FROM t ORDER BY c LIMIT 3)' },
];

const viewTopics = views.map(({ name, view, toComparedPlan }) => ({
  name: `changes of a view ${name}`,
  setup: [
    'CREATE TABLE t(a INTEGER PRIMARY KEY, b REAL, c TEXT)',
    'INSERT INTO t VALUES (1, 10, 1), (2, 20, 2), (3, 30.5, 3), (4, NULL, 4)',
    ...queriedTables, `CREATE VIEW v(a, b, c) AS ${view}`, LOG, ...passOn,
  ],
  tables: ['t', 'log'],
  statements: takeBack(listChanges()),
  toComparedPlan,
}));

const topics = [
  ...viewTopics,
  {
    name: 'changes of a view over a table WITHOUT ROWID',
    setup: [
      'CREATE TABLE t(a INT, b, c, PRIMARY KEY (b, a)) WITHOUT ROWID',
      'INSERT INTO t VALUES (1, 10, 1), (2, 20, 2), (3, 30.5, 3), (4, 40, 4)',
      ...queriedTables, 'CREATE VIEW v AS SELECT * FROM t', LOG, ...passOn,
    ],
    tables: ['t', 'log'],
    statements: takeBack(listChanges()),
  },
  {
    // SQLite writes a copy of the condition into the query of the view and asks the condition itself over the rows. It
    // counts the reads in there only behind the query, so a common table that the text reads once is a coroutine in the
    // copy and has its rows gathered behind it.
    name: 'common tables in the condition of a changed view',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b REAL, c TEXT)',
      'INSERT INTO t VALUES (1, 10, 1), (2, 20, 2), (3, 30.5, 3), (4, NULL, 4)',
      ...queriedTables, 'CREATE VIEW v AS SELECT * FROM t', LOG, ...passOn,
    ],
    tables: ['t', 'log'],
    statements: takeBack([
      ...['SELECT z FROM u', 'SELECT z FROM u LIMIT 3', 'SELECT z FROM u GROUP BY z'].flatMap((query) => [
        'DELETE FROM v WHERE (SELECT count(*) FROM q WHERE e > b) > 1',
        'DELETE FROM v WHERE b IN (SELECT e FROM q)',
        'DELETE FROM v WHERE b IN q RETURNING *',
        'DELETE FROM v WHERE a = 1 RETURNING (SELECT max(e) FROM q)',
        'DELETE FROM v WHERE b < (SELECT max(e) FROM q) RETURNING a, (SELECT min(e) FROM q)',
        'DELETE FROM v WHERE b < (SELECT max(e) FROM q) AND b > (SELECT min(e) FROM q)',
        'DELETE FROM v WHERE EXISTS (SELECT 1 FROM q AS x, q AS y WHERE x.e = b AND y.e > x.e)',
        'UPDATE v SET b = 0 WHERE EXISTS (SELECT 1 FROM q WHERE e = b)',
        'UPDATE v SET b = (SELECT max(e) FROM q)',
        'UPDATE v SET b = (SELECT max(e) FROM q) WHERE b < (SELECT max(e) FROM q)',
        'UPDATE v SET b = (SELECT max(e) FROM q WHERE e > b) WHERE a IN (SELECT e / 10 FROM q) RETURNING b, (SELECT 1 FROM q)',
        'UPDATE v SET b = e FROM q WHERE e = b + 10 AND a < (SELECT max(e) FROM q)',
      ].map((change) => `WITH q(e) AS (${query}) ${change}`)),
      'WITH q(e) AS (SELECT z FROM u), r(f) AS (SELECT max(e) FROM q) DELETE FROM v WHERE b < (SELECT f FROM r)',
      `WITH q(e) AS (SELECT z FROM u LIMIT 9), r(f) AS (SELECT e FROM q LIMIT 9)
        UPDATE v SET b = 0 WHERE (SELECT count(*) FROM r, q WHERE f > b AND e > b) > 1`,
      'WITH q(e) AS (SELECT z FROM u), r(f) AS (SELECT e FROM q) UPDATE v SET b = (SELECT max(e) FROM q) WHERE b IN r',
      'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3) DELETE FROM v WHERE a IN n',
      'DELETE FROM v WHERE b < (WITH q(e) AS (SELECT z FROM u LIMIT 9) SELECT max(e) FROM q)',
      `DELETE FROM v WHERE b < (WITH q(e) AS (SELECT z FROM u LIMIT 9) SELECT max(x.e + y.e) FROM q AS x, q AS y)`,
    ]),
  },
  {
    // The old row is what the view shows, and the new one is converted to the types of its columns.
    name: 'the types of a changed row of a view',
    setup: [
      'CREATE TABLE t(a INT, b TEXT, c REAL)', "INSERT INTO t VALUES (1, 1, 1), ('x', 'x', 'x'), (NULL, NULL, 2.5)",
      `CREATE VIEW v(whole, words, real, signed, cast_real, joined)
        AS SELECT a, b, c, +c, CAST(a AS REAL), a || b FROM t`, LOG,
      ...['whole', 'words', 'real', 'signed', 'cast_real', 'joined'].flatMap((column) => [
        noteBy(`${column}_updated`, 'INSTEAD OF UPDATE',
          `old.${column}, new.${column}, typeof(old.${column}) || typeof(new.${column})`, 'v'),
        noteBy(`${column}_deleted`, 'INSTEAD OF DELETE', `old.${column}, typeof(old.${column}), NULL`, 'v'),
      ]),
    ],
    tables: ['log'],
    statements: takeBack([
      'DELETE FROM v',
      'UPDATE v SET whole = 5, words = 5, real = 5, signed = 5, cast_real = 5, joined = 5',
      "UPDATE v SET whole = '5', words = '5', real = '5', signed = '5', cast_real = '5', joined = '5' RETURNING *",
      "UPDATE v SET whole = '5', words = 5, real = '5', signed = 5 FROM (SELECT 1) RETURNING *",
      'UPDATE v SET real = 5 WHERE real = 1 RETURNING real, typeof(real), real / 2',
      // In a column of reals an integer stays one until somebody reads the column itself.
      'UPDATE v SET real = 4 RETURNING typeof(real), coalesce(real, 7), real, coalesce(signed, 7)',
      'UPDATE v SET words = 4 RETURNING typeof(real), coalesce(real, 7), real, coalesce(cast_real, 7)',
      'UPDATE v SET real = n FROM (SELECT 4 AS n) RETURNING typeof(real), coalesce(real, 7), real',
      'UPDATE v SET words = n FROM (SELECT 4 AS n) RETURNING typeof(real), coalesce(real, 7), real',
      'DELETE FROM v RETURNING typeof(real), coalesce(real, 7), real',
      'UPDATE v SET words = 7 WHERE words = 1',
      'DELETE FROM v WHERE cast_real = 1 RETURNING *, typeof(cast_real)',
    ]),
  },
  {
    name: 'which triggers a change of a view sets off',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', 'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3)',
      'CREATE VIEW v AS SELECT * FROM t', LOG,
      noteBy('of_b', 'INSTEAD OF UPDATE OF b', 'new.a, new.b, new.c', 'v'),
      noteBy('of_c', 'INSTEAD OF UPDATE OF c, a', 'new.a, new.b, new.c', 'v'),
      `CREATE TRIGGER when_queried INSTEAD OF UPDATE ON v WHEN (SELECT count(*) FROM log) > 2
        BEGIN INSERT INTO log(what, a) SELECT 'queried', max(id) FROM log; END`,
      `CREATE TRIGGER skips INSTEAD OF UPDATE ON v WHEN old.a = 2 AND new.b = 20 BEGIN SELECT RAISE(IGNORE); END`,
      `CREATE TRIGGER refuses INSTEAD OF DELETE ON v WHEN old.a = 3 BEGIN SELECT RAISE(FAIL, 'refused'); END`,
      noteBy('goes', 'INSTEAD OF DELETE', 'old.a, changes(), last_insert_rowid()', 'v'),
    ],
    tables: ['log'],
    statements: takeBack([
      'UPDATE v SET b = 5', 'UPDATE v SET c = 5', 'UPDATE v SET a = 5', 'UPDATE v SET b = 5, c = 6',
      'UPDATE v SET b = a * 10 RETURNING a, b', 'DELETE FROM v WHERE a < 3 RETURNING a', 'DELETE FROM v RETURNING a',
    ]),
  },
  {
    // SQLite takes RETURNING for a trigger, so any other one of the view is enough beside it. A program can then change
    // the same view by the same event, which does nothing. No value is converted for RETURNING alone.
    name: 'changes of a view that RETURNING alone waits for',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', 'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2)', LOG,
      'CREATE VIEW v(a, b, c) AS SELECT CAST(a AS TEXT), CAST(b AS REAL), c FROM t',
      `CREATE TRIGGER of_a INSTEAD OF UPDATE OF a ON v
        BEGIN INSERT INTO log(a) VALUES (new.a); UPDATE v SET c = abs(-9223372036854775807 - new.c); END`,
      'CREATE VIEW w AS SELECT * FROM t',
      `CREATE TRIGGER inserts INSTEAD OF INSERT ON w
        BEGIN INSERT INTO log(a) VALUES (new.a); UPDATE w SET b = 1; END`,
      'CREATE TRIGGER deletes INSTEAD OF DELETE ON w BEGIN INSERT INTO v(a) VALUES (old.a); END',
    ],
    tables: ['log'],
    statements: takeBack([
      'UPDATE v SET a = 5, c = 0', 'UPDATE v SET a = 5, c = 0 RETURNING *', 'UPDATE v SET a = 5, c = 1 RETURNING *',
      'UPDATE v SET a = 5, c = 0 FROM (SELECT 1) RETURNING *', 'UPDATE v SET b = 5', 'UPDATE v SET b = 5 RETURNING *',
      "UPDATE v SET b = '5', c = '5' RETURNING *", "UPDATE v SET b = '5' FROM (SELECT 1) RETURNING *",
      'UPDATE v SET b = a RETURNING *', 'DELETE FROM v', 'DELETE FROM v RETURNING *',
      'DELETE FROM v WHERE b > 1 RETURNING c', 'INSERT INTO v VALUES (1, 2, 3)',
      'INSERT INTO v VALUES (1, 2, 3) RETURNING *', 'INSERT INTO w VALUES (1, 2, 3) RETURNING *',
      'UPDATE w SET b = 5 RETURNING *', 'UPDATE w SET b = 5', 'DELETE FROM w RETURNING *', 'DELETE FROM w',
    ]),
  },
  {
    name: 'a constraint that fails behind the trigger of a view',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c NOT NULL)',
      'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3), (4, 4, 4)', 'CREATE VIEW v AS SELECT * FROM t', LOG,
      ...passOn,
    ],
    tables: ['t', 'log'],
    statements: clauses.flatMap((clause) =>
    {
      const updates = [
        `UPDATE${clause} v SET b = CASE a WHEN 3 THEN 1 ELSE a + 10 END RETURNING a, b`,
        `UPDATE${clause} v SET c = CASE a WHEN 3 THEN NULL ELSE 0 END`,
      ];

      const restored = 'INSERT OR REPLACE INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3), (4, 4, 4)';

      return [...takeBack(updates), ...updates.flatMap((sql) => [sql, 'DELETE FROM log', restored])];
    }),
  },
  {
    name: 'the counters behind changes of a view',
    isPlanLeftOut: true,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', 'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3)',
      'CREATE VIEW v AS SELECT * FROM t', LOG, ...passOn,
      'CREATE VIEW idle AS SELECT a FROM t', 'CREATE TRIGGER idles INSTEAD OF UPDATE ON idle BEGIN SELECT 1; END',
    ],
    statements: withCounters([
      'UPDATE v SET b = 5 WHERE a > 1',
      'UPDATE v SET b = changes() RETURNING changes(), total_changes()',
      'DELETE FROM v WHERE a = 1',
      'UPDATE idle SET a = 1 RETURNING a',
    ]),
  },
  {
    name: 'changes of a view within a trigger, and of a view over a view',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', 'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3)',
      'CREATE VIEW v AS SELECT * FROM t', LOG, ...passOn,
      'CREATE VIEW outer_view AS SELECT a, b + 1 AS b, c FROM v WHERE a > (SELECT min(a) FROM v)',
      `CREATE TRIGGER outer_updates INSTEAD OF UPDATE ON outer_view
        BEGIN UPDATE v SET b = new.b, c = old.b WHERE a = old.a; END`,
      `CREATE TRIGGER outer_deletes INSTEAD OF DELETE ON outer_view
        BEGIN DELETE FROM v WHERE a = old.a; UPDATE v SET b = q.n FROM (SELECT count(*) AS n FROM v) AS q; END`,
      'CREATE TABLE starter(x)',
      `CREATE TRIGGER starts AFTER INSERT ON starter
        BEGIN UPDATE v SET b = new.x WHERE a IN (SELECT a FROM t WHERE a < 3);
        DELETE FROM outer_view WHERE a = new.x; END`,
    ],
    tables: ['t', 'log'],
    statements: ['PRAGMA recursive_triggers = 0', 'PRAGMA recursive_triggers = 1'].flatMap((setting) => [
      setting,
      ...takeBack([
        'UPDATE outer_view SET b = b * 2', 'UPDATE outer_view SET b = 0 WHERE b = 3 RETURNING *',
        'DELETE FROM outer_view RETURNING *', 'DELETE FROM outer_view WHERE a = 2',
        'INSERT INTO starter VALUES (2)', 'INSERT INTO starter VALUES (2), (3)',
      ]),
    ]),
  },
  {
    name: 'a view without a trigger for the change',
    setup: [
      'CREATE TABLE t(a, b)', 'INSERT INTO t VALUES (1, 1)', 'CREATE VIEW v AS SELECT * FROM t',
      'CREATE VIEW w AS SELECT * FROM t', 'CREATE TRIGGER x INSTEAD OF UPDATE OF b ON v BEGIN SELECT 1; END',
      'CREATE TRIGGER y AFTER DELETE ON t BEGIN UPDATE w SET a = 1; END',
    ],
    statements: [
      'UPDATE v SET a = 1', 'UPDATE v SET b = 1', 'DELETE FROM v', 'UPDATE w SET a = 1', 'DELETE FROM w',
      'UPDATE w SET a = 1 FROM t', 'DELETE FROM w RETURNING a', 'DELETE FROM t',
    ],
  },
];

export const plannerViewChangeCases = createChangeCases(topics);
