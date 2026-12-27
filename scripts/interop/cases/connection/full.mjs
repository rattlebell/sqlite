import { compareConnectionTopic } from '../../connection/sessions.mjs';
import { buildLongText, fillByPlace } from '../../planner/sql-parts.mjs';
import { createTopicCases } from '../../topics.mjs';

// Statements that find a database full, or a value too long, behind an earlier change of the same transaction: that
// change is lost with some of them and kept with others. A computed value can fail by itself, as every function can,
// and a constant cannot, which is a part of what decides.

const COMPUTED = 'hex(zeroblob(5000))';
const CONSTANT = buildLongText(10_000);
const TOO_LONG = 'zeroblob(2000000000)';
const HIGHEST_ROWID = '9223372036854775807';

const FULL = 'PRAGMA max_page_count = 1';

const WITH_KEYS = 'PRAGMA foreign_keys = ON';

const plainTable = ['CREATE TABLE t(a, b)', "INSERT INTO t VALUES (1, 'a'), (2, 'b')"];
const keyedTable = [
  'CREATE TABLE t(id INTEGER PRIMARY KEY, a UNIQUE, b)',
  "INSERT INTO t VALUES (1, 1, 'a'), (2, 2, 'b')",
];
const parentAndChild = [
  'CREATE TABLE parent(id INTEGER PRIMARY KEY, b)',
  "INSERT INTO parent VALUES (1, 'a'), (2, 'b')",
  'CREATE TABLE child(a REFERENCES parent, b)',
  "INSERT INTO child VALUES (1, 'a')",
];

const beginnings = [['BEGIN IMMEDIATE'], ['SAVEPOINT s'], ['BEGIN', 'SAVEPOINT s'], []];

// The topic with each of its statements behind an earlier change, in every place where it can stand.
const placeStatements = ({ setup, settings = [FULL], statements, ...topic }) => ({
  ...topic,
  setup: ['CREATE TABLE earlier(a)', ...setup],
  statements: [
    ...settings,
    ...statements.flatMap((statement) =>
      beginnings.flatMap((beginning) => [
        ...beginning,
        'INSERT INTO earlier VALUES (1)',
        statement,
        'SELECT count(*) FROM earlier',
        'COMMIT',
      ])),
  ],
});

const createTriggers = (triggers) => triggers.map((trigger, index) => `CREATE TRIGGER r${index} ${trigger}`);

const buildTriggerTopics = (statements, triggersByName) =>
  Object.entries(triggersByName).map(([name, triggers]) => ({
    name: `a full database under ${name}`,
    setup: [
      ...plainTable,
      'CREATE TABLE log(a)',
      'CREATE TABLE last(a)',
      'CREATE TABLE keyed(a UNIQUE)',
      'CREATE VIEW v AS SELECT a, b FROM t',
      ...createTriggers(triggers),
    ],
    statements,
  }));

const LOG_INSERT = 'AFTER INSERT ON t BEGIN INSERT INTO log VALUES (new.a); END';

// Whether the trigger of a statement of one row can fail by itself decides, however deep that stands. One that runs
// within itself can come to the limit of nested ones, and counts so without PRAGMA recursive_triggers too.
const triggerTopics = [
  ...buildTriggerTopics([`INSERT INTO t VALUES (3, ${CONSTANT})`], {
    'a BEFORE INSERT trigger': ['BEFORE INSERT ON t BEGIN INSERT INTO log VALUES (hex(new.a)); END'],
    'a BEFORE INSERT trigger that cannot fail': ['BEFORE INSERT ON t BEGIN INSERT INTO log VALUES (new.a); END'],
    'an AFTER INSERT trigger': ["AFTER INSERT ON t BEGIN SELECT raise(ABORT, 'no') WHERE new.a IS NULL; END"],
    'an AFTER INSERT trigger that cannot fail': [LOG_INSERT],
    'a trigger that only reads': ['AFTER INSERT ON t BEGIN SELECT 1; END'],
    'a trigger that raises no ABORT': [
      `AFTER INSERT ON t BEGIN
        SELECT raise(IGNORE) WHERE new.a IS NULL;
        SELECT raise(FAIL, 'no') WHERE new.a IS NULL;
        SELECT raise(ROLLBACK, 'no') WHERE new.a IS NULL;
      END`,
    ],
    'a trigger with a function in its WHEN': [LOG_INSERT.replace('BEGIN', 'WHEN abs(new.a) > 1 BEGIN')],
    'a trigger with a plain WHEN': [LOG_INSERT.replace('BEGIN', 'WHEN new.a > 1 BEGIN')],
    'a trigger that fills a unique column': ['AFTER INSERT ON t BEGIN INSERT INTO keyed VALUES (new.a); END'],
    'a trigger that passes over a unique column': [
      'AFTER INSERT ON t BEGIN INSERT OR IGNORE INTO keyed VALUES (new.a); END',
    ],
    'a trigger that updates and deletes': [
      'AFTER INSERT ON t BEGIN UPDATE log SET a = 1; DELETE FROM log WHERE a = 1; DELETE FROM log; END',
    ],
    'a chain of triggers that cannot fail': [
      LOG_INSERT,
      LOG_INSERT,
      'AFTER INSERT ON log BEGIN INSERT INTO last VALUES (new.a); END',
    ],
    'a chain of triggers whose last one can fail': [
      LOG_INSERT,
      'AFTER INSERT ON log BEGIN INSERT INTO last VALUES (hex(new.a)); END',
    ],
    'two triggers in a ring': [LOG_INSERT, 'AFTER INSERT ON log BEGIN INSERT INTO t VALUES (new.a, 1); END'],
    'a trigger over its own table': ['AFTER INSERT ON t BEGIN INSERT INTO t VALUES (new.a, 1); END'],
  }),
  // A rowid that the statement gives can be no integer, and a literal NULL counts as given.
  ...buildTriggerTopics(
    ['t', 'v'].flatMap((target) => [
      `INSERT OR IGNORE INTO ${target}(rowid, b) VALUES (NULL, ${CONSTANT})`,
      `INSERT OR IGNORE INTO ${target}(b) VALUES (${CONSTANT})`,
    ]),
    {
      'triggers that see a rowid of NULL': [
        'BEFORE INSERT ON t BEGIN INSERT INTO log VALUES (new.b); END',
        'INSTEAD OF INSERT ON v BEGIN INSERT INTO log VALUES (new.b); END',
      ],
      'triggers that see no rowid in time': [
        LOG_INSERT,
        'INSTEAD OF INSERT ON v BEGIN INSERT INTO log VALUES (new.b); END',
      ],
    },
  ),
  ...buildTriggerTopics([`UPDATE t SET b = ${CONSTANT} WHERE rowid = 1`], {
    'a BEFORE UPDATE trigger': ['BEFORE UPDATE ON t BEGIN INSERT INTO log VALUES (hex(new.a)); END'],
    'an AFTER UPDATE trigger': ['AFTER UPDATE ON t BEGIN INSERT INTO log VALUES (hex(new.a)); END'],
    'an AFTER UPDATE trigger that cannot fail': ['AFTER UPDATE ON t BEGIN INSERT INTO log VALUES (new.a); END'],
    'a trigger over another column': ['AFTER UPDATE OF a ON t BEGIN INSERT INTO log VALUES (hex(new.a)); END'],
  }),
  ...buildTriggerTopics(['DELETE FROM t WHERE rowid = 1'], {
    'a BEFORE DELETE trigger': [`BEFORE DELETE ON t BEGIN INSERT INTO log VALUES (${COMPUTED}); END`],
    'an AFTER DELETE trigger': [`AFTER DELETE ON t BEGIN INSERT INTO log VALUES (${COMPUTED}); END`],
    'an AFTER DELETE trigger that cannot fail': [
      `AFTER DELETE ON t BEGIN INSERT INTO log VALUES (${CONSTANT}); END`,
    ],
  }),
  ...buildTriggerTopics([`INSERT INTO v VALUES (3, ${COMPUTED})`, `INSERT INTO v VALUES (3, ${CONSTANT})`], {
    'an INSTEAD OF trigger': ['INSTEAD OF INSERT ON v BEGIN INSERT INTO t VALUES (new.a, new.b); END'],
  }),
];

const buildActionTopic = ({ action, events = [], statements }) => ({
  name: ['a full database under a key', action, ...events.map((event) => `beside a trigger of ${event}`)].join(' '),
  setup: [
    ...parentAndChild.map((statement) => statement.replace('REFERENCES parent', `REFERENCES parent ${action}`)),
    'CREATE TABLE log(a)',
    ...createTriggers(events.map((event) => `AFTER ${event} BEGIN INSERT INTO log VALUES (${CONSTANT}); END`)),
  ],
  settings: [WITH_KEYS, FULL],
  statements,
});

// A key whose action mends what the statement breaks cannot fail, unless a trigger of the child could come between.
const actionTopics = [
  ...['', 'ON UPDATE RESTRICT', 'ON UPDATE CASCADE', 'ON UPDATE SET NULL', 'ON UPDATE SET DEFAULT']
    .flatMap((action) => [action, `${action} DEFERRABLE INITIALLY DEFERRED`])
    .map((action) => ({
      action,
      statements: [1, 2].map((id) => `UPDATE parent SET id = 5, b = ${CONSTANT} WHERE id = ${id}`),
    })),
  ...['ON DELETE CASCADE', 'ON DELETE SET NULL', 'ON DELETE SET DEFAULT'].flatMap((action) =>
    [[], ['DELETE ON child'], ['UPDATE ON child'], ['UPDATE OF b ON child']].map((events) => ({
      action,
      events: ['DELETE ON parent', ...events],
      statements: ['DELETE FROM parent WHERE id = 1', `REPLACE INTO parent VALUES (1, ${CONSTANT})`],
    }))),
].map(buildActionTopic);

const topics = [
  {
    name: 'a full database under an INSERT',
    setup: plainTable,
    statements: [
      `INSERT INTO t VALUES (3, ${COMPUTED})`,
      `INSERT INTO t VALUES (3, ${CONSTANT})`,
      `INSERT INTO t VALUES (3, 1), (4, ${COMPUTED})`,
      `INSERT INTO t VALUES (3, 1), (4, ${CONSTANT})`,
      `INSERT INTO t SELECT 1, ${COMPUTED}`,
      `INSERT INTO t SELECT 1, ${CONSTANT}`,
      `INSERT INTO t SELECT a, ${COMPUTED} FROM t`,
      `INSERT INTO t SELECT a, ${CONSTANT} FROM t`,
      `INSERT INTO t SELECT count(*), ${CONSTANT} FROM t`,
      `INSERT INTO t SELECT a, ${CONSTANT} FROM t ORDER BY b DESC LIMIT 1`,
      `INSERT OR REPLACE INTO t VALUES (1, ${COMPUTED})`,
      `INSERT INTO t VALUES (3, ${COMPUTED}) RETURNING a`,
      `INSERT INTO t VALUES (3, ${CONSTANT}) RETURNING a`,
    ],
  },
  {
    name: 'a full database under an INSERT that checks its rows',
    setup: [
      'CREATE TABLE t(a NOT NULL, b)',
      'CREATE TABLE checked(a CHECK (a > 0), b)',
      'CREATE TABLE strict(b TEXT) STRICT',
      `CREATE TABLE filled(b DEFAULT (${COMPUTED}))`,
    ],
    statements: [
      ...['', 'OR IGNORE', 'OR FAIL', 'OR ROLLBACK', 'OR ABORT'].map((action) =>
        `INSERT ${action} INTO t VALUES (3, 1), (4, ${CONSTANT})`),
      `INSERT INTO checked VALUES (3, 1), (4, ${CONSTANT})`,
      `INSERT INTO strict VALUES ('a'), (${CONSTANT})`,
      `INSERT INTO strict VALUES (${CONSTANT})`,
      'INSERT INTO filled DEFAULT VALUES',
    ],
  },
  {
    name: 'a full database under a REPLACE and an upsert',
    setup: keyedTable,
    statements: [
      `REPLACE INTO t VALUES (1, 1, ${COMPUTED})`,
      `REPLACE INTO t VALUES (7, 7, ${COMPUTED})`,
      `REPLACE INTO t VALUES (NULL, 1, ${COMPUTED})`,
      `REPLACE INTO t(a, b) VALUES (1, ${COMPUTED})`,
      `REPLACE INTO t VALUES (1, 1, ${CONSTANT})`,
      `UPDATE OR REPLACE t SET a = 2, b = ${COMPUTED} WHERE id = 1`,
      `UPDATE OR REPLACE t SET id = 2, b = ${COMPUTED} WHERE id = 1`,
      `INSERT INTO t VALUES (1, 1, 1) ON CONFLICT DO UPDATE SET b = ${COMPUTED}`,
      `INSERT INTO t(a, b) VALUES (1, 1), (2, 2) ON CONFLICT(a) DO UPDATE SET b = ${COMPUTED}`,
      `INSERT INTO t VALUES (4, 4, ${COMPUTED}) ON CONFLICT DO NOTHING`,
    ],
  },
  ...[
    ['no index', []],
    ['an index over an expression', ['CREATE INDEX i ON t(a + 1)']],
    ['a partial index', ['CREATE INDEX i ON t(b) WHERE a > 5']],
    ['a plain index', ['CREATE INDEX i ON t(b)']],
  ].flatMap(([name, indexes]) =>
    ['before', 'behind'].map((place) => ({
      name: `a full database under a REPLACE, ${name} ${place} the unique one`,
      setup: [
        ...plainTable,
        ...(place === 'before' ? indexes : []),
        'CREATE UNIQUE INDEX one ON t(a)',
        ...(place === 'behind' ? indexes : []),
      ],
      statements: [`REPLACE INTO t VALUES (1, ${COMPUTED})`, `REPLACE INTO t VALUES (5, ${COMPUTED})`],
    }))),
  {
    name: 'a full database under a REPLACE that runs the triggers of the row that goes',
    setup: [
      ...plainTable,
      'CREATE UNIQUE INDEX i ON t(a)',
      'CREATE TRIGGER r AFTER DELETE ON t BEGIN SELECT 1; END',
    ],
    settings: ['PRAGMA recursive_triggers = ON', FULL],
    statements: [`REPLACE INTO t VALUES (1, ${COMPUTED})`],
  },
  {
    name: 'a full database under an UPDATE and a DELETE',
    setup: keyedTable,
    statements: [
      `UPDATE t SET b = ${COMPUTED} WHERE id = 1`,
      `UPDATE t SET b = ${COMPUTED} WHERE a = 1`,
      `UPDATE t SET id = 9, b = ${COMPUTED} WHERE id = 1`,
      `UPDATE t SET b = ${COMPUTED}`,
      `UPDATE t SET b = ${CONSTANT}`,
      `UPDATE t SET b = ${COMPUTED} WHERE id IN (1, 2)`,
      `UPDATE t SET b = ${COMPUTED} WHERE id > 1`,
      `UPDATE t SET b = ${COMPUTED} FROM earlier WHERE t.id = 1`,
      `UPDATE t SET b = ${CONSTANT} WHERE id = 1 RETURNING a`,
      'DELETE FROM t WHERE id = 1',
      'DELETE FROM t',
    ],
  },
  {
    name: 'a full database under a table WITHOUT ROWID',
    setup: [
      'CREATE TABLE t(a PRIMARY KEY, b, c UNIQUE) WITHOUT ROWID',
      "INSERT INTO t VALUES (1, 'a', 1), (2, 'b', 2)",
      'CREATE TABLE lone(a PRIMARY KEY, b) WITHOUT ROWID',
      "INSERT INTO lone VALUES (1, 'a')",
    ],
    statements: [
      `INSERT INTO t VALUES (3, ${COMPUTED}, 3)`,
      `REPLACE INTO t VALUES (1, ${COMPUTED}, 2)`,
      `REPLACE INTO lone VALUES (1, ${COMPUTED})`,
      `INSERT OR REPLACE INTO lone VALUES (3, 1), (4, ${CONSTANT})`,
      `INSERT INTO t VALUES (1, 1, 1) ON CONFLICT(c) DO UPDATE SET b = ${COMPUTED}`,
      `UPDATE t SET b = ${COMPUTED} WHERE a = 1`,
      `UPDATE t SET a = 5, b = ${COMPUTED} WHERE a = 1`,
    ],
  },
  {
    name: 'a full database under foreign keys',
    setup: parentAndChild,
    settings: [WITH_KEYS, FULL],
    statements: [
      `INSERT INTO child VALUES (1, ${COMPUTED})`,
      `INSERT INTO child VALUES (1, 1), (2, ${CONSTANT})`,
      `REPLACE INTO child VALUES (1, ${COMPUTED})`,
      `UPDATE child SET b = ${CONSTANT} WHERE rowid = 1`,
      `UPDATE child SET a = 2, b = ${CONSTANT} WHERE rowid = 1`,
      `INSERT INTO parent VALUES (3, ${COMPUTED})`,
      `REPLACE INTO parent VALUES (2, ${COMPUTED})`,
      `REPLACE INTO parent VALUES (3, ${COMPUTED})`,
      `UPDATE parent SET b = ${CONSTANT} WHERE id = 1`,
      `UPDATE parent SET id = 5, b = ${CONSTANT} WHERE id = 2`,
    ],
  },
  ...actionTopics,
  ...triggerTopics,
  {
    name: 'a full database under a change of the schema',
    setup: [...plainTable, 'CREATE TABLE long(a)', `INSERT INTO long VALUES (${CONSTANT})`],
    statements: [
      'CREATE TABLE other(a, b)',
      'CREATE TABLE other(a UNIQUE, b)',
      `CREATE TABLE other AS SELECT ${CONSTANT} AS b FROM t`,
      'CREATE INDEX other ON long(a)',
      'CREATE UNIQUE INDEX other ON long(a)',
      `CREATE VIEW other AS SELECT ${CONSTANT}`,
      `CREATE TRIGGER other AFTER INSERT ON t BEGIN SELECT ${CONSTANT}; END`,
      `ALTER TABLE t ADD COLUMN c DEFAULT ${CONSTANT}`,
      `ALTER TABLE t RENAME COLUMN a TO ${'x'.repeat(10_000)}`,
      `ALTER TABLE t RENAME TO ${'x'.repeat(10_000)}`,
    ],
  },
  {
    name: 'a full database under an ANALYZE',
    setup: keyedTable,
    statements: ['ANALYZE', 'ANALYZE t'],
  },
  {
    name: 'a full database under a table of fts5',
    setup: ['CREATE VIRTUAL TABLE t USING fts5(b)', "INSERT INTO t VALUES ('a')"],
    statements: [
      `INSERT INTO t VALUES (${CONSTANT})`,
      `INSERT INTO t VALUES ('b'), (${CONSTANT})`,
      `INSERT INTO t VALUES (${CONSTANT}) RETURNING rowid`,
    ],
  },
  {
    // One more row at the end of the last node splits it, and the new node fits in no page that is there. The package
    // writes the nodes in another order, so what the counters say of those before the failure is another number.
    name: 'a full database under an R-tree',
    toComparedCounters: () => [],
    setup: ['CREATE VIRTUAL TABLE t USING rtree(id, x, y)', fillByPlace('t', 85, (i) => [i + 1, i, i + 1])],
    statements: [
      'INSERT INTO t VALUES (100, 85, 86)',
      'INSERT INTO t VALUES (100, 85, 86), (101, 86, 87)',
      'INSERT INTO t VALUES (100, 85, 86) RETURNING id',
    ],
  },
  {
    // An UPDATE with FROM is left out: sqlite3 takes it for one of a single row, and the package does not.
    name: 'a full database under an UPDATE and a DELETE of a table of fts5',
    setup: ['CREATE VIRTUAL TABLE t USING fts5(b)', "INSERT INTO t VALUES ('a'), ('b'), ('c')"],
    statements: [
      `UPDATE t SET b = ${CONSTANT} WHERE rowid = 1`,
      `UPDATE t SET b = ${COMPUTED} WHERE rowid = 1`,
      `UPDATE t SET b = ${CONSTANT} WHERE rowid > 1`,
      `UPDATE t SET b = ${CONSTANT}`,
      'DELETE FROM t WHERE rowid = 1',
      'DELETE FROM t WHERE rowid > 1',
    ],
  },
  {
    name: 'no rowid that is free',
    setup: [
      'CREATE TABLE t(id INTEGER PRIMARY KEY AUTOINCREMENT, b)',
      `INSERT INTO t VALUES (${HIGHEST_ROWID}, 1)`,
    ],
    settings: [],
    statements: [
      'INSERT INTO t(b) VALUES (1)',
      'INSERT INTO t(b) VALUES (1), (2)',
      'INSERT INTO t(b) VALUES (abs(1)), (2)',
    ],
  },
  {
    name: 'a value that is too long',
    setup: keyedTable,
    settings: [],
    statements: [
      `INSERT INTO t VALUES (3, 3, ${TOO_LONG})`,
      `INSERT INTO t VALUES (3, 3, 1), (4, 4, ${TOO_LONG})`,
      `INSERT INTO t SELECT id + 5, a + 5, ${TOO_LONG} FROM t`,
      `REPLACE INTO t VALUES (1, 1, ${TOO_LONG})`,
      `INSERT INTO t VALUES (1, 1, 1) ON CONFLICT DO UPDATE SET b = ${TOO_LONG}`,
      `INSERT INTO t VALUES (3, 3, ${TOO_LONG}) RETURNING a`,
      `UPDATE t SET b = ${TOO_LONG} WHERE id = 1`,
      `UPDATE t SET b = ${TOO_LONG} WHERE a = 1`,
      `UPDATE t SET b = ${TOO_LONG}`,
      `DELETE FROM t WHERE id = 1 AND ${TOO_LONG} IS NOT NULL`,
      `DELETE FROM t WHERE ${TOO_LONG} IS NOT NULL`,
      `CREATE TABLE other AS SELECT ${TOO_LONG} AS b`,
      `CREATE INDEX other ON t(${TOO_LONG})`,
      `SELECT ${TOO_LONG}`,
    ],
  },
  {
    name: 'a value that is too long for a virtual table',
    setup: [
      'CREATE VIRTUAL TABLE t USING fts5(b)',
      "INSERT INTO t VALUES ('b'), ('c')",
      'CREATE VIRTUAL TABLE places USING rtree(id, x, y)',
      'INSERT INTO places VALUES (5, 1, 2), (6, 1, 2)',
    ],
    settings: [],
    statements: [
      `INSERT INTO t VALUES (${TOO_LONG})`,
      `INSERT INTO t VALUES ('a'), (${TOO_LONG})`,
      `UPDATE t SET b = ${TOO_LONG} WHERE rowid = 1`,
      `UPDATE t SET b = ${TOO_LONG}`,
      `DELETE FROM t WHERE rowid = 1 AND ${TOO_LONG} IS NOT NULL`,
      `INSERT INTO places VALUES (1, 1, ${TOO_LONG})`,
      `INSERT INTO places VALUES (1, 1, 2), (2, 1, ${TOO_LONG})`,
      `UPDATE places SET y = ${TOO_LONG} WHERE id = 5`,
      `UPDATE places SET y = ${TOO_LONG}`,
    ],
  },
];

export const fullDatabaseCases = createTopicCases({
  subject: 'connection',
  firstSeed: 0,
  topics: topics.map(placeStatements),
  check: compareConnectionTopic,
});
