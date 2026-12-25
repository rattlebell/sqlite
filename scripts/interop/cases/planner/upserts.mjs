import { clauses, createChangeCases } from '../../planner/change-topics.mjs';
import { FAILING } from '../../planner/sql-parts.mjs';

// INSERT with ON CONFLICT, on both sides, with the rows of each table behind each change.

const LOG = 'CREATE TABLE log(id INTEGER PRIMARY KEY, what, a, b, c)';

// A trigger that notes its name and three values.
const noteBy = (name, event, values, table = 't') =>
{
  return `CREATE TRIGGER ${name} ${event} ON ${table} BEGIN
    INSERT INTO log(what, a, b, c) VALUES ('${name}', ${values}); END`;
};

// A table with what fills it, the columns of an INSERT, the target of each unique key, rows by the keys that they find
// taken, and what an update can set. base holds the same rows, so that each statement finds the table as the one
// before.
const shapes = {
  rowid: {
    creation: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c INT NOT NULL DEFAULT 7, d REAL CHECK (d <> 50),
        e AS (b || c), UNIQUE (c, d))`,
      'CREATE UNIQUE INDEX computed ON t(b + c)',
      'CREATE UNIQUE INDEX partial ON t(d) WHERE c > 5',
      'CREATE INDEX plain ON t(d, e)',
    ],
    columns: 'a, b, c, d',
    filling: ['(1, 10, 1, 1)', '(2, 20, 2, 2.5)', '(3, NULL, 3, 3)', '(9, 90, 9, 9)'],
    targets: ['(a)', '(b)', '(d, c)', '(b + c)', '(d) WHERE c > 5'],
    rows: [
      '(4, 40, 4, 4)', "('1', 40, 4, 4)", '(4, 10.0, 4, 4)', '(4, 40, 1, 1)', '(4, 5, 6, 4)', '(4, 40, 8, 9)',
      '(1, 20, 4, 4)', '(1, 10, 1, 1)', '(1, 20, 3, 3)', '(3, 90, 2, 2.5)', '(2, 10, 7, 9)', '(1, 40, NULL, 4)',
      '(1, 10, 4, 50)', "('x', 10, 4, 4)", '(NULL, 10, 4, 4)',
    ],
    updates: [
      'b = excluded.b, c = excluded.c, d = excluded.d', 'd = d + excluded.d', 'a = excluded.a',
      "a = a + 100, b = excluded.e || '-' || t.e", 'c = NULL', 'b = 20', 'd = excluded.a, b = typeof(excluded.d)',
    ],
    filter: 'excluded.c > t.c',
  },
  'without rowid': {
    creation: [
      `CREATE TABLE t(a TEXT COLLATE NOCASE, b INT, c, d CHECK (d <> 0), e REAL UNIQUE,
        PRIMARY KEY (b DESC, a)) WITHOUT ROWID`,
      'CREATE UNIQUE INDEX other ON t(d, a)',
      'CREATE INDEX plain ON t(c COLLATE NOCASE DESC)',
    ],
    columns: 'a, b, c, d, e',
    filling: ["('x', 1, 'p', 1, 1)", "('y', 1, 'q', 2, 2.5)", "('x', 2, 'r', 3, NULL)"],
    targets: ['(a, b)', '(e)', '(a, d)'],
    rows: [
      "('z', 9, 'n', 9, 9)", "('X', '1', 'n', 9, 9)", "('z', 9, 'n', 9, '1')", "('Y', 9, 'n', 2, 9)",
      "('X', 1, 'n', 9, 2.5)", "('x', 2, 'n', 1, 2.5)", "('x', 1, 'n', 0, 9)", "(NULL, 1, 'n', 9, 9)",
    ],
    updates: [
      'c = excluded.c, d = excluded.d', 'a = excluded.a, b = excluded.b + 10', 'e = excluded.e + 1',
      'c = excluded.e || t.e', 'b = 1, a = 1', 'd = 0',
    ],
    filter: "t.a = 'x'",
  },
  'clauses of its own': {
    creation: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY ON CONFLICT REPLACE, b UNIQUE ON CONFLICT IGNORE,
        c UNIQUE ON CONFLICT REPLACE, d UNIQUE ON CONFLICT FAIL, e UNIQUE, f NOT NULL ON CONFLICT REPLACE DEFAULT 4)`,
    ],
    columns: 'a, b, c, d, e, f',
    filling: ['(1, 1, 1, 1, 1, 1)', '(2, 2, 2, 2, 2, 2)', '(3, 3, 3, 3, 3, 3)', '(4, 4, 4, 4, 4, 4)'],
    targets: ['(a)', '(b)', '(c)', '(e)'],
    rows: [
      '(9, 9, 9, 9, 9, 9)', '(1, 9, 9, 9, 9, NULL)', '(1, 2, 9, 9, 9, 9)', '(1, 9, 2, 9, 9, 9)', '(1, 9, 9, 2, 9, 9)',
      '(1, 9, 9, 9, 2, 9)', '(9, 1, 2, 9, 9, 9)', '(9, 9, 1, 2, 9, 9)', '(9, 9, 1, 9, 2, 9)', '(1, 2, 3, 9, 4, 9)',
      '(9, 9, 1, 9, 9, NULL)',
    ],
    updates: ['f = excluded.f', 'a = excluded.a + 10, b = excluded.b', 'c = 3', 'd = 3', 'f = NULL'],
    filter: 't.a > 1',
  },
  'a key alone': {
    creation: ['CREATE TABLE t(a PRIMARY KEY, b) WITHOUT ROWID'],
    columns: 'a, b',
    filling: ["(1, 'x')", "('1', 'y')"],
    targets: ['(a)'],
    rows: ["(1.0, 'n')", "(2, 'n')", "(NULL, 'n')"],
    updates: ['b = b || excluded.b', 'a = a || excluded.a', "a = '1'"],
    filter: "t.b = 'x'",
  },
  strict: {
    creation: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, b INT NOT NULL UNIQUE, c TEXT, d REAL, e ANY UNIQUE,
        f ANY AS (b || c)) STRICT`,
      'CREATE UNIQUE INDEX generated ON t(f)',
    ],
    columns: 'a, b, c, d, e',
    filling: ["(1, 1, 'x', 1, '1')", '(2, 2, NULL, 2.5, 2)'],
    targets: ['(a)', '(b)', '(e)', '(f)'],
    rows: [
      "(1, '3', 3, '3', '3')", "(1, 'x', 3, 3, 3)", "(3, 1, 3, 'x', 3)", "(3, 2, 'y', 3, '1')", "(3, 3, 'y', 'x', 2)",
    ],
    updates: ['b = excluded.b, c = excluded.c, d = excluded.d', "b = 'x'", 'd = excluded.b', 'c = excluded.d'],
    filter: 'excluded.b > 1',
  },
};

const setUp = ({ creation, columns, filling }) =>
{
  return [
    ...creation,
    `INSERT INTO t(${columns}) VALUES ${filling.join(', ')}`,
    `CREATE TABLE base AS SELECT ${columns} FROM t`,
  ];
};

const restore = ({ columns }) =>
{
  return ['DELETE FROM t', `INSERT INTO t(${columns}) SELECT * FROM base`];
};

// Every row over each of the given lists of clauses.
const insertRows = (shape, lists, { conflict = '' } = {}) =>
{
  return lists.flatMap((list) => shape.rows.flatMap((row) => [
    ...restore(shape),
    `INSERT${conflict} INTO t(${shape.columns}) VALUES ${row} ${list}`,
  ]));
};

const buildSingles = (shape) =>
{
  const { targets, updates, filter } = shape;
  const targeted = ['', ...targets].map((target) => `ON CONFLICT ${target}`);

  return insertRows(shape, targeted.flatMap((target) => [
    `${target} DO NOTHING`,
    ...updates.map((update) => `${target} DO UPDATE SET ${update}`),
    `${target} DO UPDATE SET ${updates[0]} WHERE ${filter}`,
  ]));
};

// Each target in front of each other one, and before a clause for the rest.
const buildPairs = (shape) =>
{
  const { targets, updates } = shape;
  const update = `DO UPDATE SET ${updates[0]}`;
  const pairs = targets.flatMap((first) => targets.flatMap((second) => [
    `ON CONFLICT ${first} ${update} ON CONFLICT ${second} DO NOTHING`,
    `ON CONFLICT ${first} DO NOTHING ON CONFLICT ${second} ${update}`,
  ]));
  const withRest = targets.flatMap((target) => [
    `ON CONFLICT ${target} ${update} ON CONFLICT DO NOTHING`,
    `ON CONFLICT ${target} DO NOTHING ON CONFLICT ${update}`,
  ]);

  return insertRows(shape, [...pairs, ...withRest]);
};

// All targets in turn, so that each stands at each place once, behind each clause of the statement.
const buildLists = (shape) =>
{
  const { targets, updates } = shape;
  const lists = targets.map((_, start) => [...targets.slice(start), ...targets.slice(0, start)]
    .map((target, i) => `ON CONFLICT ${target} DO UPDATE SET ${updates[i % updates.length]}`).join(' '));
  const first = `ON CONFLICT ${targets.at(-1)} DO UPDATE SET ${updates[0]}`;

  return clauses.flatMap((conflict) => insertRows(shape, [...lists, first], { conflict: conflict }));
};

// Rows of a query and of a list, of which some change the row that one before them put in.
const buildQueries = (shape) =>
{
  const { columns, targets, updates, rows } = shape;
  const names = columns.split(', ');
  const first = `max(${names[0]}, 0)`;

  return ['', ...targets].flatMap((target) => updates.flatMap((update) => [
    ...restore(shape),
    `INSERT INTO t(${columns}) SELECT * FROM base WHERE 1 ON CONFLICT ${target} DO UPDATE SET ${update}`,
    ...restore(shape),
    `INSERT INTO t(${columns}) SELECT ${[first, ...names.slice(1)].join(', ')} FROM t WHERE 1
      ON CONFLICT ${target} DO UPDATE SET ${update}`,
    ...restore(shape),
    `INSERT INTO t(${columns}) VALUES ${[...rows.slice(0, 3), ...rows.slice(0, 3)].join(', ')}
      ON CONFLICT ${target} DO UPDATE SET ${update}`,
  ]));
};

const shapeTopics = Object.entries(shapes).flatMap(([name, shape]) => [
  { name: `one ON CONFLICT, ${name}`, setup: setUp(shape), statements: buildSingles(shape) },
  { name: `two ON CONFLICT, ${name}`, setup: setUp(shape), statements: buildPairs(shape) },
  { name: `ON CONFLICT for each key, ${name}`, setup: setUp(shape), statements: buildLists(shape) },
  { name: `ON CONFLICT over several rows, ${name}`, setup: setUp(shape), statements: buildQueries(shape) },
]);

const topics = [
  ...shapeTopics,
  {
    name: 'the first fault of an upsert',
    setup: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c UNIQUE, d NOT NULL, e, CHECK (json_valid(e)),
        CHECK (d <> 9))`,
      "CREATE UNIQUE INDEX i ON t(json_extract(e, '$.x'))",
      `INSERT INTO t VALUES (1, 1, 1, 1, '{"x": 1}'), (2, 2, 2, 2, '{"x": 2}')`,
    ],
    statements: [
      `INSERT INTO t VALUES (1, 1, 1, NULL, '{}') ON CONFLICT DO NOTHING`,
      `INSERT INTO t VALUES (1, 1, 1, 9, '{}') ON CONFLICT DO UPDATE SET d = 3`,
      `INSERT INTO t VALUES (1, 1, 1, 1, '{}') ON CONFLICT DO UPDATE SET d = 9`,
      `INSERT INTO t VALUES (1, 1, 1, 1, '{}') ON CONFLICT DO UPDATE SET d = NULL`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET d = json('[') WHERE 0`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET d = json('[')`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET d = json('[') WHERE ${FAILING}`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET d = json('['), a = 'x'`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET c = 1, d = NULL`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET c = 1, d = 9`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET c = 1, a = 1`,
      `INSERT INTO t VALUES (3, 2, 3, 3, '{}') ON CONFLICT(a) DO NOTHING ON CONFLICT(b) DO UPDATE SET a = 1`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET e = '['`,
      `INSERT INTO t VALUES (1, 2, 1, 1, ${FAILING}) ON CONFLICT DO NOTHING`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET d = excluded.z`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(d) DO NOTHING`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO NOTHING ON CONFLICT(e) DO NOTHING`,
      `INSERT INTO t VALUES (1, 2, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET (d, e) = (5, '{"x": 9}')`,
      `INSERT INTO t VALUES (9, 9, 9, 1, '{"x": 9}') ON CONFLICT(json_extract(e, '$.x')) DO UPDATE SET d = 100`,
      `INSERT INTO t VALUES (9, 9, 9, 1, '{"x": 9}'), (10, 10, 1, 1, '{}') ON CONFLICT(b) DO UPDATE SET d = 100`,
    ],
  },
  {
    name: 'the counters of an upsert',
    isPlanLeftOut: true,
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c)',
      'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2)',
      'CREATE TABLE keyed(a PRIMARY KEY, b) WITHOUT ROWID',
      'INSERT INTO keyed VALUES (1, 1)',
    ],
    tables: ['t', 'keyed'],
    statements: [
      'INSERT INTO t VALUES (7, 7, 7)',
      'INSERT INTO t VALUES (8, 1, 1) ON CONFLICT DO NOTHING',
      'INSERT INTO t VALUES (8, 1, 1) ON CONFLICT DO UPDATE SET c = c + 1',
      'INSERT INTO t VALUES (8, 1, 1) ON CONFLICT DO UPDATE SET c = c + 1 WHERE c > 100',
      'INSERT INTO t VALUES (8, 1, 1), (9, 9, 9), (10, 2, 2) ON CONFLICT DO UPDATE SET c = c + 1',
      'INSERT INTO t(b) VALUES (1), (20), (2) ON CONFLICT(b) DO UPDATE SET a = a + 50',
      'INSERT INTO keyed VALUES (1, 1), (2, 2), (1, 3) ON CONFLICT DO UPDATE SET b = b + 1',
      'INSERT INTO keyed SELECT a, b FROM t WHERE 1 ON CONFLICT DO UPDATE SET b = excluded.b',
    ],
  },
  {
    name: 'the triggers of an upsert',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c REAL, d UNIQUE ON CONFLICT REPLACE)', LOG,
      'INSERT INTO t VALUES (1, 1, 1, 1), (2, 2, 2, 2), (3, 3, 3, 3)',
      noteBy('bi', 'BEFORE INSERT', 'new.a, new.b, new.c'),
      noteBy('ai', 'AFTER INSERT', 'new.a, new.b, new.c'),
      noteBy('bu', 'BEFORE UPDATE', "old.a || '-' || new.a, old.b || '-' || new.b, old.c || '-' || new.c"),
      noteBy('au', 'AFTER UPDATE', "old.a || '-' || new.a, old.b || '-' || new.b, old.c || '-' || new.c"),
      noteBy('of_c', 'AFTER UPDATE OF c', "'c', old.d, new.d"),
      noteBy('bd', 'BEFORE DELETE', 'old.a, old.b, old.c'),
      noteBy('ad', 'AFTER DELETE', 'old.a, old.b, old.c'),
      `CREATE TRIGGER passing BEFORE UPDATE ON t WHEN new.c = 100 BEGIN SELECT RAISE(IGNORE); END`,
      `CREATE TRIGGER passing_behind AFTER UPDATE ON t WHEN new.c = 101 BEGIN SELECT RAISE(IGNORE); END`,
      `CREATE TRIGGER refusing AFTER UPDATE ON t WHEN new.c = 102 BEGIN SELECT RAISE(FAIL, 'refused'); END`,
      `CREATE TRIGGER moving BEFORE UPDATE ON t WHEN new.c = 103 BEGIN
        UPDATE t SET a = a + 1000 WHERE a = old.a; END`,
      `CREATE TRIGGER taking BEFORE INSERT ON t WHEN new.c = 104 BEGIN
        INSERT INTO t VALUES (new.a, 104, 0, 104); END`,
    ],
    tables: ['t', 'log'],
    statements: [
      ...['PRAGMA recursive_triggers = 0', 'PRAGMA recursive_triggers = 1'].flatMap((setting) => [
        setting,
        'INSERT INTO t VALUES (4, 1, 4, 4) ON CONFLICT DO NOTHING',
        'INSERT INTO t VALUES (4, 1, 4, 4) ON CONFLICT(b) DO UPDATE SET c = excluded.c',
        'INSERT INTO t(b, c) VALUES (1, 4) ON CONFLICT(b) DO UPDATE SET c = excluded.a',
        'INSERT INTO t VALUES (4, 1, 4, 4) ON CONFLICT(b) DO UPDATE SET a = a + 10, d = 9',
        'INSERT INTO t VALUES (4, 1, 4, 4) ON CONFLICT(b) DO UPDATE SET d = 2',
        'INSERT INTO t VALUES (4, 1, 4, 4) ON CONFLICT(b) DO UPDATE SET c = 0 WHERE c > 1000',
        'INSERT INTO t VALUES (4, 2, 4, 9) ON CONFLICT(b) DO UPDATE SET c = 0',
        'INSERT INTO t VALUES (4, 40, 4, 9) ON CONFLICT(b) DO UPDATE SET c = 0',
        'INSERT INTO t VALUES (5, 1, 100, 5), (6, 60, 6, 6) ON CONFLICT(b) DO UPDATE SET c = excluded.c',
        'INSERT INTO t VALUES (5, 1, 101, 5), (6, 61, 6, 61) ON CONFLICT(b) DO UPDATE SET c = excluded.c',
        'INSERT INTO t VALUES (7, 70, 7, 7), (5, 1, 102, 5) ON CONFLICT(b) DO UPDATE SET c = excluded.c',
        'INSERT INTO t VALUES (5, 1, 103, 5), (8, 80, 8, 8) ON CONFLICT(b) DO UPDATE SET c = excluded.c',
        'INSERT INTO t VALUES (80, 81, 104, 80) ON CONFLICT(a) DO UPDATE SET c = -1',
        'INSERT INTO t SELECT a + 200, b, c, d + 200 FROM t WHERE a < 50 ON CONFLICT(b) DO UPDATE SET c = c + 1',
        'DELETE FROM log',
      ]),
    ],
  },
  {
    // With REPLACE beside a clause and a trigger that puts a row in the way, every key is looked up a second time.
    name: 'an upsert beside REPLACE',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY ON CONFLICT REPLACE, b UNIQUE, c UNIQUE ON CONFLICT REPLACE, d)',
      LOG,
      noteBy('ad', 'AFTER DELETE', 'old.a, old.b, old.c'),
      `CREATE TRIGGER back AFTER DELETE ON t WHEN old.d = 5 BEGIN INSERT INTO t VALUES (old.a, 50, 50, 0); END`,
      `CREATE TRIGGER other AFTER DELETE ON t WHEN old.d = 6 BEGIN INSERT INTO t VALUES (60, 9, 60, 0); END`,
      'INSERT INTO t VALUES (1, 1, 1, 1), (2, 2, 2, 2), (5, 5, 5, 5), (6, 6, 6, 6)',
    ],
    tables: ['t', 'log'],
    statements: ['PRAGMA recursive_triggers = 1', 'PRAGMA recursive_triggers = 0'].flatMap((setting) => [
      setting,
      ...['(1, 9, 2, 9)', '(5, 9, 9, 9)', '(6, 9, 9, 9)', '(9, 9, 5, 9)', '(9, 9, 6, 9)', '(9, 1, 2, 9)', '(1, 2, 5, 9)']
        .flatMap((row) => [
          'ON CONFLICT(b) DO UPDATE SET d = excluded.d',
          'ON CONFLICT(b) DO NOTHING ON CONFLICT(a) DO UPDATE SET d = excluded.d',
          'ON CONFLICT(a) DO UPDATE SET d = excluded.d ON CONFLICT(b) DO UPDATE SET d = -1',
          'ON CONFLICT(c) DO UPDATE SET d = excluded.d, c = 77',
        ].flatMap((list) => ['', ' OR REPLACE'].flatMap((conflict) => [
          'BEGIN',
          `INSERT${conflict} INTO t VALUES ${row} ${list}`,
          'SELECT * FROM t',
          'ROLLBACK',
        ]))),
    ]),
  },
  {
    name: 'the foreign keys of an upsert',
    setup: [
      'CREATE TABLE parent(a INTEGER PRIMARY KEY, b UNIQUE, c)',
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, p REFERENCES parent(b) ON UPDATE CASCADE ON DELETE SET NULL)',
      `CREATE TABLE late(a PRIMARY KEY, p REFERENCES parent DEFERRABLE INITIALLY DEFERRED,
        q REFERENCES late ON UPDATE SET NULL) WITHOUT ROWID`,
      'CREATE TABLE strict(a REFERENCES parent(b) ON UPDATE RESTRICT)',
      'INSERT INTO parent VALUES (1, 1, 1), (2, 2, 2), (3, 3, 3)',
      'INSERT INTO t VALUES (1, 1, 1), (2, 2, 2)',
      "INSERT INTO late VALUES (1, 1, 1), (2, 1, 1)",
      'INSERT INTO strict VALUES (3)',
    ],
    tables: ['parent', 't', 'late', 'strict'],
    statements: [
      'PRAGMA foreign_keys = 1',
      'INSERT INTO t VALUES (3, 1, 9) ON CONFLICT(b) DO UPDATE SET p = 2',
      'INSERT INTO t VALUES (3, 1, 2) ON CONFLICT(b) DO UPDATE SET p = 9',
      'INSERT INTO t VALUES (3, 1, 9) ON CONFLICT(b) DO UPDATE SET p = excluded.p',
      'INSERT INTO t VALUES (3, 1, 9), (4, 4, 1) ON CONFLICT(b) DO NOTHING',
      'INSERT INTO parent VALUES (1, 9, 9) ON CONFLICT(a) DO UPDATE SET b = excluded.b',
      'INSERT INTO parent VALUES (1, 9, 9) ON CONFLICT(a) DO UPDATE SET c = excluded.c',
      'INSERT INTO parent VALUES (3, 9, 9) ON CONFLICT(a) DO UPDATE SET b = 30',
      'INSERT INTO parent VALUES (9, 2, 9) ON CONFLICT(a) DO NOTHING ON CONFLICT(b) DO UPDATE SET a = excluded.a, b = 8',
      'INSERT OR REPLACE INTO parent VALUES (1, 8, 9) ON CONFLICT(a) DO UPDATE SET c = 0',
      'INSERT OR REPLACE INTO parent VALUES (1, 8, 9) ON CONFLICT(b) DO UPDATE SET c = 0',
      'INSERT OR REPLACE INTO parent VALUES (1, 7, 9) ON CONFLICT(b) DO UPDATE SET c = 0',
      'BEGIN',
      'INSERT INTO late VALUES (1, 5, 1) ON CONFLICT DO UPDATE SET p = excluded.p',
      'COMMIT',
      'INSERT INTO parent VALUES (5, 5, 5) ON CONFLICT DO NOTHING',
      'COMMIT',
      'INSERT INTO late VALUES (1, 5, 1) ON CONFLICT DO UPDATE SET a = 7',
      'INSERT INTO late VALUES (7, 5, 1) ON CONFLICT DO UPDATE SET a = 8, q = 8',
    ],
  },
  {
    name: 'an upsert within a trigger',
    setup: [
      'CREATE TABLE t(a, b)', 'CREATE TABLE counted(a PRIMARY KEY, n, last)',
      'CREATE TABLE numbered(a INTEGER PRIMARY KEY AUTOINCREMENT, b UNIQUE, n DEFAULT 0)', LOG,
      `CREATE TRIGGER count AFTER INSERT ON t BEGIN
        INSERT INTO counted VALUES (new.a, 1, new.b)
          ON CONFLICT DO UPDATE SET n = n + 1, last = new.b || excluded.last || new.rowid WHERE new.b IS NOT last;
        INSERT INTO log(a, b, c) VALUES (changes(), total_changes(), last_insert_rowid());
      END`,
      `CREATE TRIGGER note AFTER UPDATE ON counted BEGIN
        INSERT INTO numbered(b) VALUES (old.n) ON CONFLICT(b) DO UPDATE SET n = n + new.n; END`,
    ],
    tables: ['t', 'counted', 'numbered', 'log', 'sqlite_sequence'],
    isPlanLeftOut: true,
    statements: [
      "INSERT INTO t VALUES (1, 'x'), (1, 'y'), (2, 'x'), (1, 'y'), (1, 'z')",
      "INSERT OR IGNORE INTO t VALUES (1, 'x'), (1, 'q'), (2, NULL)",
      "INSERT OR REPLACE INTO t VALUES (1, 'x'), (2, 'q'), (3, NULL)",
      'DELETE FROM counted WHERE a = 2',
      'INSERT INTO t SELECT b, a FROM t',
    ],
  },
  {
    name: 'an upsert with AUTOINCREMENT',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY AUTOINCREMENT, b UNIQUE, c)',
      'CREATE TABLE of_update(a INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      'CREATE TABLE of_other(a INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      'CREATE TABLE of_insert(a INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      'CREATE TRIGGER i AFTER INSERT ON t BEGIN INSERT INTO of_insert(b) VALUES (new.a); END',
      'CREATE TRIGGER c AFTER UPDATE OF c ON t BEGIN INSERT INTO of_update(b) VALUES (old.c); END',
      'CREATE TRIGGER b BEFORE UPDATE OF b ON t BEGIN INSERT INTO of_other(b) VALUES (old.c); END',
    ],
    tables: ['t', 'of_update', 'of_other', 'of_insert'],
    shown: { t: 'rowid, * FROM sqlite_sequence; SELECT *' },
    statements: [
      `INSERT INTO t(b, c) VALUES (1, 1), (2, 2), (1, 3) ON CONFLICT(b) DO UPDATE SET c = excluded.a
        ON CONFLICT(a) DO UPDATE SET b = 7`,
      'INSERT INTO t(b, c) VALUES (1, 1) ON CONFLICT DO NOTHING',
      'INSERT INTO t(b, c) VALUES (1, 1) ON CONFLICT DO UPDATE SET a = 50',
      'INSERT INTO t(b, c) VALUES (3, 1) ON CONFLICT DO UPDATE SET a = 50',
      'INSERT INTO t VALUES (100, 3, 1) ON CONFLICT(b) DO UPDATE SET c = 9',
      'INSERT INTO t(b) VALUES (4)',
    ],
  },
  {
    // Which program is written first shows in the rowids of sqlite_sequence.
    name: 'the order of the sequences of an upsert',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c UNIQUE, d UNIQUE ON CONFLICT REPLACE, n)',
      ...['x', 'y', 'z', 'w'].map((name) => `CREATE TABLE ${name}(a INTEGER PRIMARY KEY AUTOINCREMENT, b)`),
      'CREATE TRIGGER i AFTER INSERT ON t BEGIN INSERT INTO z(b) VALUES (1); END',
      'CREATE TRIGGER d AFTER DELETE ON t BEGIN INSERT INTO w(b) VALUES (1); END',
      'CREATE TRIGGER n AFTER UPDATE OF n ON t BEGIN INSERT INTO x(b) VALUES (1); END',
      'CREATE TRIGGER b AFTER UPDATE OF b ON t BEGIN INSERT INTO y(b) VALUES (1); END',
    ],
    tables: ['t'],
    shown: { t: 'rowid, * FROM sqlite_sequence; SELECT *' },
    statements: ['PRAGMA recursive_triggers = 1', 'PRAGMA recursive_triggers = 0'].flatMap((setting) => [
      setting,
      ...[
        'ON CONFLICT(c) DO UPDATE SET b = 5 ON CONFLICT(a) DO UPDATE SET n = 5',
        'ON CONFLICT(c) DO UPDATE SET b = 5 ON CONFLICT(b) DO UPDATE SET n = 5',
        'ON CONFLICT(b) DO UPDATE SET n = 5 ON CONFLICT(c) DO UPDATE SET b = 5',
        'ON CONFLICT(d) DO UPDATE SET n = 5 ON CONFLICT DO UPDATE SET b = 5',
        'ON CONFLICT(c) DO NOTHING ON CONFLICT DO UPDATE SET n = 5, b = 5',
      ].flatMap((list) => [
        `INSERT INTO t VALUES (1, 1, 1, 1, 1) ${list}`, 'DELETE FROM sqlite_sequence', 'DELETE FROM t',
      ]),
    ]),
  },
];

export const plannerUpsertCases = createChangeCases(topics);
