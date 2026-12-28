import { askForValue } from '../../bench.mjs';
import { createStatementCheck } from '../../connection/sessions.mjs';
import { parseRunAnswer } from '../../planner/sessions.mjs';
import { askSqlite } from '../../syntax/judging.mjs';
import {
  addAccesses, buildRunQuestion, encodeStatement, normalizeShownText, parseAccesses, statementToHex,
} from '../../syntax/questions.mjs';
import { createTopicCases } from '../../topics.mjs';

// What the authorizer of a connection hears of while statements run one behind the other, in the order of sqlite3: of
// each access once, whatever the engine reads for itself before, and of the statements that a virtual table runs. The
// cases of statements.mjs hold the accesses of one statement alone, but for many more of them. What a topic names as
// unasked sqlite3 alone hears, as the README of the package says, and what it names as ignored or denied is the one
// access that both authorizers ignore or deny.

// How SQLite loads the statistics that an ANALYZE wrote.
const loadedStatisticsPattern = /^READ 'sqlite_stat1' '(?:idx|stat)' /u;

// How SQLite fills the new database, behind the ATTACH of it.
const copiedByVacuumPattern = /^(?!ATTACH )/u;

// The foreign keys that stand around the primary key of p, where that is the rowid and where p has none.
const keysAroundRowid = {
  'keys that act': [
    'CREATE TABLE p(id INTEGER PRIMARY KEY, b UNIQUE)',
    'CREATE UNIQUE INDEX i ON p(id)',
    'CREATE TABLE other(a REFERENCES p ON UPDATE CASCADE, b REFERENCES p ON UPDATE SET NULL)',
  ],
  'a key that does not fit': [
    'CREATE TABLE p(id INTEGER PRIMARY KEY, b)',
    'CREATE TABLE other(a, b, FOREIGN KEY (a, b) REFERENCES p)',
  ],
  'a broken key of its own': [
    'CREATE TABLE p(id INTEGER PRIMARY KEY REFERENCES other, b)',
    'CREATE TABLE other(a PRIMARY KEY, b)',
  ],
  'a key to a missing table': [
    'CREATE TABLE p(id INTEGER PRIMARY KEY REFERENCES missing, b)',
    'CREATE TABLE other(a, b)',
  ],
};
const keysWithoutRowid = {
  'a key that acts, WITHOUT ROWID': [
    'CREATE TABLE p(id PRIMARY KEY, b UNIQUE ON CONFLICT REPLACE) WITHOUT ROWID',
    'CREATE TABLE other(a REFERENCES p ON DELETE CASCADE, b)',
  ],
  'a key that does not fit, WITHOUT ROWID': [
    'CREATE TABLE p(id PRIMARY KEY, b UNIQUE) WITHOUT ROWID',
    'CREATE TABLE other(a, b, FOREIGN KEY (a, b) REFERENCES p)',
  ],
};

const changesOfPrimaryKey = [
  'UPDATE p SET id = 5 WHERE id = 1',
  'UPDATE p SET id = 5, b = 6 WHERE 0',
  'UPDATE OR REPLACE p SET id = 4 WHERE id = 3',
  'UPDATE p SET id = 7 FROM other WHERE p.id = other.a',
  'INSERT INTO p VALUES (4, 5) ON CONFLICT (id) DO UPDATE SET id = 10',
  'INSERT INTO p VALUES (11, NULL) ON CONFLICT (id) DO UPDATE SET id = 12',
  'INSERT INTO p VALUES (15, NULL), (16, NULL) ON CONFLICT (id) DO UPDATE SET id = 17',
];
const changesOfRowid = [
  'UPDATE p SET rowid = 5 WHERE id = 1',
  'UPDATE p SET id = 6, rowid = 7 WHERE id = 2',
  'UPDATE p SET rowid = 8, id = 9 WHERE id = 3',
  'INSERT INTO p VALUES (13, NULL) ON CONFLICT (id) DO UPDATE SET rowid = 14',
];

// The authorizer calls a column by its name, and the rowid ROWID.
const buildIgnoredChangeTopics = (column, tablesByKeys, changes) =>
  Object.entries(tablesByKeys).map(([keys, tables]) => ({
    name: `an ignored change of ${column} with ${keys}`,
    setup: [
      ...tables,
      'INSERT INTO other VALUES (1, 2)',
      'INSERT INTO p VALUES (1, 1), (2, 2), (3, 3), (4, 4)',
    ],
    statements: ['PRAGMA foreign_keys = ON', ...changes],
    ignored: `UPDATE 'p' '${column}' 'main' NULL`,
  }));

// An INSERT with a fault asks for the parent columns of its keys, and for no column of a child.
const deniedKeyTopics = Object.entries({
  'the parent of a key': "READ 'p' 'a' 'main' NULL",
  'the child of a key': "READ 'child' 'a' 'main' NULL",
}).map(([column, denied]) => ({
  name: `a denied read of ${column} behind a fault`,
  setup: [
    'CREATE TABLE p(a PRIMARY KEY)',
    'CREATE TABLE t(a REFERENCES p, b UNIQUE, c DEFAULT (nosuch()))',
    'CREATE TABLE child(a REFERENCES t(b))',
  ],
  statements: [
    'PRAGMA foreign_keys = ON',
    'INSERT INTO t VALUES (NULL, 1, 2), (NULL, 2, 3)',
    'INSERT INTO t(a) VALUES (1)',
    'INSERT OR REPLACE INTO t(a) VALUES (1)',
    "INSERT INTO t VALUES (1, 2, ('x' COLLATE nosuch) = 'y')",
    'INSERT INTO t VALUES (1, 2, 3) ON CONFLICT (b) DO UPDATE SET c = nosuch',
    'INSERT INTO t VALUES (1, 2, 3), (4, 5, 6) ON CONFLICT (b) DO UPDATE SET b = 7 WHERE nosuch',
    'INSERT OR REPLACE INTO t VALUES (1, 2, 3) ON CONFLICT (b) DO UPDATE SET c = nosuch',
    "UPDATE t SET a = 1, b = 2, c = ('x' COLLATE nosuch) = 'y'",
  ],
  denied: denied,
}));

const topics = [
  ...['id', 'ROWID'].flatMap((column) =>
    buildIgnoredChangeTopics(column, keysAroundRowid, [...changesOfPrimaryKey, ...changesOfRowid])),
  ...buildIgnoredChangeTopics('id', keysWithoutRowid, changesOfPrimaryKey),
  ...deniedKeyTopics,
  {
    name: 'an ignored query of an INSERT',
    setup: [
      'CREATE TABLE t(a, b UNIQUE, c DEFAULT (nosuch()))',
      'INSERT INTO t VALUES (1, 2, 3)',
      'CREATE TABLE u(a, b, c)',
      'INSERT INTO u VALUES (4, 5, 6)',
      'CREATE TABLE child(a REFERENCES t(c), b NOT NULL ON CONFLICT REPLACE DEFAULT (nosuch()) REFERENCES missing)',
      'CREATE VIEW v AS SELECT a FROM u',
      'CREATE TRIGGER i INSTEAD OF INSERT ON v BEGIN INSERT INTO u(b) VALUES (new.a); END',
    ],
    statements: [
      'PRAGMA foreign_keys = ON',
      'INSERT INTO t SELECT 1, 2, 3',
      'INSERT INTO t(rowid, a) SELECT 1, 2 WHERE 1 ON CONFLICT (rowid) DO UPDATE SET (b, c) = (SELECT 5, 6)',
      'INSERT INTO t(a) SELECT 1 WHERE 1 ON CONFLICT (nosuch) DO UPDATE SET nosuch = 1',
      'INSERT INTO t(a, b) SELECT 1',
      'INSERT INTO t(a) SELECT 1 RETURNING nosuch',
      'INSERT INTO t(nosuch) SELECT 1',
      'REPLACE INTO t SELECT 1, 2, 3',
      'INSERT INTO child SELECT 1, 2 UNION SELECT 3, 4',
      'INSERT INTO v SELECT 1',
    ],
    ignored: 'SELECT NULL NULL NULL NULL',
  },
  {
    name: 'an ignored query of an INSERT in a trigger',
    setup: [
      'CREATE TABLE t(a, b DEFAULT (nosuch()))',
      'CREATE TABLE log(a, b)',
      'CREATE TRIGGER r AFTER INSERT ON log BEGIN INSERT INTO t SELECT 1; UPDATE log SET b = changes(); END',
    ],
    statements: ['INSERT INTO log(a) VALUES (1)', 'INSERT INTO log(a) SELECT 1'],
    ignored: "SELECT NULL NULL NULL 'r'",
  },
  {
    name: 'an ignored query that gives columns their values',
    setup: [
      'CREATE TABLE t(a, b, c)',
      'INSERT INTO t VALUES (1, 2, 3)',
      'CREATE TABLE u(x, y)',
      'INSERT INTO u VALUES (4, 5)',
    ],
    statements: [
      'UPDATE t SET b = (SELECT 5)',
      'UPDATE t SET (b) = (SELECT 5)',
      'UPDATE t SET (b, c) = (SELECT 5, 6)',
      'UPDATE t SET (b, c) = (SELECT x, y FROM u)',
      'UPDATE t SET (b, c) = (SELECT 5, 6) FROM u',
      'INSERT INTO t(rowid, a) VALUES (1, 2) ON CONFLICT (rowid) DO UPDATE SET (b, c) = (SELECT 5, 6)',
    ],
    ignored: 'SELECT NULL NULL NULL NULL',
  },
  {
    name: 'rows and triggers',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b DEFAULT 7)',
      'CREATE TABLE log(a)',
      'CREATE INDEX i ON t(b)',
      'CREATE TRIGGER r AFTER INSERT ON t BEGIN INSERT INTO log VALUES (new.a); DELETE FROM log WHERE a = 7; END',
    ],
    statements: [
      'INSERT INTO t(b) VALUES (5), (6)',
      'INSERT INTO t(b) VALUES (5), (6)',
      'SELECT upper(b) FROM t WHERE a = 1',
      'SELECT count(*) FROM t',
      'UPDATE t SET b = b + 1 WHERE a = 2',
      'DELETE FROM t WHERE b = 5',
      'DELETE FROM log',
      'INSERT INTO log SELECT a FROM t',
      'REPLACE INTO t VALUES (1, 2) RETURNING b',
    ],
  },
  {
    name: 'transactions and settings',
    setup: ['CREATE TABLE t(a)'],
    statements: [
      'BEGIN',
      'SAVEPOINT s',
      'INSERT INTO t VALUES (1)',
      'ROLLBACK TO s',
      'RELEASE s',
      'COMMIT',
      'BEGIN IMMEDIATE',
      'ROLLBACK',
      'PRAGMA user_version = 5',
      'PRAGMA main.user_version',
      'PRAGMA table_info(t)',
      'PRAGMA foreign_keys = ON',
      'PRAGMA journal_mode',
      'PRAGMA no_such_pragma',
    ],
  },
  {
    name: 'changes of the schema',
    setup: ['CREATE TABLE t(a, b)', 'INSERT INTO t VALUES (1, 2)'],
    statements: [
      'CREATE TABLE u(a UNIQUE, b)',
      'CREATE INDEX i ON t(a) WHERE b > 0',
      'CREATE VIEW v AS SELECT a FROM t',
      'CREATE TRIGGER r AFTER DELETE ON t BEGIN SELECT 1; END',
      'REINDEX i',
      'REINDEX',
      'ALTER TABLE t RENAME TO w',
      'ALTER TABLE w RENAME COLUMN a TO c',
      'ALTER TABLE w ADD COLUMN d',
      'ALTER TABLE w DROP COLUMN d',
      'CREATE TEMP TABLE x(a)',
      'DROP TABLE x',
      'DROP TRIGGER r',
      'DROP VIEW v',
      'DROP INDEX i',
      'DROP TABLE u',
      'CREATE TABLE y AS SELECT * FROM w',
    ],
  },
  {
    name: 'a table of a module',
    setup: ['CREATE VIRTUAL TABLE box USING rtree(id, low, high)', 'CREATE TABLE t(a)'],
    statements: [
      'INSERT INTO box VALUES (1, 0, 5)',
      'CREATE VIRTUAL TABLE crate USING rtree(id, low, high)',
      'INSERT INTO crate VALUES (1, 0, 5), (2, 3, 4)',
      'ALTER TABLE crate RENAME TO barrel',
      'INSERT INTO barrel VALUES (3, 0, 5)',
      'DROP TABLE barrel',
      'INSERT INTO t VALUES (1)',
      'DROP TABLE box',
    ],
  },
  {
    name: 'a full-text index',
    setup: ['CREATE VIRTUAL TABLE papers USING fts5(title, body)', "INSERT INTO papers VALUES ('one', 'a word')"],
    statements: [
      "INSERT INTO papers VALUES ('two', 'another word')",
      'CREATE VIRTUAL TABLE letters USING fts5(body)',
      'ALTER TABLE letters RENAME TO notes',
      "INSERT INTO notes VALUES ('a word')",
      'DROP TABLE notes',
    ],
  },
  {
    name: 'other databases',
    setup: ['CREATE TABLE t(a)'],
    statements: [
      'CREATE TEMP TABLE x(a)',
      'CREATE TEMP TRIGGER r AFTER INSERT ON t BEGIN INSERT INTO x VALUES (new.a); END',
      'INSERT INTO t VALUES (1)',
      'SELECT * FROM x',
      'CREATE TEMP VIEW v AS SELECT a FROM main.t',
      'DROP VIEW v',
      'DROP TRIGGER r',
      'SELECT name FROM sqlite_schema',
      'SELECT * FROM missing',
    ],
  },
  {
    name: 'PRAGMA optimize',
    setup: [
      'CREATE TABLE t(a, b)',
      'CREATE INDEX i ON t(a)',
      'CREATE TABLE u(a UNIQUE)',
      'INSERT INTO t VALUES (1, 2), (3, 4)',
      'INSERT INTO u VALUES (1)',
      'ANALYZE u',
    ],
    statements: [
      'PRAGMA optimize(3)',
      'PRAGMA optimize',
      'PRAGMA optimize',
      ...Array.from({ length: 5 }, () => 'INSERT INTO t SELECT a, b + 1 FROM t'),
      'PRAGMA optimize(0x10003)',
      'PRAGMA main.optimize(0x10002)',
    ],
    unasked: loadedStatisticsPattern,
  },
  {
    name: 'VACUUM',
    setup: ['CREATE TABLE t(a)', 'INSERT INTO t VALUES (1)'],
    statements: [
      'VACUUM',
      'VACUUM main',
      'VACUUM temp',
      "VACUUM INTO ''",
      "VACUUM INTO ':mem' || 'ory:'",
      'VACUUM INTO 5',
    ],
    unasked: copiedByVacuumPattern,
  },
  {
    name: 'a trigger of a database that goes',
    setup: ['CREATE TABLE t(a)'],
    statements: [
      "ATTACH ':memory:' AS side",
      'CREATE TABLE side.u(a)',
      'CREATE TEMP TRIGGER r AFTER INSERT ON side.u BEGIN SELECT 1; END',
      'CREATE TEMP TRIGGER s AFTER INSERT ON side.u BEGIN SELECT 1; END',
      'DETACH side',
      'DROP TRIGGER r',
      'CREATE TEMP TABLE U(a)',
      'DROP TRIGGER s',
    ],
  },
];

// The second one is how FTS5 of SQLite sees that another connection wrote, which the one of the package asks its host.
const passedOver = new Set(['SELECT NULL NULL NULL NULL', "PRAGMA 'data_version' NULL 'main' NULL"]);
const ownTablePattern = /^[A-Z]+ '\w+_(?:node|rowid|parent|data|idx|content|docsize|config)' /u;

// The accesses in the order in which each is heard first, apart from those of the tables that a module keeps for itself.
// As the README of sqlite_schema has it, SQLite asks for a query inside a statement at another place, and as often as it
// goes over it.
const sortAccesses = (accesses, unasked) =>
{
  const heard = [...new Set(accesses)].filter((access) => !passedOver.has(access) && !unasked?.test(access));

  return {
    ofStatement: heard.filter((access) => !ownTablePattern.test(access)),
    ofModule: heard.filter((access) => ownTablePattern.test(access)),
  };
};

// The package can ask more for the tables that a module keeps for itself: SQLite prepares the statements over them once
// for a connection, and reads the node of an R*Tree without one.
const compareAccesses = async (session, statement, { unasked, ignored = '', denied = '' }) =>
{
  const encoded = encodeStatement(statement);
  const question = addAccesses(buildRunQuestion(encoded), { ignored: ignored, denied: denied });
  const sqliteAnswer = await askSqlite(session, question);
  const answers = Object.entries({ ignore: ignored, deny: denied })
    .filter(([, access]) => access !== '')
    .map(([answer, access]) => ` ${answer}:${statementToHex(encodeStatement(access))}`);
  const command = `heard ${statementToHex(encoded)}${answers.join('')}`;
  const packageAnswer = await askForValue(session.packageProgram, command);
  const [accesses, ...ran] = packageAnswer.split(' ');
  const { failure } = parseRunAnswer(ran);
  const [heard, asked] = [
    sortAccesses(sqliteAnswer.accesses, unasked),
    sortAccesses(parseAccesses(accesses)),
  ];
  const [sqliteLines, packageLines] = [
    [
      ...heard.ofStatement,
      ...heard.ofModule,
      sqliteAnswer.isTaken ? 'taken' : `refused: ${sqliteAnswer.message}`,
    ],
    [
      ...asked.ofStatement,
      ...heard.ofModule.filter((access) => asked.ofModule.includes(access)),
      failure === null ? 'taken' : `refused: ${normalizeShownText(failure.message)}`,
    ],
  ].map((lines) => lines.join('\n'));

  return sqliteLines === packageLines ? [] : [`sqlite3 hears\n${sqliteLines}\nthe package hears\n${packageLines}`];
};

export const connectionAuthorizerCases = createTopicCases({
  subject: 'the authorizer of a connection',
  firstSeed: 0,
  topics: topics,
  check: createStatementCheck(compareAccesses),
});
