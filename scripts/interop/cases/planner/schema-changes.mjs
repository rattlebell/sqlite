import assert from 'node:assert/strict';

import { expectAnswer } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { autoVacuumModes, withAutoVacuumModes } from '../../layouts.mjs';
import {
  compareDatabases, compareSchemaStatement, loadObjects, loadSchemaFormats, openInspectedSession,
} from '../../planner/databases.mjs';
import { createSessionCases } from '../../planner/random-sessions.mjs';
import { buildSessionStatement } from '../../planner/schema-statements.mjs';
import {
  askForMissingPart, compareStatement, PACKAGE_DATABASE, SQLITE_DATABASE, startDatabase,
} from '../../planner/sessions.mjs';
import { buildLongText, FAILING, MANY_ROWS } from '../../planner/sql-parts.mjs';
import { isPicked } from '../../random.mjs';
import { encodeStatement } from '../../syntax/questions.mjs';
import { createTopicCases } from '../../topics.mjs';

// CREATE, DROP, ALTER TABLE, and REINDEX on both sides, with the whole database behind each statement, down to the root
// of each tree and the count of the pages. The sessions at the end have their statements from a seed.

const SHOWN_LENGTH = 200;

// More trees than pages that the long rows of a topic leave.
const createdTables = Array.from({ length: 16 }, (_, i) => `CREATE TABLE created_${i}(a)`);

const topics = [
  {
    name: 'tables',
    statements: [
      'CREATE TABLE t(a, b)',
      'INSERT INTO t VALUES (1, 2)',
      'CREATE TABLE t(a)',
      'CREATE TABLE IF NOT EXISTS t(a)',
      'CREATE TABLE u(a INTEGER PRIMARY KEY, b UNIQUE, c, UNIQUE (c, b))',
      'INSERT INTO u VALUES (5, 1, 2), (3, 2, 2)',
      'INSERT INTO u VALUES (6, 1, 3)',
      'CREATE TABLE v(a TEXT PRIMARY KEY, b, UNIQUE (b)) WITHOUT ROWID',
      "INSERT INTO v VALUES ('x', 1), ('a', 2)",
      `CREATE TABLE w(a DEFAULT ${buildLongText(9000)} UNIQUE, b UNIQUE)`,
      'INSERT INTO w(b) VALUES (1)',
      'CREATE TABLE sqlite_x(a)',
      'CREATE TABLE x(a, a)',
      'CREATE TABLE g(a, b AS (a + 1), c AS (b * 2) STORED UNIQUE)',
      'INSERT INTO g VALUES (1), (2)',
      'CREATE TABLE s(a INT PRIMARY KEY, b ANY) STRICT',
      "INSERT INTO s VALUES (1, 'x')",
    ],
  },
  {
    name: 'tables with AUTOINCREMENT',
    statements: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY AUTOINCREMENT, b UNIQUE)',
      'INSERT INTO t(b) VALUES (1), (2)',
      'CREATE TABLE u(a INTEGER PRIMARY KEY AUTOINCREMENT)',
      'INSERT INTO u VALUES (70)',
      'DROP TABLE t',
      'DROP TABLE sqlite_sequence',
      'CREATE TABLE t(a INTEGER PRIMARY KEY AUTOINCREMENT, b UNIQUE)',
      'INSERT INTO t(b) VALUES (1), (2)',
      'ALTER TABLE u RENAME TO "v w"',
      'DROP TABLE "v w"',
    ],
  },
  {
    name: 'indexes over rows',
    statements: [
      'CREATE TABLE t(a, b TEXT, c REAL)',
      "INSERT INTO t VALUES (1, 'x', 1), (2, 'X', 2.5), (NULL, 'y', NULL), (NULL, 'z', 4), (1.0, 'q', 4)",
      'CREATE INDEX i ON t(a)',
      'CREATE INDEX i ON t(b)',
      'CREATE INDEX IF NOT EXISTS i ON t(b)',
      'CREATE INDEX j ON t(b COLLATE NOCASE DESC, c)',
      'CREATE UNIQUE INDEX k ON t(a)',
      'CREATE UNIQUE INDEX k ON t(b)',
      'CREATE UNIQUE INDEX l ON t(b COLLATE NOCASE)',
      'CREATE UNIQUE INDEX l ON t(a, c)',
      'CREATE UNIQUE INDEX m ON t(c) WHERE a IS NOT NULL',
      'CREATE UNIQUE INDEX n ON t(c)',
      'CREATE UNIQUE INDEX "it\'s" ON t(c + 1)',
      'CREATE INDEX o ON t(b || c, length(b)) WHERE c > 1',
      'CREATE INDEX p ON t(json(b))',
      'CREATE INDEX q ON missing(a)',
      'CREATE INDEX q ON t(missing)',
      "INSERT INTO t VALUES (7, 'new', 9)",
      'CREATE TABLE keyed(a, b, c, PRIMARY KEY (b DESC, a)) WITHOUT ROWID',
      "INSERT INTO keyed VALUES (1, 'x', 3), (2, 'x', 3), (1, 'y', 4)",
      'CREATE INDEX r ON keyed(c)',
      'CREATE UNIQUE INDEX s ON keyed(c)',
      'CREATE UNIQUE INDEX s ON keyed(c, a, b)',
      'CREATE TABLE computed(a, b AS (a * 2), c AS (a || b) STORED)',
      'INSERT INTO computed VALUES (1), (2), (3)',
      'CREATE UNIQUE INDEX u ON computed(b)',
      'CREATE INDEX v ON computed(c DESC, b) WHERE b <> 4',
      'DROP INDEX i',
      'DROP INDEX i',
      'DROP INDEX IF EXISTS i',
      'DROP INDEX j',
      'DROP INDEX sqlite_autoindex_keyed_1',
    ],
  },
  {
    name: 'objects that go',
    statements: [
      'CREATE TABLE a(x UNIQUE, y UNIQUE)',
      'CREATE TABLE b(x PRIMARY KEY) WITHOUT ROWID',
      'CREATE TABLE c(x, y)',
      'CREATE INDEX i ON c(y)',
      'CREATE INDEX j ON a(y, x)',
      'INSERT INTO a VALUES (1, 2), (3, 4)',
      'INSERT INTO b VALUES (1), (2)',
      `INSERT INTO c VALUES (1, ${buildLongText(20_000)}), (2, 'x')`,
      'DROP TABLE a',
      'DROP INDEX i',
      'CREATE TABLE d(x UNIQUE)',
      'CREATE INDEX i ON c(x)',
      'DROP TABLE c',
      'DROP TABLE c',
      'DROP TABLE IF EXISTS c',
      'DROP TABLE sqlite_schema',
      'DROP VIEW d',
      'DROP TABLE b',
      'DROP TABLE d',
    ],
  },
  {
    name: 'tables of queries',
    setup: [
      'CREATE TABLE source(a INTEGER PRIMARY KEY, b TEXT, c REAL, d)',
      "INSERT INTO source VALUES (1, 'x', 1, 5)",
    ],
    statements: [
      "INSERT INTO source VALUES (7, 'y', 2.5, NULL), (3, 'a', 3, x'00')",
      'CREATE TABLE t AS SELECT * FROM source',
      'CREATE TABLE t AS SELECT 1',
      'CREATE TABLE IF NOT EXISTS t AS SELECT 1',
      'CREATE TABLE u AS SELECT b, c + 1, d AS "a b", b FROM source WHERE +a > 1 ORDER BY b DESC',
      'CREATE TABLE v(x, y) AS SELECT 1, 2',
      "CREATE TABLE w AS VALUES (1, 'x'), (2, NULL)",
      'CREATE TABLE x AS SELECT a, d FROM source LIMIT 1 OFFSET 1',
      'CREATE TABLE y AS SELECT json(b) AS j FROM source WHERE b IS NOT NULL',
      'CREATE TABLE z AS SELECT 1 AS one WHERE 0',
      'CREATE TABLE self AS SELECT name, rootpage FROM sqlite_schema',
      'CREATE TABLE missing AS SELECT * FROM nothing',
    ],
  },
  {
    name: 'views and triggers',
    statements: [
      'CREATE TABLE t(a, b)',
      'INSERT INTO t VALUES (1, 2)',
      'CREATE VIEW v AS SELECT a FROM t',
      'CREATE VIEW v AS SELECT 1',
      'CREATE VIEW IF NOT EXISTS v AS SELECT 1',
      'CREATE VIEW w(x, "y z") AS SELECT a, b FROM t WHERE a > 0',
      'CREATE TRIGGER r AFTER INSERT ON t BEGIN DELETE FROM t WHERE a = new.a; END',
      'INSERT INTO t VALUES (3, 4)',
      'CREATE TRIGGER s INSTEAD OF UPDATE OF x ON w BEGIN SELECT 1; END',
      'CREATE TRIGGER r AFTER INSERT ON t BEGIN SELECT 1; END',
      'CREATE TRIGGER IF NOT EXISTS r AFTER INSERT ON t BEGIN SELECT 1; END',
      'CREATE TRIGGER q AFTER INSERT ON v BEGIN SELECT 1; END',
      'DROP TRIGGER missing',
      'CREATE INDEX i ON t(b)',
      'DROP VIEW w',
      'DROP TABLE t',
      'DROP VIEW v',
      'CREATE TABLE t(a)',
      'CREATE TRIGGER r AFTER DELETE ON t BEGIN SELECT 1; END',
      'DROP TRIGGER r',
    ],
  },
  {
    name: 'names that change',
    statements: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, "c d" CHECK ("c d" > 0))',
      "INSERT INTO t VALUES (1, 'x', 1), (2, 'y', 2)",
      'CREATE INDEX i ON t(b, "c d") WHERE "c d" > 1',
      'CREATE VIEW v AS SELECT t.a, t.b FROM t',
      'ALTER TABLE t RENAME TO u',
      'ALTER TABLE u RENAME COLUMN b TO e',
      'ALTER TABLE u RENAME "c d" TO f',
      'ALTER TABLE u RENAME COLUMN f TO e',
      'ALTER TABLE u RENAME COLUMN missing TO g',
      'ALTER TABLE u RENAME TO v',
      'ALTER TABLE v RENAME TO w',
      'ALTER TABLE missing RENAME TO w',
      'ALTER TABLE sqlite_schema RENAME TO w',
      'ALTER TABLE u RENAME TO "new ""name"',
      'SELECT * FROM "new ""name"',
    ],
  },
  {
    name: 'columns that come',
    statements: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE)',
      'ALTER TABLE t ADD COLUMN c NOT NULL',
      "INSERT INTO t VALUES (1, 'x', 1), (2, 'y', 2)",
      'ALTER TABLE t ADD COLUMN d',
      "ALTER TABLE t ADD COLUMN e TEXT NOT NULL DEFAULT 'q'",
      'ALTER TABLE t ADD COLUMN f NOT NULL',
      'ALTER TABLE t ADD COLUMN f UNIQUE',
      'ALTER TABLE t ADD COLUMN f PRIMARY KEY',
      'ALTER TABLE t ADD COLUMN f DEFAULT CURRENT_TIME',
      'ALTER TABLE t ADD COLUMN f DEFAULT (1 + abs(2))',
      'ALTER TABLE t ADD COLUMN f AS (a + 1) STORED',
      'ALTER TABLE t ADD COLUMN f AS (a + 1)',
      'ALTER TABLE t ADD COLUMN f',
      'ALTER TABLE t ADD COLUMN g AS (d) NOT NULL',
      'ALTER TABLE t ADD COLUMN g REAL DEFAULT 5 CHECK (g > 5)',
      'ALTER TABLE t ADD COLUMN g REAL DEFAULT 5 CHECK (g > 4)',
      'ALTER TABLE t ADD COLUMN h CHECK (a < 2)',
      'CREATE INDEX i ON t(g, e, f)',
      'INSERT INTO t(a, b, c) VALUES (3, 5, 6)',
      "UPDATE t SET e = 'r' WHERE a = 1",
      'CREATE TABLE keyed(a, b, PRIMARY KEY (b)) WITHOUT ROWID',
      'INSERT INTO keyed VALUES (1, 2)',
      'ALTER TABLE keyed ADD COLUMN c DEFAULT 5',
      'INSERT INTO keyed VALUES (1, 3, 4)',
      'CREATE TABLE typed(a INT) STRICT',
      'INSERT INTO typed VALUES (1)',
      // Two faults: the rows forbid the column, and its type is unknown.
      'ALTER TABLE typed ADD b "odd type"(1, 2) NOT NULL',
      "ALTER TABLE typed ADD COLUMN b INT DEFAULT 'x'",
      'ALTER TABLE typed ADD COLUMN b INT AS (a || 1)',
      'ALTER TABLE typed ADD COLUMN b TEXT AS (a || 1)',
      'ALTER TABLE typed ADD COLUMN c INT AS (b)',
      'CREATE VIEW v AS SELECT 1',
      'ALTER TABLE v ADD COLUMN c',
    ],
  },
  {
    name: 'columns that go',
    statements: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c REAL, d, e AS (d) STORED, f AS (d), g INT)',
      "INSERT INTO t VALUES (1, 'x', 1, 5, 7), (2, 'y', 2.5, NULL, 8), (3, 'z', NULL, x'00', 9)",
      'CREATE INDEX i ON t(g)',
      'ALTER TABLE t DROP COLUMN a',
      'ALTER TABLE t DROP COLUMN b',
      'ALTER TABLE t DROP COLUMN d',
      'ALTER TABLE t DROP COLUMN g',
      'ALTER TABLE t DROP COLUMN missing',
      'ALTER TABLE t DROP COLUMN f',
      'ALTER TABLE t DROP COLUMN e',
      'ALTER TABLE t DROP COLUMN d',
      'DROP INDEX i',
      'ALTER TABLE t DROP COLUMN g',
      'ALTER TABLE t ADD COLUMN h REAL DEFAULT 5',
      'ALTER TABLE t DROP COLUMN c',
      'CREATE TABLE keyed(a, b, c, d REAL, e, PRIMARY KEY (c, a)) WITHOUT ROWID',
      'INSERT INTO keyed VALUES (1, 2, 3, 4, 5), (1, 2, 4, 5.5, 6)',
      'CREATE INDEX j ON keyed(d)',
      'ALTER TABLE keyed DROP COLUMN c',
      'ALTER TABLE keyed DROP COLUMN b',
      'ALTER TABLE keyed DROP COLUMN e',
      'CREATE TABLE two(a INTEGER PRIMARY KEY, b)',
      'INSERT INTO two VALUES (5, 6), (7, 8)',
      'ALTER TABLE two DROP COLUMN b',
      'ALTER TABLE two DROP COLUMN a',
    ],
  },
  {
    name: 'constraints that come and go',
    statements: [
      'CREATE TABLE t(a, b NOT NULL, c CONSTRAINT "c 1" CHECK (c > 0), CONSTRAINT k UNIQUE (a))',
      'INSERT INTO t VALUES (1, 2, 3), (NULL, 3, NULL)',
      'ALTER TABLE t ALTER a SET NOT NULL',
      'ALTER TABLE t ALTER COLUMN b DROP NOT NULL',
      'ALTER TABLE t ALTER COLUMN b SET NOT NULL',
      'ALTER TABLE t ADD CHECK (a <> 1)',
      'ALTER TABLE t ADD CONSTRAINT d CHECK (b > 1)',
      'ALTER TABLE t ADD CONSTRAINT d CHECK (b > 0)',
      'INSERT INTO t VALUES (5, 0, 1)',
      'ALTER TABLE t DROP CONSTRAINT "c 1"',
      'ALTER TABLE t DROP CONSTRAINT k',
      'ALTER TABLE t DROP CONSTRAINT missing',
      'INSERT INTO t VALUES (5, 5, -1)',
      'ALTER TABLE t ALTER c SET NOT NULL',
      'UPDATE t SET c = 0 WHERE c IS NULL',
      'ALTER TABLE t ALTER c SET NOT NULL',
      'CREATE TABLE child(a CONSTRAINT f REFERENCES t(a))',
      'ALTER TABLE child DROP CONSTRAINT f',
    ],
  },
  {
    // ADD CHECK is a query, whose constant parts are computed before the first row. ADD COLUMN looks at rows alone.
    name: 'rows that a new constraint computes',
    statements: [
      'CREATE TABLE t(a, b NOT NULL)',
      `ALTER TABLE t ADD CHECK (${FAILING})`,
      'ALTER TABLE t ADD CHECK (0)',
      `ALTER TABLE t ADD CONSTRAINT k CHECK (a = 5 OR ${FAILING})`,
      'ALTER TABLE t DROP CONSTRAINT k',
      `ALTER TABLE t ADD COLUMN c CHECK (${FAILING})`,
      'ALTER TABLE t DROP COLUMN c',
      `ALTER TABLE t ADD CONSTRAINT k CHECK (a IS NOT 3 AND (b IS NOT NULL OR ${FAILING}))`,
      'INSERT INTO t VALUES (1, 2), (-9223372036854775807 - 1, 3)',
      `ALTER TABLE t ADD CHECK (a = 5 OR ${FAILING})`,
      `ALTER TABLE t ADD CHECK (a IS NOT 5 OR ${FAILING})`,
      `ALTER TABLE t ADD CHECK (b IS NOT NULL OR ${FAILING})`,
      'ALTER TABLE t ADD CHECK (abs(a) > 0)',
      "ALTER TABLE t ADD CHECK (json('x') OR a)",
      'ALTER TABLE t ADD COLUMN c AS (abs(a)) NOT NULL',
      'ALTER TABLE t ADD COLUMN c CHECK (abs(a) > 1)',
      'ALTER TABLE t ADD COLUMN c CHECK (abs(b) > 1)',
      "ALTER TABLE t ADD COLUMN d CHECK (date('now') > '2000')",
      "ALTER TABLE t ADD CHECK (date('now') < '2000')",
      "ALTER TABLE t ADD CHECK (date('now') > '2000')",
      'INSERT INTO t VALUES (4, 5, 6)',
      'SELECT * FROM t',
    ],
  },
  {
    // One walk judges each row by everything, and by the last CHECK first.
    name: 'rows with several faults',
    statements: [
      'CREATE TABLE t(a)',
      'INSERT INTO t VALUES (1), (NULL)',
      'ALTER TABLE t ADD COLUMN g AS (a) NOT NULL CHECK (g <> 1)',
      'ALTER TABLE t ADD COLUMN g AS (a) NOT NULL CHECK (g <> 2)',
      'DELETE FROM t',
      'INSERT INTO t VALUES (NULL), (1)',
      'ALTER TABLE t ADD COLUMN g AS (a) NOT NULL CHECK (g <> 1)',
      'DELETE FROM t',
      'INSERT INTO t VALUES (1), (-9223372036854775807 - 1)',
      'ALTER TABLE t ADD COLUMN g AS (abs(a)) NOT NULL CHECK (g <> 1)',
      'ALTER TABLE t ADD COLUMN g AS (abs(a)) NOT NULL CHECK (g <> 2)',
      'DELETE FROM t WHERE a = 1',
      'ALTER TABLE t ADD COLUMN c CHECK (abs(a) > 0) CHECK (a > 0)',
      'ALTER TABLE t ADD COLUMN c CHECK (a > 0) CHECK (abs(a) > 0)',
      'ALTER TABLE t ADD COLUMN c CHECK (a > 0) CHECK (abs(a) > 0) CHECK (a IS NULL)',
      'CREATE TABLE typed(a ANY) STRICT',
      "INSERT INTO typed VALUES (1), ('x'), (NULL)",
      'ALTER TABLE typed ADD COLUMN b INT AS (a) NOT NULL CHECK (b <> 1)',
      "DELETE FROM typed WHERE a = 'x'",
      'ALTER TABLE typed ADD COLUMN b INT AS (a) NOT NULL CHECK (b <> 2)',
      'ALTER TABLE typed ADD COLUMN b INT AS (a) CHECK (b <> 2)',
    ],
  },
  // The first page that a statement frees becomes the trunk of the freelist, so the roots of the trees that come behind
  // it show in which order the pages went. A long row has pages of its own.
  {
    name: 'an index with a long name and statistics that goes',
    setup: [
      'CREATE TABLE t(a)',
      'INSERT INTO t VALUES (1)',
      `CREATE INDEX ${buildLongText(9000)} ON t(a)`,
      'ANALYZE',
    ],
    statements: [
      `DROP INDEX ${buildLongText(9000)}`,
      ...createdTables,
    ],
  },
  {
    name: 'a table with a long name, a sequence, and long triggers that goes',
    setup: [
      `CREATE TABLE ${buildLongText(9000)}(a INTEGER PRIMARY KEY AUTOINCREMENT)`,
      `INSERT INTO ${buildLongText(9000)} VALUES (1)`,
      `CREATE TRIGGER r AFTER INSERT ON ${buildLongText(9000)} BEGIN SELECT ${buildLongText(9000)}; END`,
      `CREATE TRIGGER s AFTER DELETE ON ${buildLongText(9000)} BEGIN SELECT 1; END`,
    ],
    statements: [
      `DROP TABLE ${buildLongText(9000)}`,
      ...createdTables,
    ],
  },
  {
    name: 'a table with a sequence that gets a long name and goes',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY AUTOINCREMENT)',
      'INSERT INTO t VALUES (1)',
    ],
    statements: [
      `ALTER TABLE t RENAME TO ${buildLongText(9000)}`,
      `DROP TABLE ${buildLongText(9000)}`,
      ...createdTables,
    ],
  },
  {
    name: 'a table with a sequence that loses a long name',
    setup: [
      `CREATE TABLE ${buildLongText(9000)}(a INTEGER PRIMARY KEY AUTOINCREMENT)`,
      `INSERT INTO ${buildLongText(9000)} VALUES (1)`,
    ],
    statements: [
      `ALTER TABLE ${buildLongText(9000)} RENAME TO t`,
      ...createdTables,
    ],
  },
  {
    name: 'indexes that are filled anew',
    statements: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c COLLATE NOCASE)',
      "INSERT INTO t VALUES (1, 'x', 'q'), (2, 'y', 'Q'), (3, NULL, NULL)",
      'CREATE INDEX i ON t(c, b) WHERE a < 3',
      'CREATE TABLE keyed(a, b, PRIMARY KEY (b DESC)) WITHOUT ROWID',
      'INSERT INTO keyed VALUES (1, 2), (3, 4)',
      'CREATE INDEX j ON keyed(a + 1)',
      'REINDEX',
      'REINDEX t',
      'REINDEX main.i',
      'REINDEX nocase',
      'REINDEX rtrim',
      'REINDEX keyed',
      'REINDEX expressions',
      'REINDEX missing',
      'DELETE FROM t',
      'REINDEX',
    ],
  },
  {
    name: 'a transaction around it',
    statements: [
      'CREATE TABLE t(a, b)',
      'INSERT INTO t VALUES (1, 1), (2, 1)',
      'BEGIN',
      'CREATE TABLE u(a UNIQUE)',
      'INSERT INTO u VALUES (1)',
      'CREATE UNIQUE INDEX i ON t(b)',
      'CREATE INDEX i ON t(b)',
      'DROP TABLE t',
      'ROLLBACK',
      'CREATE INDEX i ON t(b)',
      'BEGIN',
      'DROP INDEX i',
      'SAVEPOINT s',
      'ALTER TABLE t ADD COLUMN c DEFAULT 5',
      'CREATE INDEX k ON t(c)',
      'ROLLBACK TO s',
      'SELECT * FROM t',
      'ALTER TABLE t RENAME b TO d',
      'COMMIT',
      'SELECT d FROM t',
    ],
  },
  {
    name: 'statistics',
    setup: [
      'CREATE TABLE t(a UNIQUE, b)',
      'CREATE INDEX i ON t(b)',
      'CREATE TABLE u(a UNIQUE)',
      'INSERT INTO t VALUES (1, 2), (2, 2)',
      'INSERT INTO u VALUES (1)',
      'ANALYZE',
    ],
    statements: [
      'DROP INDEX i',
      'ALTER TABLE t RENAME TO v',
      'DROP TABLE v',
      'DROP TABLE sqlite_stat1',
      'DROP TABLE u',
    ],
  },
  {
    name: 'trees of many pages',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
      `${MANY_ROWS} INSERT INTO t SELECT i, i * 7919 % 3001, 'text ' || (i % 100) FROM n`,
      'CREATE TABLE keyed(a PRIMARY KEY, b, c) WITHOUT ROWID',
      `${MANY_ROWS} INSERT INTO keyed SELECT 'key ' || (i * 7919 % 3001), i, NULL FROM n`,
    ],
    statements: [
      'CREATE UNIQUE INDEX i ON t(b)',
      'CREATE UNIQUE INDEX j ON t(c)',
      'CREATE INDEX j ON t(c DESC, b) WHERE b > 1000',
      'CREATE INDEX k ON keyed(b)',
      'REINDEX',
      'CREATE TABLE u AS SELECT b, c FROM t NOT INDEXED',
      `ALTER TABLE t ADD COLUMN d DEFAULT ${buildLongText(9000)}`,
      'ALTER TABLE t RENAME TO v',
      'ALTER TABLE v DROP COLUMN d',
      'ALTER TABLE keyed DROP COLUMN c',
      'DROP INDEX i',
      'DROP TABLE v',
    ],
  },
  {
    name: 'the temporary database',
    statements: [
      'CREATE TABLE t(a, b)',
      'INSERT INTO t VALUES (1, 2)',
      'CREATE TEMP TABLE u(a UNIQUE)',
      'INSERT INTO u VALUES (1)',
      'CREATE TEMP VIEW v AS SELECT * FROM t',
      'CREATE TEMP TRIGGER r AFTER INSERT ON t BEGIN SELECT new.a; END',
      'CREATE INDEX temp.i ON u(a, a)',
      'CREATE TEMP TABLE w AS SELECT * FROM t',
      'ALTER TABLE t RENAME TO x',
      'ALTER TABLE x RENAME a TO c',
      // The schema that comes back has the cookie that the next change writes again.
      'BEGIN',
      'ALTER TABLE x RENAME TO y',
      'ROLLBACK',
      'ALTER TABLE x RENAME TO z',
      'ALTER TABLE z RENAME TO x',
      'SELECT * FROM w',
      'SELECT * FROM u NOT INDEXED',
      'DROP TABLE x',
      'DROP TABLE u',
    ],
  },
];

const keyActions = ['NO ACTION', 'RESTRICT', 'SET NULL', 'SET DEFAULT', 'CASCADE'];

const NOTES_TABLE = 'CREATE TABLE note(id INTEGER PRIMARY KEY AUTOINCREMENT, what)';

const noteEach = (event, table) =>
{
  const name = `${table}_${event.toLowerCase()}`;

  return `CREATE TRIGGER ${name} AFTER ${event} ON ${table} BEGIN INSERT INTO note(what) VALUES ('${name}'); END`;
};

// DROP TABLE while the foreign keys hold, which deletes the rows of the table first, as a DELETE would.
const droppedTableTopics = [
  ...keyActions.map((action) => ({
    name: `a parent that goes, ON DELETE ${action}`,
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY, b)',
      'CREATE TABLE keyed(a, b, PRIMARY KEY (b, a)) WITHOUT ROWID',
      'CREATE TABLE named(a TEXT UNIQUE COLLATE NOCASE, b)',
      `CREATE TABLE c(x DEFAULT 9 REFERENCES p ON DELETE ${action}, y)`,
      `CREATE TABLE d(x, y, FOREIGN KEY (y, x) REFERENCES keyed(b, a) ON DELETE ${action})`,
      `CREATE TABLE e(x REFERENCES named(a) ON DELETE ${action} DEFERRABLE INITIALLY DEFERRED)`,
      NOTES_TABLE,
      noteEach('DELETE', 'c'),
      noteEach('UPDATE', 'c'),
      noteEach('DELETE', 'p'),
      'INSERT INTO p VALUES (1, 2), (3, 4), (5, 6)',
      'INSERT INTO keyed VALUES (1, 2), (3, 4)',
      "INSERT INTO named VALUES ('n', 1), ('m', 2)",
    ],
    statements: [
      'PRAGMA foreign_keys = 1',
      'INSERT INTO c VALUES (1, 1), (1, 2), (3, 3), (NULL, 4)',
      'INSERT INTO d VALUES (1, 2), (NULL, 4)',
      "INSERT INTO e VALUES ('N'), (NULL)",
      'BEGIN',
      'DROP TABLE p',
      'DROP TABLE keyed',
      'DROP TABLE named',
      'ROLLBACK',
      'DROP TABLE p',
      'DROP TABLE keyed',
      'DROP TABLE named',
      'DELETE FROM c',
      'DELETE FROM d',
      'DELETE FROM e',
      'DROP TABLE IF EXISTS p',
      'DROP TABLE IF EXISTS keyed',
      'DROP TABLE IF EXISTS named',
      'SELECT * FROM note',
    ],
  })),
  {
    name: 'a parent whose children have children',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY AUTOINCREMENT)',
      'CREATE TABLE c(a INTEGER PRIMARY KEY, x REFERENCES p ON DELETE CASCADE)',
      'CREATE TABLE d(a INTEGER PRIMARY KEY, x REFERENCES c ON DELETE CASCADE)',
      'CREATE TABLE e(x REFERENCES d)',
      'INSERT INTO p VALUES (1), (2)',
      'INSERT INTO c VALUES (10, 1), (20, 2), (30, NULL)',
      'INSERT INTO d VALUES (100, 10), (200, 20), (300, 30)',
      'INSERT INTO e VALUES (200)',
    ],
    statements: [
      'PRAGMA foreign_keys = 1',
      'DROP TABLE p',
      'DELETE FROM e',
      'DROP TABLE p',
      'DROP TABLE c',
      'DROP TABLE d',
    ],
  },
  {
    name: 'a child that goes',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY)',
      'CREATE TABLE c(x REFERENCES p, y REFERENCES p DEFERRABLE INITIALLY DEFERRED)',
      'CREATE TABLE d(x REFERENCES p DEFERRABLE INITIALLY DEFERRED)',
      'INSERT INTO p VALUES (1), (2)',
      'INSERT INTO c VALUES (1, 1), (NULL, 2), (7, 7)',
    ],
    statements: [
      'PRAGMA foreign_keys = 1',
      'DROP TABLE c',
      'CREATE TABLE c(x REFERENCES p, y REFERENCES p DEFERRABLE INITIALLY DEFERRED)',
      'BEGIN',
      'INSERT INTO c VALUES (1, 8), (NULL, 9)',
      'INSERT INTO d VALUES (8)',
      'DROP TABLE c',
      'COMMIT',
      'DROP TABLE d',
      'COMMIT',
      'DROP TABLE p',
    ],
  },
  {
    name: 'a table that points to itself',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, x REFERENCES t)',
      'CREATE TABLE u(a PRIMARY KEY, x REFERENCES u DEFERRABLE INITIALLY DEFERRED, y) WITHOUT ROWID',
      'CREATE TABLE v(a UNIQUE, x REFERENCES v(a) ON DELETE CASCADE)',
      'CREATE TABLE w(a INTEGER PRIMARY KEY, x REFERENCES w ON DELETE RESTRICT)',
      'INSERT INTO t VALUES (1, 1), (2, 1), (3, 2), (4, 99)',
      'INSERT INTO u VALUES (1, 2, 1), (2, 1, 2), (3, 99, 3)',
      'INSERT INTO v VALUES (1, 2), (2, 1), (3, 3), (4, 99)',
      'INSERT INTO w VALUES (1, NULL), (2, 1)',
    ],
    statements: [
      'PRAGMA foreign_keys = 1',
      'DROP TABLE w',
      'DROP TABLE t',
      'DROP TABLE u',
      'DROP TABLE v',
      'UPDATE w SET x = NULL',
      'DROP TABLE w',
    ],
  },
  {
    name: 'deferred keys around a table that goes',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY)',
      'CREATE TABLE q(a INTEGER PRIMARY KEY)',
      'CREATE TABLE c(x REFERENCES p DEFERRABLE INITIALLY DEFERRED)',
      'CREATE TABLE d(x REFERENCES q)',
      'INSERT INTO p VALUES (1), (2)',
      'INSERT INTO q VALUES (1)',
      'INSERT INTO c VALUES (1)',
      'INSERT INTO d VALUES (1)',
    ],
    statements: [
      'PRAGMA foreign_keys = 1',
      'DROP TABLE p',
      'BEGIN',
      'DROP TABLE p',
      'COMMIT',
      'CREATE TABLE p(a INTEGER PRIMARY KEY)',
      'INSERT INTO p VALUES (1)',
      'COMMIT',
      'ROLLBACK',
      'BEGIN',
      'PRAGMA defer_foreign_keys = 1',
      'DROP TABLE q',
      'COMMIT',
      'DROP TABLE d',
      'COMMIT',
      'ROLLBACK',
      'SAVEPOINT s',
      'DROP TABLE p',
      'ROLLBACK TO s',
      'DELETE FROM c',
      'DROP TABLE p',
      'RELEASE s',
    ],
  },
  {
    name: 'a child without its parent',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY)',
      'CREATE TABLE c(x REFERENCES missing, y REFERENCES p DEFERRABLE INITIALLY DEFERRED)',
      'CREATE TABLE d(x REFERENCES p DEFERRABLE INITIALLY DEFERRED)',
      'CREATE TABLE e(x REFERENCES missing DEFERRABLE INITIALLY DEFERRED, y REFERENCES p)',
      'CREATE TABLE f(x REFERENCES p(b))',
      'INSERT INTO p VALUES (1)',
      'INSERT INTO c VALUES (5, 1), (NULL, NULL)',
      'INSERT INTO e VALUES (5, 1), (6, NULL)',
      'INSERT INTO f VALUES (1)',
    ],
    statements: [
      'PRAGMA foreign_keys = 1',
      'BEGIN',
      'INSERT INTO d VALUES (8)',
      'DROP TABLE c',
      'DROP TABLE e',
      'COMMIT',
      'ROLLBACK',
      'DROP TABLE f',
      'DROP TABLE c',
      'DROP TABLE e',
      'DROP TABLE p',
    ],
  },
  {
    // The rows that went in with the keys off were never counted, so the DROP TABLE and the new parent bring the count
    // of the violations below 0.
    name: 'constraints that go while violations wait',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY)',
      'CREATE TABLE c(x CONSTRAINT k REFERENCES p DEFERRABLE INITIALLY DEFERRED)',
      'CREATE TABLE d(y CONSTRAINT k REFERENCES p)',
      'CREATE TABLE e(z REFERENCES missing DEFERRABLE INITIALLY DEFERRED)',
      'INSERT INTO c VALUES (6), (6)',
      'INSERT INTO e VALUES (1), (2)',
    ],
    statements: [
      'PRAGMA foreign_keys = 1',
      'BEGIN',
      'INSERT INTO c VALUES (5)',
      'ALTER TABLE d DROP CONSTRAINT k',
      'INSERT INTO p VALUES (6)',
      'ALTER TABLE d DROP CONSTRAINT k',
      'ROLLBACK',
      'BEGIN',
      'INSERT INTO c VALUES (5)',
      'DROP TABLE e',
      'ALTER TABLE c DROP CONSTRAINT k',
      'COMMIT',
      'ROLLBACK',
      'BEGIN',
      'PRAGMA defer_foreign_keys = 1',
      'INSERT INTO d VALUES (7)',
      'ALTER TABLE d DROP CONSTRAINT k',
      'DELETE FROM d',
      'ALTER TABLE d DROP CONSTRAINT k',
      'COMMIT',
    ],
  },
  {
    name: 'a table that goes with the keys off',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY)',
      'CREATE TABLE c(x REFERENCES p)',
      'INSERT INTO p VALUES (1)',
      'INSERT INTO c VALUES (1)',
    ],
    statements: [
      'DELETE FROM c WHERE 0',
      'DROP TABLE p',
      'PRAGMA foreign_keys = 1',
      'DROP TABLE c',
    ],
  },
  {
    name: 'a table with statistics and a sequence that goes under keys',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY AUTOINCREMENT, b UNIQUE)',
      'CREATE TABLE c(a INTEGER PRIMARY KEY AUTOINCREMENT, x REFERENCES p(b) ON DELETE SET NULL)',
      NOTES_TABLE,
      noteEach('UPDATE', 'c'),
      noteEach('DELETE', 'p'),
      'INSERT INTO p(b) VALUES (10), (20)',
      'INSERT INTO c(x) VALUES (10), (20), (20)',
      'ANALYZE',
    ],
    statements: [
      'PRAGMA foreign_keys = 1',
      'DROP TABLE p',
      'CREATE TEMP TABLE t(a INTEGER PRIMARY KEY, x REFERENCES t)',
      'INSERT INTO t VALUES (1, 1), (2, 1)',
      'DROP TABLE t',
      'DROP TABLE c',
      'DROP TABLE note',
    ],
  },
];

// Runs one statement on both sides and compares the databases behind it: { isTaken, isInTransaction, differences }.
const compareBehindStatement = async (session, statement, options) =>
{
  const { isTaken, differences } = await compareSchemaStatement(session, statement, options);
  const databases = await compareDatabases(session);

  return {
    isTaken: isTaken,
    isInTransaction: databases.isInTransaction,
    differences: [...differences, ...databases.differences],
  };
};

const compareTopic = async (bench, { statements, setup = [] }, options) =>
{
  const session = await openInspectedSession(bench);
  await startDatabase(session, { ...options, setup: setup });
  const differences = [];

  for (const statement of statements)
  {
    const compared = await compareBehindStatement(session, statement);
    differences.push(...compared.differences.map((text) => `behind ${statement.slice(0, SHOWN_LENGTH)}\n${text}`));
  }

  expectNoDifferences(differences);
};

// The first table gives a file its format, also one whose header a transaction without a table wrote. The encoding is
// compared only behind that table, since the package writes it with the header.
const compareFirstTable = async (bench) =>
{
  const session = await openInspectedSession(bench);
  await expectAnswer(session.sqlite, `.open --new ${SQLITE_DATABASE}`, '');
  await expectAnswer(session.planner, `open ${PACKAGE_DATABASE}`, 'ok');
  const written = await compareStatement(session, 'BEGIN IMMEDIATE; COMMIT');
  expectNoDifferences(written.differences);
  assert.deepEqual(await loadSchemaFormats(session), ['schema format 0', 'schema format 0']);

  const { differences } = await compareBehindStatement(session, 'CREATE TABLE t(a)');
  expectNoDifferences(differences);
};

// The objects come from the statements, which find an empty database.
const buildDatabase = (random) =>
{
  return { setup: [], autoVacuum: random.pickFrom(autoVacuumModes), enforcesKeys: isPicked(random, 2) };
};

// The next statement that the planner takes. What it lacks is mostly in the steps of a trigger, such as a join.
const buildTakenStatement = async (session, random, state) =>
{
  let text = buildSessionStatement(random, state);

  while ((await askForMissingPart(session, encodeStatement(text))) !== '')
  {
    text = buildSessionStatement(random, state);
  }

  return text;
};

const openDatabase = async (session, { random, database: { autoVacuum, enforcesKeys } }) =>
{
  // The package takes a name in double quotes that nothing has for a string, which the shell does only if told to.
  await session.sqlite.ask('.dbconfig dqs_ddl on\n.dbconfig dqs_dml on');
  await compareStatement(session, `PRAGMA foreign_keys = ${enforcesKeys}`);
  const settings = `auto_vacuum ${autoVacuum}, foreign keys ${enforcesKeys ? 'on' : 'off'}`;
  const run = [];
  let state = { objects: [], isInTransaction: false };

  return async () =>
  {
    const text = await buildTakenStatement(session, random, state);
    // Left out until the planner looks rows up by an index: the plans of the steps of a trigger and of the actions of a
    // foreign key, for which SQLite searches the index of a UNIQUE.
    const isPlanLeftOut = enforcesKeys || state.objects.some(({ type }) => type === 'trigger');
    const { isTaken, isInTransaction, differences } =
      await compareBehindStatement(session, encodeStatement(text), { isPlanLeftOut: isPlanLeftOut });
    run.push(text.slice(0, SHOWN_LENGTH));

    // Behind a difference the two sides are not the same any more.
    if (differences.length > 0)
    {
      const shown = [settings, run.join(';\n'), ...differences].join('\n');

      return { isTaken: isTaken, differences: [shown], isLast: true };
    }

    state = { objects: await loadObjects(session), isInTransaction: isInTransaction };

    return { isTaken: isTaken, differences: [], isLast: false };
  };
};

export const plannerSchemaChangeCases = [
  { name: 'planner schema changes: the first table of a file with a header', run: compareFirstTable },
  ...createTopicCases({
    subject: 'planner schema changes',
    firstSeed: 0,
    topics: withAutoVacuumModes([...topics, ...droppedTableTopics]),
    check: (bench, topic, { encoding }) =>
      compareTopic(bench, topic, { encoding: encoding, autoVacuum: topic.autoVacuum }),
  }),
  ...createSessionCases([
    {
      name: 'changes of the schema',
      unit: 'database',
      databaseCount: 17,
      statementCount: 40,
      fewestTaken: 0.4,
      buildDatabase: buildDatabase,
      openSession: openInspectedSession,
      openDatabase: openDatabase,
    },
  ]),
];
