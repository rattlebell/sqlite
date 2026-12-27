import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

import { expectNoDifferences } from '../../differences.mjs';
import { loadDamagedFile, openDamagedFile, rewrite } from '../../planner/damaged-files.mjs';
import {
  findDifferences, openSession, startDatabase, toSessionPath, withoutPlans,
} from '../../planner/sessions.mjs';
import { buildNumbers } from '../../planner/sql-parts.mjs';
import { createTopicCases } from '../../topics.mjs';
import { randomCheckCases } from './random-checks.mjs';

// PRAGMA integrity_check, quick_check, and foreign_key_check over files whose rows do not fit their schema any more.
// The messages of both sides have to be the same in their order.

const checks = ['PRAGMA integrity_check', 'PRAGMA quick_check', 'PRAGMA integrity_check(2)', 'PRAGMA integrity_check(t)'];

// Where the header of a database has the number of the free pages.
const FREE_PAGE_COUNT_OFFSET = 36;

// The file with the first place of each of these bytes in the place of others, both in hex.
const replaceBytes = (file, replacements) =>
{
  const replaced = Buffer.from(file);

  for (const [bytes, others] of replacements)
  {
    const place = replaced.indexOf(Buffer.from(bytes, 'hex'));
    assert.notEqual(place, -1, `the file does not hold ${bytes}`);
    replaced.set(Buffer.from(others, 'hex'), place);
  }

  return replaced;
};

const repeat = (count, value) => Array.from({ length: count }, () => value);

// Entries of an index that are off by a unit in the last place, with larger ones behind them. The search for one of
// them looks ten entries back from the one that it compared last.
const buildImpreciseTopic = (largerCount) => ({
  name: `eleven entries that are not precise in front of ${largerCount}`,
  setup: [
    'CREATE TABLE t(a)',
    'CREATE INDEX i ON t(a * 0.1)',
    `INSERT INTO t VALUES ${[...repeat(11, '(3)'), ...repeat(largerCount, '(7)')].join(', ')}`,
  ],
  replacements: repeat(11, ['3fd3333333333334', '3fd3333333333333']),
});

// The count of free pages in the header is wrong. Each view that stands before the schema table in the order of the
// check changes what sqlite3 looks at beside the trees.
const buildFreePageTopic = (viewNames) => ({
  name: `a wrong count of free pages, views: ${viewNames.length}`,
  setup: [
    'CREATE TABLE u(a)',
    'DROP TABLE u',
    ...viewNames.map((name) => `CREATE VIEW ${name} AS SELECT 1`),
  ],
  freePageCount: 99,
  statements: [...checks, ...['v1', 'sqlite_schema'].map((name) => `PRAGMA integrity_check(${name})`)],
});

const pragmaValues = [
  ...['"2024"', "'2024'", "'1'", '"1"', "''", '2', '0', '00000000000002', '2.9', '.5', '1e1', '+2', '-2', '- 2'],
  ...['0x1', '0X2', '-0x2', '0x0', '0x7fffffff', '0x80000000', '0x100000001', '0x000000000002'],
  ...['2147483647', '2147483648', '4294967297', '99999999999', '-2147483648', '-99999999999', 'on', 't'],
];

const topics = [
  {
    name: 'every form of a value',
    setup: ['CREATE TABLE t(a)', 'CREATE TABLE "2024"(a)', 'INSERT INTO t VALUES (NULL), (NULL), (NULL)'],
    damage: [rewrite('t', 'CREATE TABLE t(a NOT NULL)')],
    statements: ['integrity_check', 'quick_check', 'foreign_key_check'].flatMap((pragma) =>
      pragmaValues.flatMap((value) => [`PRAGMA ${pragma}(${value})`, `PRAGMA main.${pragma} = ${value}`])),
  },
  {
    name: 'several damaged databases',
    setup: ['CREATE TABLE t(a)', 'CREATE TABLE u(a)', 'CREATE TABLE w(a)', 'INSERT INTO t VALUES (NULL), (NULL)'],
    damage: ["DELETE FROM sqlite_schema WHERE name IN ('u', 'w')", rewrite('t', 'CREATE TABLE t(a NOT NULL)')],
    copyNames: ['second.db', 'third.db'],
    statements: [
      "ATTACH 'second.db' AS second",
      'CREATE TEMP TABLE x(a)',
      "ATTACH 'third.db' AS third",
      ...Array.from({ length: 13 }, (_, i) => `PRAGMA integrity_check(${i + 1})`),
      ...checks,
      ...['integrity_check(3)', 'quick_check', 'quick_check(t)'].map((check) => `PRAGMA second.${check}`),
      'DETACH second',
      ...[4, 5, 8, 9].map((most) => `PRAGMA quick_check(${most})`),
    ],
  },
  {
    name: 'a record that cannot be read in front of another database',
    setup: ['CREATE TABLE t(a)', "INSERT INTO t VALUES (NULL), (x'deadbeef'), (NULL)"],
    damage: [rewrite('t', 'CREATE TABLE t(a NOT NULL)')],
    replacements: [['0214deadbeef', '7f14deadbeef']],
    copyNames: ['second.db'],
    statements: [
      "ATTACH 'second.db' AS second",
      ...checks,
      'PRAGMA integrity_check(1)',
      ...['main', 'second', 'temp'].map((schema) => `PRAGMA ${schema}.integrity_check`),
    ],
  },
  ...[[], ['v1'], ['v1', 'v2'], ['v1', 'v2', 'v3']].map(buildFreePageTopic),
  ...[1, 2, 3, 4].map(buildImpreciseTopic),
  ...[
    { form: 'a table with a rowid', table: 'CREATE TABLE t(a, b)' },
    { form: 'a table without a rowid', table: 'CREATE TABLE t(a, b, PRIMARY KEY (b)) WITHOUT ROWID' },
  ].map(({ form, table }) => ({
    name: `an index by a collation that is gone, of ${form}`,
    setup: [
      table,
      'CREATE INDEX i ON t(a)',
      'CREATE INDEX j ON t(b)',
      'INSERT INTO t VALUES (1, 2)',
    ],
    damage: [rewrite('i', 'CREATE INDEX i ON t(a COLLATE mine)')],
  })),
  { name: 'a sound database', setup: ['CREATE TABLE t(a, b)', 'CREATE INDEX i ON t(a)', 'INSERT INTO t VALUES (1, 2)'] },
  {
    name: 'NULL under a NOT NULL that came later',
    setup: [
      'CREATE TABLE t(a, b INT, c TEXT, d DEFAULT 5)',
      "INSERT INTO t VALUES (1, NULL, 'x', 1), (NULL, 2, NULL, NULL), (NULL, NULL, NULL, 3)",
    ],
    damage: [rewrite('t', 'CREATE TABLE t(a NOT NULL, b INT NOT NULL, c TEXT NOT NULL, d NOT NULL DEFAULT 5)')],
  },
  {
    name: 'rows from before a column',
    setup: ['CREATE TABLE t(a)', 'INSERT INTO t VALUES (1), (2)'],
    damage: [
      rewrite('t', "CREATE TABLE t(a, b NOT NULL, c TEXT DEFAULT 7, d INT NOT NULL DEFAULT 'x', e INT DEFAULT '9')"),
    ],
  },
  {
    name: 'types',
    setup: [
      'CREATE TABLE t(a, b, c, d, e)',
      "INSERT INTO t VALUES (1, 2, 3, 4, 5), (1.5, 2.5, 3.0, 4.5, 5.5), ('1', '2.5', '0x10', '4', '5')",
      "INSERT INTO t VALUES ('a', 'b', 'c', 'd', 'e'), (x'31', x'32', x'33', x'34', x'35')",
      "INSERT INTO t VALUES (NULL, NULL, NULL, NULL, NULL), (' 1 ', '1e3', '9223372036854775808', '1x', '')",
    ],
    damage: [rewrite('t', 'CREATE TABLE t(a TEXT, b INT, c NUMERIC, d REAL, e BLOB)')],
  },
  {
    name: 'types of a STRICT table',
    setup: [
      'CREATE TABLE t(a, b, c, d, e, f)',
      "INSERT INTO t VALUES (1, 2, 3, 4, 5, 6), (1.5, 2.5, 3.0, 4.5, 5.5, 6.5), ('1', '2', '3', '4', '5', '6')",
      "INSERT INTO t VALUES (x'31', x'32', x'33', x'34', x'35', x'36'), (NULL, NULL, NULL, NULL, NULL, NULL)",
    ],
    damage: [rewrite('t', 'CREATE TABLE t(a int, b Integer NOT NULL, c REAL, d TEXT, e BLOB, f ANY NOT NULL) STRICT')],
  },
  {
    name: 'a real that is no number',
    setup: ['CREATE TABLE t(a REAL, b)', 'INSERT INTO t VALUES (2.5, 1), (1.5, 2)'],
    damage: [rewrite('t', 'CREATE TABLE t(a REAL NOT NULL, b)')],
    replacements: [['3ff8000000000000', '7ff8000000000000']],
  },
  {
    name: 'CHECKs',
    setup: ['CREATE TABLE t(a, b)', 'INSERT INTO t VALUES (1, 2), (5, 2), (NULL, 2), (1, -2), (5, -2)'],
    damage: [rewrite('t', 'CREATE TABLE t(a CHECK (a < 3), b, CHECK (b > 0), CHECK (a + b <> 0))')],
    statements: [...checks, 'PRAGMA ignore_check_constraints = ON', ...checks],
  },
  {
    name: 'a CHECK that fails to compute',
    setup: ['CREATE TABLE t(a, b)', 'INSERT INTO t VALUES (NULL, 2), (1, 2), (-9223372036854775808, 3), (1, 4)'],
    damage: [rewrite('t', 'CREATE TABLE t(a NOT NULL, b CHECK (abs(a) < 3))')],
  },
  {
    name: 'entries that are missing',
    setup: [
      'CREATE TABLE t(a, b)',
      'CREATE INDEX i ON t(a) WHERE b < 3',
      'CREATE INDEX j ON t(b, a) WHERE b > 2',
      'CREATE INDEX k ON t(b)',
      'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3), (4, 4)',
    ],
    damage: [rewrite('i', 'CREATE INDEX i ON t(a)'), rewrite('j', 'CREATE INDEX j ON t(b, a)')],
  },
  {
    name: 'entries of a partial index',
    setup: [
      'CREATE TABLE t(a, b)',
      'CREATE INDEX i ON t(a) WHERE b < 3',
      'CREATE INDEX j ON t(a) WHERE b < 3',
      'CREATE INDEX k ON t(a)',
      'INSERT INTO t VALUES (1, 1), (2, 2), (3, 3), (4, 4)',
    ],
    damage: [
      rewrite('i', 'CREATE INDEX i ON t(a) WHERE b < 2'),
      rewrite('j', 'CREATE INDEX j ON t(a) WHERE b < 4'),
      rewrite('k', 'CREATE INDEX k ON t(a) WHERE b > 1'),
    ],
  },
  {
    name: 'texts that a collation takes for one',
    setup: [
      'CREATE TABLE t(a, b, c)',
      'CREATE INDEX i ON t(b COLLATE NOCASE)',
      'CREATE INDEX j ON t(c COLLATE RTRIM, b COLLATE NOCASE)',
      "INSERT INTO t VALUES ('abc', 'ABC', 'x'), ('x', 'x', 'y '), (1, 1.0, 2), (NULL, NULL, NULL)",
    ],
    damage: [
      rewrite('i', 'CREATE INDEX i ON t(a COLLATE NOCASE)'),
      rewrite('j', 'CREATE INDEX j ON t(c COLLATE RTRIM, a COLLATE NOCASE)'),
    ],
  },
  {
    name: 'keys that are there twice',
    setup: [
      'CREATE TABLE t(a, b NOT NULL)',
      'CREATE INDEX i ON t(a, b)',
      'CREATE INDEX j ON t(b)',
      'INSERT INTO t VALUES (1, 1), (1, 1), (1, 1), (NULL, 1), (NULL, 1), (2, 1), (2, 2), (2, 2)',
    ],
    damage: [rewrite('i', 'CREATE UNIQUE INDEX i ON t(a, b)'), rewrite('j', 'CREATE UNIQUE INDEX j ON t(b)')],
  },
  {
    name: 'an entry with more than the index says',
    setup: ['CREATE TABLE t(a, b)', 'CREATE INDEX i ON t(a, b)', 'INSERT INTO t VALUES (7, 1), (7, 2), (8, 9), (9, 4)'],
    damage: [rewrite('i', 'CREATE INDEX i ON t(a)')],
  },
  {
    name: 'an index on expressions',
    setup: [
      'CREATE TABLE t(a, b, c AS (a + 1), d AS (a * 2) STORED)',
      'CREATE INDEX i ON t(a + b)',
      'CREATE INDEX j ON t(c, d)',
      'CREATE UNIQUE INDEX k ON t(a * 1, c)',
      'INSERT INTO t VALUES (1, 2), (3, 4), (-3, 5)',
    ],
    damage: [rewrite('i', 'CREATE INDEX i ON t(abs(a) + b)'), rewrite('j', 'CREATE INDEX j ON t(c, a)')],
  },
  {
    name: 'an index on reals that are not precise',
    setup: [
      'CREATE TABLE t(a, b)',
      'CREATE INDEX i ON t(a * 0.1)',
      'CREATE UNIQUE INDEX j ON t(b, a * 0.1 COLLATE NOCASE)',
      'INSERT INTO t VALUES (1, 1), (3, 1), (3, 2), (7, 2)',
    ],
    replacements: [['3fd3333333333334', '3fd3333333333333'], ['3fd3333333333334', '3fd3333333333330']],
  },
  {
    name: 'generated columns',
    setup: [
      'CREATE TABLE t(a, b, c AS (a) STORED, d)',
      "INSERT INTO t VALUES (1, 'x', 2), ('4', NULL, NULL), (NULL, 5, 6)",
    ],
    damage: [
      rewrite('t', 'CREATE TABLE t(a, b, e TEXT NOT NULL AS (a), c INT NOT NULL AS (a) STORED, f INT AS (b || 1), d)'),
    ],
  },
  {
    name: 'the order of a table without a rowid',
    setup: [
      'CREATE TABLE t(a, b, c, PRIMARY KEY (a, b)) WITHOUT ROWID',
      'CREATE INDEX i ON t(c)',
      'CREATE INDEX j ON t(c, b)',
      "INSERT INTO t VALUES (1, 1, 5), (1, 2, 4), (2, 1, 4), (3, 1, 4), (4, 'x', 'y')",
    ],
    damage: [
      rewrite('t', 'CREATE TABLE t(a, b INT NOT NULL, c TEXT, PRIMARY KEY (a DESC, b)) WITHOUT ROWID'),
      rewrite('j', 'CREATE UNIQUE INDEX j ON t(c, b)'),
    ],
  },
  {
    name: 'the keys of a table without a rowid',
    setup: [
      'CREATE TABLE t(a, b, PRIMARY KEY (a, b)) WITHOUT ROWID',
      'INSERT INTO t VALUES (1, 1), (1, 2), (1, 3), (2, 3)',
    ],
    damage: [rewrite('t', 'CREATE TABLE t(a PRIMARY KEY, b) WITHOUT ROWID')],
  },
  {
    name: 'several tables with a view',
    setup: [
      'CREATE TABLE t(a)',
      'CREATE VIEW v AS SELECT * FROM t',
      'CREATE TABLE u(a, b UNIQUE)',
      'CREATE TABLE w(a PRIMARY KEY) WITHOUT ROWID',
      "INSERT INTO t VALUES (NULL), ('5')",
      "INSERT INTO u VALUES (NULL, 1), ('5', 2)",
      "INSERT INTO w VALUES (1), ('5')",
    ],
    damage: [
      rewrite('t', 'CREATE TABLE t(a INT NOT NULL)'),
      rewrite('u', 'CREATE TABLE u(a INT NOT NULL, b UNIQUE)'),
      rewrite('w', 'CREATE TABLE w(a INT PRIMARY KEY) WITHOUT ROWID'),
    ],
    statements: [
      ...checks,
      ...['v', 'u', 'w', 'x', 'sqlite_schema', '0', '-1', '3'].map((value) => `PRAGMA integrity_check(${value})`),
    ],
  },
  {
    name: 'several databases',
    setup: ['CREATE TABLE t(a)', "INSERT INTO t VALUES (NULL), ('5'), (NULL)"],
    damage: [rewrite('t', 'CREATE TABLE t(a INT NOT NULL)')],
    statements: [
      "ATTACH ':memory:' AS other",
      'CREATE TABLE other.u(a)',
      'CREATE TEMP TABLE x(a)',
      ...['', 'main.', 'temp.', 'other.'].flatMap((schema) => [
        `PRAGMA ${schema}quick_check(1)`,
        ...['100', '3', 'u', 't'].map((value) => `PRAGMA ${schema}integrity_check(${value})`),
      ]),
    ],
  },
  {
    name: 'an unused page',
    setup: ['CREATE TABLE t(a)', 'CREATE TABLE u(a)', 'CREATE TABLE w(a UNIQUE)', "INSERT INTO t VALUES ('5')"],
    damage: ["DELETE FROM sqlite_schema WHERE name = 'u'", rewrite('t', 'CREATE TABLE t(a INT)')],
    statements: [...checks, 'PRAGMA integrity_check(sqlite_schema)', 'PRAGMA integrity_check(1)', 'PRAGMA quick_check(1)'],
  },
  {
    name: 'more messages than there can be',
    setup: [
      'CREATE TABLE t(a, b)',
      'CREATE INDEX i ON t(a) WHERE a < 0',
      `${buildNumbers(130)} INSERT INTO t SELECT NULL, i FROM n`,
    ],
    damage: [rewrite('t', 'CREATE TABLE t(a NOT NULL, b)'), rewrite('i', 'CREATE INDEX i ON t(a)')],
    statements: [...checks, 'PRAGMA integrity_check(1000)', 'PRAGMA quick_check(130)', 'PRAGMA quick_check(129)'],
  },
  {
    name: 'a table of a module that is gone',
    setup: ['CREATE TABLE u(a)', "INSERT INTO u VALUES ('5')", 'CREATE VIRTUAL TABLE t USING fts5(a)'],
    damage: [rewrite('t', 'CREATE VIRTUAL TABLE t USING gone(a)'), rewrite('u', 'CREATE TABLE u(a INT)')],
  },
];

const foreignKeyChecks = ['PRAGMA foreign_key_check', 'PRAGMA foreign_key_check(c)', 'PRAGMA main.foreign_key_check(d)'];

const foreignKeyTopics = [
  {
    name: 'keys of every kind',
    setup: [
      'CREATE TABLE p(a INTEGER PRIMARY KEY, b UNIQUE, c TEXT, d INT, UNIQUE (c, d))',
      "INSERT INTO p VALUES (1, 2, 'x', 3), (2, 'y', '4', 5), (3, NULL, NULL, 1)",
      'CREATE TABLE c(a REFERENCES p, b REFERENCES p(b), c, d, e REFERENCES gone, FOREIGN KEY (d, c) REFERENCES p(d, c))',
      "INSERT INTO c VALUES (1, 2, 'x', 3, NULL), (2.0, 'Y', 4, '5', 1), ('3', NULL, NULL, 7, 2), ('z', 'y', 'x', 4, NULL)",
      'CREATE TABLE d(a PRIMARY KEY REFERENCES p, b INTEGER REFERENCES D) WITHOUT ROWID',
      "INSERT INTO d VALUES (1, 1), (5, 5), (6, 7), ('x', NULL)",
      'CREATE VIEW v AS SELECT 1',
    ],
    statements: [
      ...foreignKeyChecks,
      ...['v', 'p', 'nothing', 'sqlite_schema'].map((name) => `PRAGMA foreign_key_check(${name})`),
      'PRAGMA temp.foreign_key_check',
      'PRAGMA temp.foreign_key_check(c)',
    ],
  },
  {
    name: 'collations and generated columns',
    setup: [
      'CREATE TABLE p(a COLLATE NOCASE, b AS (a || 1) STORED, PRIMARY KEY (a), UNIQUE (b)) WITHOUT ROWID',
      "INSERT INTO p(a) VALUES ('one'), ('Two')",
      'CREATE TABLE c(a REFERENCES p, b AS (a || 1), c INTEGER PRIMARY KEY REFERENCES p, FOREIGN KEY (b) REFERENCES p(b))',
      "INSERT INTO c(a) VALUES ('ONE'), ('Two'), ('three'), (NULL)",
      'CREATE TABLE d(a)',
    ],
    statements: foreignKeyChecks,
  },
  {
    name: 'a parent that does not fit',
    setup: [
      'CREATE TABLE p(a, b)',
      'CREATE TABLE c(a REFERENCES p(a))',
      'CREATE TABLE d(a REFERENCES gone)',
      'INSERT INTO d VALUES (1)',
    ],
    statements: foreignKeyChecks,
  },
];

const checkDamagedDatabase = async (bench, topic, { encoding }) =>
{
  const { setup, damage = [], replacements = [], freePageCount, copyNames = [], statements = checks } = topic;
  const session = await openSession(bench, 'planner');
  await startDatabase(session, { encoding: encoding, setup: setup });
  const file = replaceBytes(await loadDamagedFile(session, damage), replacements);

  if (freePageCount !== undefined)
  {
    file.writeUInt32BE(freePageCount, FREE_PAGE_COUNT_OFFSET);
  }

  // Both programs attach these and only read them.
  await Promise.all(copyNames.map((name) => writeFile(toSessionPath(bench, name), file)));
  assert.equal(await openDamagedFile(session, file), 'ok');
  expectNoDifferences(await findDifferences(session, withoutPlans(statements)));
};

export const plannerCheckCases = [
  ...createTopicCases({
    subject: 'planner: checks',
    firstSeed: 86000,
    topics: [...topics, ...foreignKeyTopics],
    check: checkDamagedDatabase,
  }),
  ...randomCheckCases,
];
