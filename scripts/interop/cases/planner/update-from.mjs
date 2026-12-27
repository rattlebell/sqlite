import { LOG, clauses, createChangeCases, noteBy, takeBack, withCounters } from '../../planner/change-topics.mjs';

// UPDATE with FROM, on both sides: the ways to the joined rows, and the rows of each table behind the change.

const sources = [
  'CREATE TABLE s(k INT, v, w)', 'CREATE INDEX by_k ON s(k)',
  "INSERT INTO s VALUES (1, 'one', 5), (2, 'two', 6), (2, 'again', 7), (4, 4.0, 8), (9, 'none', 9), (NULL, 0, 0)",
  'CREATE TABLE o(k INTEGER PRIMARY KEY, z)', "INSERT INTO o VALUES (1, 'first'), (2, 'second'), (5, 'fifth')",
  'CREATE VIEW sums AS SELECT k, count(*) AS n, total(w) AS w FROM s GROUP BY k',
  'CREATE VIEW plain AS SELECT k, v FROM s WHERE k IS NOT NULL',
];

// What stands behind FROM beside one table, over a table t(a, b, c) with the key a.
const joinedUpdates = [
  'UPDATE t SET b = v, c = z FROM s, o WHERE s.k = a AND o.k = a',
  'UPDATE t SET b = v, c = z FROM s, o WHERE s.k = a AND o.k = s.k RETURNING *',
  'UPDATE t SET b = v FROM s JOIN o USING (k) WHERE k = a',
  'UPDATE t SET b = v FROM s NATURAL JOIN o WHERE o.k = a',
  'UPDATE t SET b = v, c = z FROM s LEFT JOIN o ON o.k = s.k WHERE s.k = a',
  'UPDATE t SET b = v, c = z FROM s RIGHT JOIN o ON o.k = s.k WHERE o.k = a',
  'UPDATE t SET b = v, c = z FROM s FULL JOIN o ON o.k = s.k WHERE ifnull(s.k, o.k) = a',
  'UPDATE t SET b = v, c = z FROM s CROSS JOIN o WHERE s.k = a AND o.k > a',
  'UPDATE t SET b = x.v || y.v FROM s AS x, s AS y, o WHERE x.k = a AND y.k = x.k AND o.k = y.k',
  'UPDATE t SET b = other.b, c = z FROM t AS other, o WHERE other.a = t.a + 1 AND o.k = other.a',
  'UPDATE t SET b = v FROM (s, o) WHERE s.k = a AND o.k = a',
  'UPDATE t SET b = v FROM (s JOIN o ON s.k = o.k) WHERE s.k = a',
  'UPDATE t SET b = v FROM s, o',
  'UPDATE t SET b = v FROM s, o WHERE 0',
  'UPDATE t SET b = k FROM s, o WHERE s.k = a',

  'UPDATE t SET b = n FROM sums WHERE k = a',
  'UPDATE t SET b = n, a = a + 10 FROM sums WHERE sums.k = t.a RETURNING a, b, c',
  'UPDATE t SET b = v FROM plain WHERE k = a',
  'UPDATE t SET b = n FROM sums AS x WHERE x.k > a',
  'UPDATE t SET b = n || z FROM sums, o WHERE sums.k = a AND o.k = a',
  'UPDATE t SET b = n FROM sums WHERE k = a AND n > 1',
  'UPDATE t SET b = n FROM sums ORDER BY k LIMIT 1',

  'UPDATE t SET b = q.v FROM (SELECT * FROM s) AS q WHERE q.k = a',
  'UPDATE t SET b = m FROM (SELECT k, max(v) AS m FROM s GROUP BY k) WHERE k = a',
  'UPDATE t SET b = q.b FROM (SELECT a, b FROM t ORDER BY b DESC) AS q WHERE q.a = t.a + 1',
  'UPDATE t SET b = q.v FROM (SELECT k, v FROM s ORDER BY w DESC LIMIT 2) AS q WHERE q.k < a',
  'UPDATE t SET b = q.k FROM (SELECT DISTINCT k FROM s) AS q WHERE q.k IS a',
  'UPDATE t SET b = q.k FROM (SELECT k FROM s UNION SELECT k FROM o) AS q WHERE q.k = a',
  'UPDATE t SET b = q.k FROM (SELECT k FROM s UNION ALL SELECT k + 1 FROM o) AS q WHERE q.k = a',
  'UPDATE t SET b = q.k FROM (SELECT t.a AS k) AS q',
  "UPDATE t SET b = 'x' FROM (SELECT 1)",
  "UPDATE t SET b = 'x' FROM (SELECT 1 WHERE 0)",
  'UPDATE t SET b = column2 FROM (VALUES (1, 5), (2, 6), (2, 7)) WHERE column1 = a',
  'UPDATE t SET b = value FROM json_each(\'[7,8,9]\') WHERE key = a',
  'UPDATE t SET b = value FROM s, json_each(\'[7,8,9]\') WHERE key = a AND s.k = a',

  'WITH q(k, v) AS (SELECT k, v FROM s) UPDATE t SET b = v FROM q WHERE k = a',
  `WITH q AS (SELECT k, max(w) AS m FROM s GROUP BY k)
    UPDATE t SET b = x.m + y.m FROM q AS x, q AS y WHERE x.k = a AND y.k = 1`,
  `WITH RECURSIVE r(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM r WHERE i < 9)
    UPDATE t SET b = i, c = 'r' FROM r WHERE i % 5 = a RETURNING *`,

  // Queries around the joined rows.
  'UPDATE t SET b = (SELECT max(z) FROM o WHERE o.k <= s.k) FROM s WHERE s.k = a',
  'UPDATE t SET b = (SELECT n FROM sums WHERE sums.k = o.k) FROM s, o WHERE s.k = a AND o.k = a',
  'UPDATE t SET (b, c) = (SELECT n, w FROM sums WHERE sums.k = s.k) FROM s WHERE s.k = a',
  'UPDATE t SET b = v FROM s WHERE k = a AND k IN (SELECT k FROM o)',
  'UPDATE t SET b = v FROM s WHERE k = a AND EXISTS (SELECT 1 FROM o WHERE o.k = s.k AND o.k = t.a)',
  'UPDATE t SET b = (SELECT count(*) FROM t) FROM s, o WHERE s.k = a AND o.k = a RETURNING b, (SELECT count(*) FROM t)',
  'UPDATE t SET b = max(n) FROM sums WHERE k = a',
  'UPDATE t SET b = max(v) FROM s, o WHERE s.k = a AND o.k = a RETURNING *',
  'UPDATE t SET b = max(v) FROM s, o WHERE s.k = a AND 0 RETURNING *',
  'UPDATE t SET b = n FROM sums, missing WHERE k = a',
  'UPDATE t SET b = missing FROM sums, o WHERE sums.k = a',
];

const writeRepeatedAssignments = (count) => Array.from({ length: count }, (_, i) => `b = w + ${i}`).join(', ');

const topics = [
  ...[
    { name: 'a table with a rowid', table: 't(a INTEGER PRIMARY KEY, b, c)' },
    { name: 'a table with a key beside its rowid', table: 't(a INT PRIMARY KEY, b, c)' },
    { name: 'a table WITHOUT ROWID', table: 't(a INT, b, c, PRIMARY KEY (a)) WITHOUT ROWID' },
  ].map(({ name, table }) => ({
    name: `what stands behind FROM of an UPDATE of ${name}`,
    setup: [
      `CREATE TABLE ${table}`, "INSERT INTO t VALUES (1, 10, 'x'), (2, 20, 'y'), (3, 30, 'z'), (4, 40, NULL)",
      'CREATE INDEX by_b ON t(b)', ...sources,
    ],
    statements: takeBack(joinedUpdates),
  })),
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
      'CREATE VIEW shown AS SELECT * FROM t',
      'CREATE TRIGGER updates INSTEAD OF UPDATE ON shown BEGIN UPDATE t SET b = new.b WHERE a = old.a; END',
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
      // Aggregates of the joined rows that nobody computes, so they leave the rows as they are.
      ...['t', 'shown'].flatMap((target) =>
        ['(SELECT max(s.k) NOT IN ())', '(SELECT 1 OR max(s.k))', '(SELECT 0 AND max(s.k)) IS 0'].flatMap((condition) => [
          `UPDATE ${target} SET b = v FROM s WHERE k = a AND ${condition}`,
          `UPDATE ${target} SET b = max(v) FROM s WHERE k = a AND ${condition} RETURNING *`,
        ])),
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
      noteBy('before_b', 'BEFORE UPDATE OF b', "old.b || '>' || new.b, new.c, NULL"),
      noteBy('after_any', 'AFTER UPDATE', "old.a || '>' || new.a, new.b, NULL"),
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
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE)', 'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3)',
      'CREATE TABLE cascades(x REFERENCES t(b) ON UPDATE CASCADE)', 'INSERT INTO cascades VALUES (1), (2), (2)',
      'CREATE TABLE refuses(x REFERENCES t(a))', 'INSERT INTO refuses VALUES (3)',
      'CREATE TABLE s(k, v)', 'INSERT INTO s VALUES (1, 10), (2, 20), (3, 30)',
    ],
    tables: ['t', 'cascades'],
    statements: ['PRAGMA foreign_keys = 1', ...takeBack([
      'UPDATE t SET b = v FROM s WHERE k = a',
      'UPDATE t SET a = v FROM s WHERE k = a AND k < 3',
      'UPDATE t SET a = v FROM s WHERE k = a',
      'UPDATE cascades SET x = b FROM t WHERE a = 3',
      'UPDATE cascades SET x = v FROM s WHERE k = x',
    ])],
  },
  {
    name: 'the counters behind an UPDATE FROM',
    isPlanLeftOut: true,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b)', 'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3)',
      'CREATE TABLE s(k, v)', 'INSERT INTO s VALUES (1, 10), (2, 20), (2, 21)',
    ],
    statements: withCounters([
      'UPDATE t SET b = v FROM s WHERE k = a',
      'UPDATE t SET a = a + 10 FROM s WHERE k = a RETURNING changes(), total_changes()',
      'UPDATE t SET b = 0 FROM s WHERE 0',
      'UPDATE t SET b = total_changes() FROM s',
    ]),
  },
  {
    // The query of such an UPDATE has at most 2000 columns: what finds the row, and each assigned value.
    name: 'UPDATE FROM at the limit on columns',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b)', 'INSERT INTO t VALUES (1, 1), (2, 2)',
      'CREATE TABLE keyed(a, b, c, PRIMARY KEY (a, c)) WITHOUT ROWID', 'INSERT INTO keyed VALUES (1, 1, 1), (2, 2, 2)',
      'CREATE VIEW v AS SELECT a, b FROM t', 'CREATE TRIGGER changes_v INSTEAD OF UPDATE ON v BEGIN SELECT 1; END',
      'CREATE TABLE s(k, w)', 'INSERT INTO s VALUES (1, 10), (2, 20)',
    ],
    tables: ['t', 'keyed'],
    statements: takeBack([
      `UPDATE t SET ${writeRepeatedAssignments(1999)} FROM s WHERE k = a`,
      `UPDATE t SET ${writeRepeatedAssignments(2000)} FROM s WHERE k = a`,
      `UPDATE keyed SET ${writeRepeatedAssignments(1998)} FROM s WHERE k = a`,
      `UPDATE keyed SET ${writeRepeatedAssignments(1999)} FROM s WHERE k = a`,
      `UPDATE v SET ${writeRepeatedAssignments(1998)} FROM s WHERE k = a RETURNING *`,
      `UPDATE v SET ${writeRepeatedAssignments(1999)} FROM s WHERE k = a`,
      `UPDATE t SET ${writeRepeatedAssignments(1999)}, missing = 1 FROM s`,
      `UPDATE t SET ${writeRepeatedAssignments(2000)} FROM missing`,
      `UPDATE t SET ${writeRepeatedAssignments(1999)}, b = missing FROM s`,
      `UPDATE t SET ${writeRepeatedAssignments(2000)}`.replaceAll('w', 'a'),
    ]),
  },
];

export const plannerUpdateFromCases = createChangeCases(topics);
