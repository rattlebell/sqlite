import { clauses, createChangeCases } from '../../planner/change-topics.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';

// What the change of a row sets off, on both sides: triggers, and foreign keys with their actions. The rows of each
// table are compared behind each change. A bare name of an indexed column could be looked up by its index, which is not
// planned yet, so such a name has a + before it.

const LOG = 'CREATE TABLE log(id INTEGER PRIMARY KEY, what, a, b, c)';

// A trigger that notes its name and three values.
const noteBy = (name, event, values, table = 't') =>
{
  return `CREATE TRIGGER ${name} ${event} ON ${table} BEGIN
    INSERT INTO log(what, a, b, c) VALUES ('${name}', ${values}); END`;
};

const triggerTopics = [
  {
    name: 'a trigger behind an INSERT',
    setup: [
      'CREATE TABLE t(a, b, c)', LOG,
      'CREATE TRIGGER one AFTER INSERT ON t BEGIN INSERT INTO log(what, a) VALUES (1, 2); END',
    ],
    tables: ['t', 'log'],
    statements: [
      'INSERT INTO t VALUES (1, 2, 3)',
      'INSERT INTO t VALUES (1, 2, 3), (4, 5, 6)',
      'INSERT INTO t SELECT a + 1, b, c FROM t',
      'INSERT INTO t DEFAULT VALUES',
      'INSERT INTO t SELECT a, b, c FROM log',
      'INSERT INTO t SELECT * FROM t WHERE 0',
      'UPDATE t SET a = 1',
      'DELETE FROM t',
    ],
  },
  {
    name: 'OLD and NEW',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b REAL, c TEXT DEFAULT 5)',
      'CREATE TABLE keyless(a INT, b TEXT, c AS (a || b), d AS (a + 1) STORED)',
      'CREATE TABLE keyed(a, b TEXT COLLATE NOCASE, c REAL, PRIMARY KEY (b, a)) WITHOUT ROWID',
      LOG,
      ...['t', 'keyless', 'keyed'].flatMap((table) => [
        noteBy(`${table}_bi`, 'BEFORE INSERT', 'new.a, new.b, typeof(new.a) || typeof(new.b) || typeof(new.c)', table),
        noteBy(`${table}_ai`, 'AFTER INSERT', 'new.a, new.b, new.c', table),
        noteBy(`${table}_bu`, 'BEFORE UPDATE', 'old.a || new.a, old.b || new.b, typeof(new.a) || new.c', table),
        noteBy(`${table}_au`, 'AFTER UPDATE', 'old.a || new.a, old.b || new.b, old.c || new.c', table),
        noteBy(`${table}_bd`, 'BEFORE DELETE', 'old.a, old.b, old.c', table),
        noteBy(`${table}_ad`, 'AFTER DELETE', 'old.a, old.b, old.c', table),
      ]),
      noteBy('rowids', 'AFTER UPDATE', 'old.rowid, new.rowid, new.d', 'keyless'),
      noteBy('rowids_before', 'BEFORE INSERT', 'new.rowid, new.c, new.d', 'keyless'),
    ],
    tables: ['t', 'keyless', 'keyed', 'log'],
    statements: [
      "INSERT INTO t VALUES (1, 1, 1), (NULL, '2', 2), ('7', 'x', x'41')",
      'INSERT INTO t(b) VALUES (9)',
      'INSERT INTO t(a, b) VALUES (1.5, 9)',
      'INSERT INTO t DEFAULT VALUES',
      'UPDATE t SET b = b + 1',
      'UPDATE t SET a = a + 10 WHERE +a > 1',
      "UPDATE t SET c = c || 'x', b = a",
      'DELETE FROM t WHERE +a = 1',
      'DELETE FROM t WHERE a = 11',
      'DELETE FROM t',
      "INSERT INTO keyless VALUES ('1', 1), (2.0, x'42'), ('x', NULL)",
      'INSERT INTO keyless(rowid, a, b) VALUES (10, 1, 1), (NULL, 2, 2)',
      'INSERT INTO keyless(a, b) SELECT b, a FROM keyless',
      'UPDATE keyless SET a = a + 1',
      'UPDATE keyless SET rowid = rowid + 100, b = d WHERE a = 2',
      'DELETE FROM keyless WHERE b IS NULL',
      'DELETE FROM keyless',
      "INSERT INTO keyed VALUES (1, 'x', 1), (2, 'X', '2'), ('1', 'y', 3)",
      "INSERT INTO keyed VALUES (1, 'X', 1)",
      "UPDATE keyed SET a = a + 1, c = c * 2 WHERE +a > 1",
      "UPDATE keyed SET c = a",
      "DELETE FROM keyed WHERE +b = 'x'",
      'DELETE FROM keyed',
    ],
  },
  {
    name: 'WHEN and UPDATE OF',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)', LOG,
      `CREATE TRIGGER large AFTER INSERT ON t WHEN new.b > 5 BEGIN
        INSERT INTO log(what, a) VALUES ('large', new.a); END`,
      `CREATE TRIGGER unknown BEFORE UPDATE ON t WHEN old.c < new.c OR NULL BEGIN
        INSERT INTO log(what, a) VALUES ('grown', new.a); END`,
      noteBy('of_b', 'AFTER UPDATE OF b', 'old.b, new.b, new.c'),
      noteBy('of_a', 'AFTER UPDATE OF a', 'old.a, new.a, new.c'),
      noteBy('of_rowid', 'AFTER UPDATE OF a, c', 'old.a, new.a, new.c'),
      `CREATE TRIGGER failing AFTER DELETE ON t WHEN old.b = 100 AND ${FAILING} BEGIN SELECT 1; END`,
    ],
    tables: ['t', 'log'],
    statements: [
      "INSERT INTO t VALUES (1, 1, 1), (2, 6, 1), (3, NULL, 1), (4, 'x', 1)",
      'UPDATE t SET b = 1',
      'UPDATE t SET c = a',
      'UPDATE t SET b = c, c = b',
      'UPDATE t SET a = a + 1 WHERE a = 4',
      'UPDATE t SET rowid = 9 WHERE a = 5',
      'UPDATE t SET a = a',
      'DELETE FROM t WHERE a = 1',
      'INSERT INTO t VALUES (100, 100, 100)',
      'DELETE FROM t',
    ],
  },
  {
    name: 'a BEFORE trigger that changes the row',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c, d AS (b || c) STORED, CHECK (c <> 77))',
      'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3), (4, 4, 4), (5, 5, 5), (6, 6, 6)',
      'CREATE TABLE keyed(a PRIMARY KEY, b, c) WITHOUT ROWID',
      'INSERT INTO keyed SELECT a, b, c FROM t',
      ...['t', 'keyed'].flatMap((table) => [
        `CREATE TRIGGER ${table}_u BEFORE UPDATE OF b ON ${table} BEGIN
          UPDATE ${table} SET c = 50 WHERE a = old.a AND old.b = 1;
          DELETE FROM ${table} WHERE a = old.a AND old.b = 2;
          UPDATE ${table} SET a = 100 WHERE a = old.a AND old.b = 3;
          DELETE FROM ${table} WHERE a = old.a + 1 AND old.b = 4;
          UPDATE ${table} SET c = 77 WHERE a = old.a AND old.b = 6;
        END`,
        `CREATE TRIGGER ${table}_d BEFORE DELETE ON ${table} WHEN old.b > 10 BEGIN
          DELETE FROM ${table} WHERE a = old.a;
          DELETE FROM ${table} WHERE a = old.a + 1;
        END`,
        `CREATE TRIGGER ${table}_i BEFORE INSERT ON ${table} WHEN new.c = 1000 BEGIN
          INSERT INTO ${table}(a, b, c) VALUES (new.a, 'before', 0);
        END`,
      ]),
    ],
    tables: ['t', 'keyed'],
    statements: ['t', 'keyed'].flatMap((table) => [
      `UPDATE ${table} SET b = b + 10 WHERE +a < 6`,
      `DELETE FROM ${table} WHERE +a > 3`,
      `INSERT INTO ${table}(a, b, c) VALUES (20, 1, 1000)`,
      `INSERT OR IGNORE INTO ${table}(a, b, c) VALUES (20, 1, 1000)`,
      `INSERT OR REPLACE INTO ${table}(a, b, c) VALUES (20, 1, 1000)`,
      `DELETE FROM ${table} WHERE +a > 0`,
    ]),
  },
  {
    name: 'the steps of a trigger',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b, c)',
      'CREATE TABLE u(a, b, c)',
      'CREATE TABLE keyed(a, b, PRIMARY KEY (a)) WITHOUT ROWID',
      'CREATE TABLE source(a, b, c)',
      'INSERT INTO source VALUES (3, 1, 1), (1, 2, 2), (2, 3, 3)',
      `CREATE TRIGGER i AFTER INSERT ON t BEGIN
        INSERT INTO u VALUES (new.a, 'one', 1);
        INSERT INTO u SELECT a, b, new.b FROM source ORDER BY a DESC LIMIT 2;
        INSERT INTO u VALUES (8, 'three', 5), (9, 'four', NULL);
        INSERT OR REPLACE INTO keyed VALUES (new.b, new.a);
        UPDATE u SET c = new.c WHERE a = new.a;
        UPDATE OR IGNORE keyed SET a = a + 1 WHERE b < new.a;
        DELETE FROM u WHERE a = 2 AND c = new.b;
      END`,
      `CREATE TRIGGER checked AFTER DELETE ON t BEGIN
        SELECT abs(old.b) FROM source;
        SELECT RAISE(ABORT, 'no') WHERE old.b = 3;
      END`,
    ],
    tables: ['t', 'u', 'keyed'],
    statements: [
      'INSERT INTO t VALUES (1, 1, 1)',
      'INSERT INTO t VALUES (2, 2, 2), (3, 3, 3), (4, -9223372036854775807 - 1, 5)',
      'DELETE FROM u',
      'INSERT INTO t(b, c) SELECT b, a FROM source',
      'DELETE FROM t WHERE a = 1',
      'DELETE FROM t WHERE a = 3',
      'DELETE FROM t WHERE a = 4',
      'DELETE FROM t',
    ],
  },
  {
    name: 'the copy of a table within a trigger',
    setup: [
      'CREATE TABLE t(a)',
      'CREATE TABLE source(a, b UNIQUE)',
      "INSERT INTO source VALUES (1, 'x'), (2, 'y')",
      'CREATE TABLE plain(a, b UNIQUE)',
      'CREATE TABLE numbered(a INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      'CREATE TABLE numbered_too(a INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      "INSERT INTO numbered_too VALUES (30, 'z')",
      LOG,
      `CREATE TRIGGER i AFTER INSERT ON t WHEN new.a = 1 BEGIN
        INSERT INTO plain SELECT * FROM source;
        INSERT INTO log(what) VALUES ('behind');
      END`,
      `CREATE TRIGGER j AFTER INSERT ON t WHEN new.a = 2 BEGIN
        INSERT INTO numbered SELECT * FROM numbered_too;
        INSERT INTO log(what) VALUES ('behind');
      END`,
    ],
    tables: ['t', 'plain', 'numbered', 'sqlite_sequence', 'log'],
    columns: 'rowid, *',
    statements: [
      'INSERT INTO t VALUES (1)',
      'INSERT INTO t VALUES (1)',
      'DELETE FROM plain',
      'INSERT INTO t VALUES (1)',
      'INSERT INTO t VALUES (2)',
      'INSERT INTO t VALUES (2)',
      'INSERT INTO numbered(b) VALUES (1)',
    ],
  },
  {
    // The second row ends the program, so the first one stays only where no earlier step has read the target.
    name: 'rows gathered behind a step that reads their target',
    setup: [
      'CREATE TABLE src(v)',
      'INSERT INTO src VALUES (1), (2)',
      'CREATE TABLE read(a)',
      'CREATE TABLE unread(a)',
      'CREATE TABLE log(x)',
      `CREATE TRIGGER behind_read AFTER INSERT ON read BEGIN
        SELECT x FROM log;
        INSERT INTO log SELECT CASE WHEN v = 2 THEN RAISE(IGNORE) ELSE v END FROM src;
      END`,
      `CREATE TRIGGER alone AFTER INSERT ON unread BEGIN
        INSERT INTO log SELECT CASE WHEN v = 2 THEN RAISE(IGNORE) ELSE v END FROM src;
      END`,
    ],
    tables: ['log'],
    statements: ['INSERT INTO read VALUES (1)', 'INSERT INTO unread VALUES (1)'],
  },
  {
    name: 'RAISE',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c)',
      "INSERT INTO t VALUES (1, 1, 'x')",
      'CREATE TABLE outer(a)', LOG,
      ...['BEFORE', 'AFTER'].map((time) => `CREATE TRIGGER ${time} ${time} INSERT ON t BEGIN
        INSERT INTO log(what, a) VALUES ('${time}', new.a);
        SELECT RAISE(IGNORE) WHERE new.c = '${time} IGNORE';
        SELECT RAISE(ROLLBACK, 'rolled back') WHERE new.c = '${time} ROLLBACK';
        SELECT RAISE(ABORT, 'aborted') WHERE new.c = '${time} ABORT';
        SELECT RAISE(FAIL, 'failed ' || new.b || 1.5) WHERE new.c = '${time} FAIL';
        INSERT INTO log(what, a) VALUES ('end of ${time}', new.a);
      END`),
      `CREATE TRIGGER u BEFORE UPDATE ON t BEGIN
        SELECT CASE WHEN new.b = old.a THEN RAISE(IGNORE) WHEN new.b = 50 THEN RAISE(FAIL, NULL) END;
        INSERT INTO log(what, a) VALUES ('kept', new.a);
      END`,
      `CREATE TRIGGER v AFTER UPDATE ON t WHEN new.c = 'after' BEGIN
        SELECT RAISE(IGNORE);
      END`,
      `CREATE TRIGGER d BEFORE DELETE ON t WHEN old.a % 2 BEGIN
        SELECT RAISE(IGNORE);
      END`,
      `CREATE TRIGGER o AFTER INSERT ON outer BEGIN
        INSERT INTO t VALUES (new.a, new.a, 'BEFORE IGNORE');
        INSERT INTO t VALUES (new.a, new.a, 'AFTER IGNORE');
        INSERT INTO log(what) VALUES ('goes on');
      END`,
    ],
    tables: ['t', 'log', 'outer'],
    statements: [
      ...['', 'BEGIN'].flatMap((begin) => ['BEFORE', 'AFTER'].flatMap((time) =>
        ['IGNORE', 'ROLLBACK', 'ABORT', 'FAIL'].flatMap((action, i) => [
          ...(begin === '' ? [] : [begin, "INSERT INTO log(what) VALUES ('open')"]),
          `INSERT INTO t VALUES (10, 10, 1), (${11 + i}, 11, '${time} ${action}'), (20, 20, 3)`,
          ...(begin === '' ? [] : ['COMMIT']),
          'DELETE FROM t WHERE +a > 1 AND a % 2 = 0',
          'DELETE FROM log',
        ]))),
      'INSERT INTO t VALUES (31, 31, 1), (32, 32, 1), (33, 33, 1)',
      'UPDATE t SET b = 32 WHERE +a > 30',
      'UPDATE t SET b = b + 18 WHERE +a > 30',
      "UPDATE t SET c = 'after' WHERE +a > 30",
      'DELETE FROM t',
      'INSERT INTO outer VALUES (70), (72)',
    ],
  },
  {
    name: 'triggers that set themselves off',
    setup: [
      'CREATE TABLE t(a)',
      `CREATE TRIGGER i AFTER INSERT ON t WHEN new.a < 5 BEGIN INSERT INTO t VALUES (new.a + 1); END`,
      'CREATE TABLE u(a INTEGER PRIMARY KEY, b)',
      'INSERT INTO u VALUES (1, 1), (2, 2), (3, 3)',
      `CREATE TRIGGER j AFTER UPDATE ON u BEGIN
        UPDATE OR IGNORE u SET b = b + 1 WHERE a = new.a + 1;
        UPDATE u SET b = b + 10 WHERE a = new.a + 1;
      END`,
      'CREATE TABLE p(a)',
      'CREATE TABLE q(a)',
      'CREATE TRIGGER k AFTER INSERT ON p BEGIN INSERT INTO q VALUES (new.a + 1); END',
      'CREATE TRIGGER l AFTER INSERT ON q WHEN new.a < 9 BEGIN INSERT INTO p VALUES (new.a + 1); END',
      'CREATE TABLE deep(a)',
      `CREATE TRIGGER m AFTER INSERT ON deep WHEN new.a > 1 BEGIN INSERT INTO deep VALUES (new.a - 1); END`,
      'CREATE TABLE tree(a INTEGER PRIMARY KEY, parent)',
      'INSERT INTO tree VALUES (1, NULL), (2, 1), (3, 1), (4, 2), (5, 4), (6, NULL)',
      'CREATE TRIGGER n AFTER DELETE ON tree BEGIN DELETE FROM tree WHERE parent = old.a; END',
    ],
    tables: ['t', 'u', 'p', 'q', 'tree'],
    statements: ['0', '1'].flatMap((isOn) => [
      `PRAGMA recursive_triggers = ${isOn}`,
      'INSERT INTO t VALUES (1), (3)',
      'UPDATE u SET b = b + 100 WHERE a = 1',
      'INSERT INTO p VALUES (1)',
      'DELETE FROM tree WHERE a = 1',
      'DELETE FROM tree',
      'INSERT INTO tree VALUES (1, NULL), (2, 1), (3, 1), (4, 2), (5, 4), (6, NULL)',
      'INSERT INTO deep VALUES (999)',
      'INSERT INTO deep VALUES (1000)',
      'INSERT INTO deep VALUES (1001)',
      'SELECT a FROM deep WHERE a % 100 = 0',
    ]),
  },
  {
    name: 'the counters within triggers',
    // EXPLAIN QUERY PLAN sets changes() back to 0 in sqlite3.
    isPlanLeftOut: true,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b)', LOG,
      'CREATE TABLE u(a INTEGER PRIMARY KEY, b)',
      'INSERT INTO u VALUES (50, 1), (60, 2), (70, 3)',
      ...['BEFORE', 'AFTER'].flatMap((time) => ['INSERT', 'UPDATE', 'DELETE'].map((event) =>
        `CREATE TRIGGER ${time}_${event} ${time} ${event} ON t BEGIN
          INSERT INTO log(what, a, b, c) VALUES ('${time} ${event}', changes(), total_changes(), last_insert_rowid());
          UPDATE u SET b = b + 1 WHERE +a > 50;
          INSERT INTO log(what, a, b, c) VALUES ('changed', changes(), total_changes(), last_insert_rowid());
          SELECT changes();
          DELETE FROM u WHERE a = 1000;
          INSERT INTO log(what, a, b, c) VALUES ('none', changes(), total_changes(), last_insert_rowid());
        END`)),
    ],
    tables: ['t', 'log', 'u'],
    statements: [
      'INSERT INTO t VALUES (5, 5)',
      'INSERT INTO t VALUES (6, 5), (7, 5), (8, 5)',
      'INSERT INTO t VALUES (9, changes())',
      'INSERT INTO t(b) SELECT last_insert_rowid() FROM u',
      'UPDATE t SET b = changes()',
      'DELETE FROM t WHERE +a > 6',
      'INSERT OR IGNORE INTO t VALUES (6, 6)',
      'INSERT OR REPLACE INTO t VALUES (6, 6)',
      'SELECT changes(), total_changes(), last_insert_rowid()',
      'DELETE FROM t',
      'SELECT changes(), total_changes(), last_insert_rowid()',
    ],
  },
  {
    name: 'AUTOINCREMENT in triggers',
    setup: [
      ...['a1', 'a2', 'a3', 'a4', 'a5'].map((name) => `CREATE TABLE ${name}(a INTEGER PRIMARY KEY AUTOINCREMENT, b)`),
      'CREATE TRIGGER i AFTER INSERT ON a1 BEGIN INSERT INTO a2(b) VALUES (new.a); INSERT INTO a3 VALUES (9, 1); END',
      'CREATE TRIGGER j BEFORE INSERT ON a2 BEGIN INSERT INTO a4(b) VALUES (new.a); END',
      'CREATE TRIGGER k BEFORE UPDATE ON a4 BEGIN INSERT OR REPLACE INTO a3 VALUES (20 + old.a, 2); END',
      'CREATE TRIGGER l AFTER UPDATE ON a4 BEGIN INSERT INTO a5(b) VALUES (3); END',
    ],
    tables: ['a1', 'a2', 'a3', 'a4', 'a5', 'sqlite_sequence'],
    columns: 'rowid, *',
    statements: [
      'INSERT INTO a4(b) VALUES (1)',
      'UPDATE a4 SET b = 2',
      'INSERT INTO a1(b) VALUES (1)',
      'DELETE FROM a3',
      'INSERT INTO a1(b) VALUES (1)',
      'DELETE FROM a3',
      'DELETE FROM a1',
      'INSERT INTO a1(b) SELECT b FROM a4',
      'UPDATE a4 SET b = 2',
      'INSERT INTO a3(b) VALUES (3)',
    ],
  },
  {
    name: 'the order of triggers',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b)', LOG,
      ...['a1', 'a2', 'a3'].map((name) => `CREATE TABLE ${name}(a INTEGER PRIMARY KEY AUTOINCREMENT, b)`),
      'CREATE TRIGGER t1 BEFORE UPDATE ON t BEGIN INSERT INTO a1(b) VALUES (1); END',
      'CREATE TRIGGER t2 AFTER UPDATE ON t BEGIN INSERT INTO a2(b) VALUES (1); END',
      'CREATE TRIGGER t3 BEFORE UPDATE ON t BEGIN INSERT INTO a3(b) VALUES (1); END',
      ...['one', 'two', 'three'].map((name) => noteBy(name, 'AFTER INSERT', 'new.a, new.b, 1')),
      ...['four', 'five'].map((name) => noteBy(name, 'BEFORE INSERT', 'new.a, new.b, 1')),
    ],
    tables: ['t', 'log', 'sqlite_sequence'],
    columns: 'rowid, *',
    statements: ['INSERT INTO t VALUES (1, 1), (2, 2)', 'UPDATE t SET b = 3', 'UPDATE t SET b = 4 WHERE a = 1'],
  },
];

// What a DELETE trigger does to its own table, with the time of the trigger.
const writingSteps = [
  ['BEFORE', (table) => `UPDATE ${table} SET c = 9`],
  ['AFTER', (table) => `UPDATE ${table} SET c = 9`],
  ['AFTER', (table) => `UPDATE OR IGNORE ${table} SET c = 9`],
  ['AFTER', (table) => `INSERT INTO ${table} VALUES (9, 9, 9)`],
  ['AFTER', (table) => `DELETE FROM ${table} WHERE +a = 3`],
  ['AFTER', (table) => `DELETE FROM ${table} WHERE +a = 30`],
  ['AFTER', () => 'SELECT RAISE(IGNORE)'],
];

// Conflicts under each clause, where the clause of the statement goes before that of a step.
const conflictTopics = [
  {
    name: 'the clause of a statement and that of a step',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b)',
      'CREATE TABLE u(a UNIQUE, b NOT NULL DEFAULT 7, c CHECK (c > 0))',
      'CREATE TABLE v(a UNIQUE ON CONFLICT REPLACE, b)', LOG,
      'INSERT INTO t VALUES (1, 0), (2, 0), (3, 0)',
      'CREATE TRIGGER none AFTER INSERT ON t WHEN new.b = 1 BEGIN INSERT INTO u VALUES (1, 1, 1); END',
      `CREATE TRIGGER replacing AFTER INSERT ON t WHEN new.b = 2 BEGIN
        INSERT OR REPLACE INTO u VALUES (1, NULL, 1); END`,
      'CREATE TRIGGER failing AFTER INSERT ON t WHEN new.b = 3 BEGIN INSERT OR FAIL INTO u VALUES (1, 1, 1); END',
      'CREATE TRIGGER ignoring AFTER INSERT ON t WHEN new.b = 4 BEGIN INSERT OR IGNORE INTO u VALUES (1, 1, -1); END',
      'CREATE TRIGGER own AFTER INSERT ON t WHEN new.b = 5 BEGIN INSERT INTO v VALUES (1, new.a); END',
      'CREATE TRIGGER i AFTER UPDATE ON t BEGIN UPDATE OR IGNORE u SET a = 1; UPDATE v SET a = 1; END',
    ],
    tables: ['t', 'u', 'v'],
    statements: clauses.flatMap((clause) => [
      'DELETE FROM u',
      'INSERT INTO u VALUES (1, 1, 1), (2, 2, 2)',
      'DELETE FROM v',
      'INSERT INTO v VALUES (1, 1), (2, 2)',
      ...[1, 2, 3, 4, 5].flatMap((which) => [
        'DELETE FROM t WHERE +a > 3',
        `INSERT${clause} INTO t VALUES (10, 0), (11, ${which}), (12, 0)`,
      ]),
      `UPDATE${clause} t SET b = b + 10 WHERE a = 1`,
    ]),
  },
  {
    name: 'rows that REPLACE removes',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c UNIQUE, d)',
      'CREATE UNIQUE INDEX partial ON t(d) WHERE d > 5',
      'CREATE TABLE keyed(a PRIMARY KEY, b) WITHOUT ROWID',
      'CREATE TABLE wide(a, b UNIQUE, c, PRIMARY KEY (a, c)) WITHOUT ROWID', LOG,
      ...['t', 'keyed', 'wide'].flatMap((table) => [
        noteBy(`${table}_b`, 'BEFORE DELETE', "old.a, old.b, 'before'", table),
        noteBy(`${table}_a`, 'AFTER DELETE', "old.a, old.b, 'after'", table),
      ]),
      `CREATE TRIGGER kept BEFORE DELETE ON t WHEN old.d = 1 BEGIN SELECT RAISE(IGNORE); END`,
      `CREATE TRIGGER back AFTER DELETE ON t WHEN old.d = 2 BEGIN
        INSERT INTO t VALUES (old.a, old.b, old.c, 3); END`,
      `CREATE TRIGGER other AFTER DELETE ON t WHEN old.d = 9 BEGIN
        INSERT INTO t VALUES (99, 99, 99, 9); END`,
    ],
    tables: ['t', 'keyed', 'wide', 'log'],
    statements: ['1', '0'].flatMap((isOn) => [
      `PRAGMA recursive_triggers = ${isOn}`,
      ...['(1, 7, 7, 0)', '(9, 1, 7, 0)', '(9, 1, 2, 0)', '(1, 2, 3, 0)', '(4, 7, 7, 0)', '(9, 4, 9, 0)',
        '(5, 7, 7, 0)', '(9, 5, 7, 0)', '(6, 6, 9, 9)', '(9, 9, 6, 9)', '(NULL, 1, 4, 5)', '(9, 9, 9, 9)']
        .flatMap((row) => [
          'BEGIN',
          'DELETE FROM t',
          'DELETE FROM t WHERE d = 1',
          'INSERT INTO t VALUES (1, 1, 1, 0), (2, 2, 2, 0), (3, 3, 3, 0), (4, 4, 4, 1), (5, 5, 5, 2), (6, 6, 6, 9)',
          `INSERT OR REPLACE INTO t VALUES ${row}`,
          'ROLLBACK',
        ]),
      'INSERT OR REPLACE INTO keyed VALUES (1, 1), (2, 2), (1, 3)',
      'UPDATE OR REPLACE keyed SET a = 1',
      'INSERT OR REPLACE INTO wide VALUES (1, 1, 1), (2, 1, 1), (2, 2, 2), (2, 3, 2)',
      'UPDATE OR REPLACE wide SET b = 5',
    ]),
  },
  {
    // An UPDATE holds its row in place while it removes another one by the entry of an index, not by the rowid.
    name: 'a trigger that writes the table of an UPDATE OR REPLACE',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c)',
      'CREATE TABLE keyed(a PRIMARY KEY, b UNIQUE, c) WITHOUT ROWID', LOG,
      ...['t', 'keyed'].flatMap((table) => [
        noteBy(`${table}_gone`, 'AFTER DELETE', "old.a, old.b, 'gone'", table),
        ...writingSteps.map(([time, step], i) =>
          `CREATE TRIGGER ${table}_${i} ${time} DELETE ON ${table} WHEN old.c = ${i} BEGIN ${step(table)}; END`),
      ]),
    ],
    tables: ['t', 'keyed', 'log'],
    statements: ['1', '0'].flatMap((isOn) => [
      `PRAGMA recursive_triggers = ${isOn}`,
      ...['t', 'keyed'].flatMap((table) => writingSteps.flatMap((_, i) => ['a', 'b'].flatMap((column) => [
        'BEGIN',
        `INSERT INTO ${table} VALUES (1, 1, -1), (2, 2, ${i}), (3, 3, -1)`,
        `UPDATE OR REPLACE ${table} SET ${column} = 2 WHERE +a = 1`,
        'ROLLBACK',
      ]))),
    ]),
  },
];

const FOREIGN_KEYS_ON = 'PRAGMA foreign_keys = 1';

const actions = ['NO ACTION', 'RESTRICT', 'SET NULL', 'SET DEFAULT', 'CASCADE'];

// Children whose column x takes its DEFAULT each in another way.
const defaultedChildren = [
  { name: 'alias', column: 'INTEGER PRIMARY KEY DEFAULT 7' },
  { name: 'alias_by_text', column: "INTEGER PRIMARY KEY DEFAULT '7'" },
  { name: 'alias_by_word', column: "INTEGER PRIMARY KEY DEFAULT 'seven'" },
  { name: 'bare_alias', column: 'INTEGER PRIMARY KEY' },
  { name: 'bare', column: '' },
  { name: 'bare_not_null', column: 'NOT NULL' },
  { name: 'computed', column: 'DEFAULT (abs(-3) + 4)' },
  { name: 'typed', column: "INT DEFAULT '7'" },
  { name: 'as_text', column: 'TEXT DEFAULT 7' },
  { name: 'checked_default', column: 'DEFAULT 7 CHECK (x < 5)' },
];

const keyTopics = [
  {
    name: 'a foreign key without an action',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY, b UNIQUE, c)',
      'INSERT INTO p VALUES (1, 1, 1), (2, 2, 2), (3, NULL, 3)',
      'CREATE TABLE by_rowid(x REFERENCES p, y)',
      'CREATE TABLE by_index(x REFERENCES p(b), y)',
    ],
    tables: ['p', 'by_rowid', 'by_index'],
    statements: [
      'INSERT INTO by_rowid VALUES (9, 1)',
      FOREIGN_KEYS_ON,
      'DELETE FROM by_rowid',
      ...['by_rowid', 'by_index'].flatMap((table) => [
        `INSERT INTO ${table} VALUES (1, 1)`,
        `INSERT INTO ${table} VALUES (9, 1)`,
        `INSERT INTO ${table} VALUES (2, 1), (9, 1)`,
        `INSERT INTO ${table} VALUES (NULL, 1), ('1', 1), (1.0, 2), (x'31', 1)`,
        `INSERT INTO ${table} VALUES (NULL, 1), ('1', 1), (1.0, 2)`,
        `INSERT INTO ${table} VALUES (1.5, 1)`,
        `INSERT INTO ${table} VALUES ('x', 1)`,
        `UPDATE ${table} SET x = 2 WHERE y = 1`,
        `UPDATE ${table} SET x = 3 WHERE y = 1`,
        `UPDATE ${table} SET x = 9 WHERE y = 2`,
        `UPDATE ${table} SET y = 3`,
        `UPDATE ${table} SET x = x`,
      ]),
      'DELETE FROM p WHERE a = 1',
      'DELETE FROM p WHERE a = 3',
      'DELETE FROM p',
      'UPDATE p SET a = 5 WHERE a = 2',
      'UPDATE p SET a = 2, b = 2 WHERE a = 2',
      'UPDATE p SET b = 7 WHERE a = 2',
      'UPDATE p SET c = 7',
      'UPDATE p SET a = a, b = b',
      'UPDATE p SET a = 3 - a WHERE +a < 3',
      ...clauses.flatMap((clause) => [
        `INSERT${clause} INTO by_rowid VALUES (2, 8), (9, 8), (2, 8)`,
        `INSERT${clause} INTO by_rowid VALUES (9, 8)`,
        `UPDATE${clause} by_rowid SET x = y WHERE x = 2`,
        `UPDATE${clause} p SET a = a + 1`,
        `INSERT${clause} INTO p VALUES (2, 2, 9)`,
        `INSERT${clause} INTO p VALUES (2, 5, 9)`,
      ]),
      'DELETE FROM by_rowid',
      'DELETE FROM by_index',
      'DELETE FROM p',
    ],
  },
  {
    name: 'a row that is its own parent',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b REFERENCES t)',
      'CREATE TABLE u(a UNIQUE, b REFERENCES u(a), c)',
      'CREATE TABLE keyed(a, b, c, d, PRIMARY KEY (a, b), FOREIGN KEY (c, d) REFERENCES keyed) WITHOUT ROWID',
      'CREATE TABLE cascading(a PRIMARY KEY, b REFERENCES cascading ON DELETE CASCADE ON UPDATE CASCADE)',
    ],
    tables: ['t', 'u', 'keyed', 'cascading'],
    statements: [
      FOREIGN_KEYS_ON,
      'INSERT INTO t VALUES (1, 1)',
      'INSERT INTO t VALUES (2, 3)',
      'INSERT INTO t VALUES (2, 3), (3, 2)',
      'INSERT INTO t(b) VALUES (4)',
      'INSERT INTO t(b) VALUES (6)',
      'INSERT INTO t(b) VALUES (6), (7)',
      'UPDATE t SET a = 9, b = 9 WHERE a = 1',
      'UPDATE t SET a = 8 WHERE a = 9',
      'UPDATE t SET b = 8 WHERE a = 9',
      'DELETE FROM t WHERE a = 2',
      'DELETE FROM t WHERE a = 9',
      'DELETE FROM t',
      'INSERT INTO u VALUES (1, 1, 1)',
      "INSERT INTO u VALUES ('1', 1, 2), (2, '1', 2)",
      'INSERT INTO u VALUES (5, 6, 2)',
      'UPDATE u SET a = 7, b = 7 WHERE c = 1',
      'UPDATE u SET a = 7',
      'DELETE FROM u WHERE c = 1',
      'DELETE FROM u',
      'INSERT INTO keyed VALUES (1, 1, 1, 1)',
      'INSERT INTO keyed VALUES (1, 2, 1, 2), (1, 3, 1, NULL), (1, 4, 1, 1)',
      'INSERT INTO keyed VALUES (1, 5, 5, 1)',
      'UPDATE keyed SET a = 2, c = 2 WHERE b = 1 AND a + 0 = 1',
      'UPDATE keyed SET a = 2, c = 2',
      'DELETE FROM keyed WHERE +b = 2',
      'DELETE FROM keyed WHERE +b = 1',
      'DELETE FROM keyed',
      'INSERT INTO cascading VALUES (1, 1), (2, 1), (3, 2), (4, 3), (5, NULL)',
      'UPDATE cascading SET a = a + 10 WHERE +a = 1',
      'UPDATE cascading SET a = a + 10, b = 11 WHERE +a = 2',
      'DELETE FROM cascading WHERE +a = 11',
      'DELETE FROM cascading',
    ],
  },
  {
    name: 'the actions of a foreign key',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY, b UNIQUE)', LOG,
      ...actions.flatMap((action, i) => ['a', 'b'].map((column) =>
        `CREATE TABLE c${i}${column}(x INTEGER PRIMARY KEY, y DEFAULT 1 REFERENCES p(${column})
          ON DELETE ${action} ON UPDATE ${action})`)),
      ...actions.flatMap((_, i) => ['a', 'b'].flatMap((column) => [
        noteBy(`u${i}${column}`, 'AFTER UPDATE', 'old.y, new.y, changes()', `c${i}${column}`),
        noteBy(`d${i}${column}`, 'BEFORE DELETE', 'old.x, old.y, changes()', `c${i}${column}`),
      ])),
    ],
    tables: ['p', 'log', ...actions.flatMap((_, i) => [`c${i}a`, `c${i}b`])],
    statements: [
      FOREIGN_KEYS_ON,
      ...actions.flatMap((_, i) => ['a', 'b'].flatMap((column) => [
        `DELETE FROM c${i}${column}`,
        'DELETE FROM p',
        'INSERT INTO p VALUES (1, 1), (2, 2), (3, 3)',
        `INSERT INTO c${i}${column} VALUES (1, 1), (2, 2), (3, 2), (4, NULL)`,
        'UPDATE p SET a = a, b = b',
        `UPDATE p SET ${column} = 20 WHERE a = 2`,
        `UPDATE p SET ${column} = NULL WHERE b + 0 = 3`,
        'DELETE FROM p WHERE a = 3',
        'DELETE FROM p WHERE b + 0 = 2',
        'DELETE FROM p WHERE b + 0 = 20',
        'INSERT OR REPLACE INTO p VALUES (1, 1)',
        'INSERT OR REPLACE INTO p VALUES (1, 5)',
        'DELETE FROM p WHERE a = 1',
        'BEGIN',
        'DELETE FROM p WHERE a > 0 OR b',
        'COMMIT',
        'ROLLBACK',
      ])),
    ],
  },
  {
    name: 'deferred foreign keys',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY, b UNIQUE)',
      'INSERT INTO p VALUES (1, 1), (2, 2)',
      'CREATE TABLE late(x REFERENCES p DEFERRABLE INITIALLY DEFERRED, y)',
      'CREATE TABLE late_too(x REFERENCES p(b) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED, y)',
      'CREATE TABLE at_once(x REFERENCES p(b) DEFERRABLE, y)',
    ],
    tables: ['p', 'late', 'late_too', 'at_once'],
    statements: [
      FOREIGN_KEYS_ON,
      'INSERT INTO late VALUES (5, 1)',
      'BEGIN',
      'INSERT INTO late VALUES (5, 1)',
      'COMMIT',
      'INSERT INTO p VALUES (5, 5)',
      'COMMIT',
      'BEGIN',
      'DELETE FROM p WHERE a = 5',
      'COMMIT',
      'INSERT INTO p VALUES (5, 6)',
      'COMMIT',
      'BEGIN',
      'DELETE FROM p WHERE a = 5',
      'UPDATE late SET x = 1',
      'COMMIT',
      'BEGIN',
      'INSERT INTO late VALUES (7, 1)',
      'SAVEPOINT inner',
      'INSERT INTO late VALUES (8, 1)',
      'RELEASE inner',
      'DELETE FROM late WHERE x = 7',
      'COMMIT',
      'DELETE FROM late WHERE x = 8',
      'COMMIT',
      'SAVEPOINT outer',
      'INSERT INTO late VALUES (7, 1)',
      'RELEASE outer',
      'ROLLBACK TO outer',
      'RELEASE outer',
      'BEGIN',
      'INSERT INTO late_too VALUES (1, 1), (2, 1), (3, 3)',
      'DELETE FROM p WHERE b + 0 = 1',
      'UPDATE p SET b = 3 WHERE a = 2',
      'COMMIT',
      'ROLLBACK',
      'BEGIN',
      'INSERT INTO at_once VALUES (9, 9)',
      'PRAGMA defer_foreign_keys = 1',
      'INSERT INTO at_once VALUES (9, 9)',
      'COMMIT',
      'DELETE FROM at_once',
      'COMMIT',
      'INSERT INTO at_once VALUES (9, 9)',
      'DELETE FROM late',
      'DELETE FROM p',
    ],
  },
  {
    name: 'a parent that is missing or has no key',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY, b, c UNIQUE, d COLLATE NOCASE)',
      'CREATE UNIQUE INDEX some ON p(b) WHERE b > 0',
      'CREATE UNIQUE INDEX other_collation ON p(d COLLATE BINARY)',
      'CREATE TABLE c1(x REFERENCES missing)',
      'CREATE TABLE c2(x REFERENCES p(b))',
      'CREATE TABLE c3(x REFERENCES p(d))',
      'CREATE TABLE c4(x, y, FOREIGN KEY (x, y) REFERENCES p)',
      'CREATE VIEW v AS SELECT 1 AS a',
      'CREATE TABLE c5(x REFERENCES v(a))',
      'CREATE TABLE q(a INTEGER PRIMARY KEY, b)',
      'CREATE TABLE c6(x REFERENCES q(b))',
      'CREATE TABLE gone(x REFERENCES missing DEFERRABLE INITIALLY DEFERRED)',
    ],
    tables: ['p', 'c1', 'gone'],
    statements: [
      'INSERT INTO c1 VALUES (5), (NULL)',
      FOREIGN_KEYS_ON,
      'INSERT INTO c1 VALUES (1)',
      'INSERT INTO c1 VALUES (NULL)',
      'UPDATE c1 SET x = 6',
      'UPDATE c1 SET x = NULL',
      'DELETE FROM c1',
      'INSERT INTO c2 VALUES (1)',
      'INSERT INTO c2 VALUES (NULL)',
      'INSERT INTO c3 VALUES (1)',
      'INSERT INTO c4 VALUES (1, 1)',
      'INSERT INTO c5 VALUES (1)',
      'DELETE FROM c4',
      'INSERT INTO p VALUES (1, 1, 1, 1)',
      'UPDATE p SET b = 2',
      'UPDATE p SET c = 2',
      'DELETE FROM p',
      'INSERT INTO q VALUES (1, 1)',
      'DELETE FROM q',
      'BEGIN',
      'INSERT INTO gone VALUES (1)',
      'COMMIT',
      'DELETE FROM gone',
      'COMMIT',
    ],
  },
  {
    name: 'keys of several columns and of other affinities',
    setup: [
      'CREATE TABLE p(a TEXT COLLATE NOCASE, b INT, c, PRIMARY KEY (a, b))',
      "INSERT INTO p VALUES ('One', 1, 1), ('two', 2, 2), ('5', 5, 5), (NULL, 7, 7)",
      `CREATE TABLE c(x, y TEXT, z, FOREIGN KEY (y, x) REFERENCES p(b, a) ON UPDATE CASCADE ON DELETE SET NULL)`,
      'CREATE TABLE k(a, b, c, PRIMARY KEY (b, a)) WITHOUT ROWID',
      `CREATE TABLE l(x, y, z, PRIMARY KEY (z),
        FOREIGN KEY (x, y) REFERENCES k(a, b) ON UPDATE CASCADE ON DELETE CASCADE) WITHOUT ROWID`,
    ],
    tables: ['p', 'c', 'k', 'l'],
    statements: [
      FOREIGN_KEYS_ON,
      "INSERT INTO c VALUES ('ONE', '1', 1), ('two', 2, 2), (5, 5, 3), (NULL, 9, 4), ('no', NULL, 5)",
      "INSERT INTO c VALUES ('one', 2, 1)",
      "INSERT INTO c VALUES ('one', 'x', 1)",
      "UPDATE p SET a = 'ONE' WHERE c = 1",
      "UPDATE p SET a = 'uno' WHERE c = 1",
      'UPDATE p SET b = b + 10, a = a || b',
      "UPDATE p SET b = NULL WHERE c = 2",
      'DELETE FROM p WHERE c = 5',
      'DELETE FROM p',
      'INSERT INTO k VALUES (1, 2, 3), (4, 5, 6)',
      'INSERT INTO l VALUES (1, 2, 1), (4, 5, 2), (4, 5, 3), (4, NULL, 4)',
      'INSERT INTO l VALUES (2, 1, 5)',
      'UPDATE k SET a = a + 1, c = 0',
      'UPDATE k SET b = a, a = b WHERE c = 0',
      'DELETE FROM k WHERE +a = 2',
      'DELETE FROM k',
    ],
  },
  {
    name: 'a rowid that follows a text',
    // The package lacks the search of a rowid by IN.
    isPlanLeftOut: true,
    setup: [
      'CREATE TABLE d(x INTEGER PRIMARY KEY, y, FOREIGN KEY (x) REFERENCES e(a) ON UPDATE CASCADE ON DELETE CASCADE)',
      'CREATE TABLE e(a TEXT PRIMARY KEY, b)',
    ],
    tables: ['d', 'e'],
    statements: [
      FOREIGN_KEYS_ON,
      "INSERT INTO e VALUES (1, 1), ('2', 2), ('x', 3), ('03', 4)",
      'INSERT INTO d VALUES (1, 1), (2, 2)',
      'INSERT INTO d VALUES (3, 3)',
      "UPDATE e SET a = '7' WHERE b = 1",
      "UPDATE e SET a = 'y' WHERE b = 2",
      'DELETE FROM e WHERE b = 1',
      'DELETE FROM e',
    ],
  },
  {
    // For the type of the child a parent of '03' would be 3. Nothing checks these rows while the setup fills them.
    name: 'a rowid that points to a text',
    // The package lacks the search of a rowid by IN.
    isPlanLeftOut: true,
    setup: ['TEXT', 'TEXT COLLATE NOCASE', ''].flatMap((type, i) => [
      `CREATE TABLE p${i}(a ${type} UNIQUE, b)`,
      `INSERT INTO p${i} VALUES ('03', 1), ('4', 2), (5, 3), (6.0, 4), (7, 5)`,
      `CREATE TABLE c${i}(x INTEGER PRIMARY KEY REFERENCES p${i}(a) ON DELETE CASCADE ON UPDATE CASCADE, y)`,
      `INSERT INTO c${i} VALUES (3, 1), (4, 2), (5, 3), (6, 4), (7, 5)`,
      `CREATE TABLE d${i}(x INTEGER PRIMARY KEY REFERENCES p${i}(a) DEFERRABLE INITIALLY DEFERRED)`,
    ]),
    tables: ['p0', 'c0', 'd0', 'p1', 'c1', 'd1', 'p2', 'c2', 'd2'],
    statements: [
      FOREIGN_KEYS_ON,
      ...[0, 1, 2].flatMap((i) => [
        'BEGIN',
        `INSERT INTO d${i} VALUES (13)`,
        `INSERT INTO p${i} VALUES ('013', 6)`,
        'COMMIT',
        'ROLLBACK',
        ...[1, 2, 3, 4].map((b) => `DELETE FROM p${i} WHERE b = ${b}`),
        `UPDATE p${i} SET a = 8 WHERE b = 5`,
      ]),
    ],
  },
  {
    name: 'cascades over several tables',
    setup: [
      'CREATE TABLE a(id INTEGER PRIMARY KEY, n)',
      'CREATE TABLE b(id INTEGER PRIMARY KEY, a REFERENCES a ON DELETE CASCADE ON UPDATE CASCADE)',
      'CREATE TABLE c(id INTEGER PRIMARY KEY AUTOINCREMENT, b REFERENCES b ON DELETE SET NULL ON UPDATE CASCADE)',
      'CREATE TABLE d(id INTEGER PRIMARY KEY, b REFERENCES b ON DELETE RESTRICT, a REFERENCES a ON DELETE CASCADE)',
      'CREATE TABLE e(id INTEGER PRIMARY KEY, a UNIQUE NOT NULL REFERENCES a ON DELETE SET NULL ON UPDATE CASCADE)',
      LOG,
      noteBy('b_gone', 'AFTER DELETE', 'old.id, old.a, last_insert_rowid()', 'b'),
      noteBy('c_new', 'BEFORE UPDATE', 'old.b, new.b, total_changes()', 'c'),
      'CREATE TRIGGER again AFTER DELETE ON b WHEN old.id = 3 BEGIN INSERT INTO b VALUES (30, old.a); END',
      'CREATE TRIGGER kept BEFORE DELETE ON b WHEN old.id = 4 BEGIN SELECT RAISE(IGNORE); END',
      'CREATE TRIGGER added AFTER INSERT ON a WHEN new.n = 0 BEGIN INSERT INTO b VALUES (new.id, new.id + 1); END',
      'CREATE TRIGGER moved AFTER UPDATE ON a WHEN new.n = 1 BEGIN UPDATE b SET a = 77; END',
    ],
    tables: ['a', 'b', 'c', 'd', 'e', 'log', 'sqlite_sequence'],
    statements: [
      FOREIGN_KEYS_ON,
      'INSERT INTO a VALUES (1, 5), (2, 5), (3, 5), (4, 5), (5, 5)',
      'INSERT INTO b VALUES (1, 1), (2, 1), (3, 3), (4, 4)',
      'INSERT INTO c(b) VALUES (1), (2), (2), (3)',
      'INSERT INTO d VALUES (1, NULL, 1), (2, 2, 5)',
      'INSERT INTO e VALUES (1, 5)',
      'DELETE FROM a WHERE id = 1',
      'DELETE FROM a WHERE id = 3',
      'DELETE FROM a WHERE id = 4',
      'DELETE FROM a WHERE id = 5',
      'UPDATE a SET id = id + 10',
      'UPDATE a SET id = 50 WHERE id = 5',
      'DELETE FROM d',
      'DELETE FROM a WHERE id = 1',
      'INSERT INTO a VALUES (20, 0)',
      'INSERT INTO a VALUES (21, 0), (22, 5)',
      'UPDATE a SET n = 1 WHERE id = 21',
      'INSERT OR REPLACE INTO a VALUES (21, 5)',
      'INSERT OR IGNORE INTO a VALUES (30, 0)',
      'PRAGMA recursive_triggers = 1',
      'INSERT OR REPLACE INTO a VALUES (21, 5)',
      'DELETE FROM b',
      'DELETE FROM a',
    ],
  },
  {
    name: 'the DEFAULT that an action sets',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY, b INT UNIQUE)', LOG,
      ...defaultedChildren.map(({ name, column }) =>
        `CREATE TABLE ${name}(x ${column} REFERENCES p(b) ON DELETE SET DEFAULT ON UPDATE SET DEFAULT, y)`),
      ...defaultedChildren.map(({ name }) =>
        noteBy(`${name}_set`, 'AFTER UPDATE', 'old.x, new.x, typeof(new.x)', name)),
    ],
    tables: ['p', 'log', ...defaultedChildren.map(({ name }) => name)],
    statements: [
      FOREIGN_KEYS_ON,
      ...defaultedChildren.flatMap(({ name }) =>
        ['DELETE FROM p WHERE a = 1', 'UPDATE p SET b = 20 WHERE a = 1'].flatMap((change) => [
          'BEGIN',
          'INSERT INTO p VALUES (1, 1), (2, 2)',
          `INSERT INTO ${name} VALUES (1, 1)`,
          // Without a parent for the DEFAULT.
          change,
          'INSERT INTO p VALUES (7, 7)',
          change,
          'ROLLBACK',
        ])),
    ],
  },
  {
    name: 'constraints that an action breaks',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY, b)',
      'CREATE TABLE unique_child(x, y UNIQUE, FOREIGN KEY (x) REFERENCES p ON UPDATE CASCADE ON DELETE SET DEFAULT)',
      'CREATE TABLE checked(x DEFAULT 9 REFERENCES p ON UPDATE CASCADE ON DELETE SET DEFAULT, CHECK (x < 10))',
      'CREATE TABLE strict_child(x INT NOT NULL REFERENCES p ON DELETE SET NULL) STRICT',
      'INSERT INTO p VALUES (1, 1), (2, 2), (3, 3), (4, 4)',
      'INSERT INTO unique_child VALUES (1, 1), (2, 2)',
      'INSERT INTO checked VALUES (3)',
      'INSERT INTO strict_child VALUES (4)',
    ],
    tables: ['p', 'unique_child', 'checked', 'strict_child'],
    statements: [
      FOREIGN_KEYS_ON,
      ...clauses.flatMap((clause) => [
        `UPDATE${clause} p SET a = a + 10 WHERE a = 3`,
        `UPDATE${clause} p SET a = a + 1`,
        `INSERT${clause} INTO p VALUES (4, 5)`,
        `UPDATE${clause} p SET a = 1 WHERE a = 2`,
      ]),
      'DELETE FROM p WHERE a = 4',
      'DELETE FROM p WHERE a = 3',
      'DELETE FROM p WHERE a = 1',
      'DELETE FROM p',
    ],
  },
];

export const plannerRowProgramCases = createChangeCases([...triggerTopics, ...conflictTopics, ...keyTopics]);
