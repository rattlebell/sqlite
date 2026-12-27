import { readFile } from 'node:fs/promises';

import { expectAnswer } from '../../bench.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { withAutoVacuumModes } from '../../layouts.mjs';
import {
  compareStatement, findDamage, findDifferences, openSession, PACKAGE_DATABASE, SQLITE_DATABASE, startDatabase,
  toSessionPath,
} from '../../planner/sessions.mjs';
import { buildLongText, MANY_ROWS } from '../../planner/sql-parts.mjs';
import { createTopicCases } from '../../topics.mjs';
import { describeTreePage, HEADER_LENGTH, readPageSize } from '../../tree-pages.mjs';

// VACUUM INTO and then VACUUM on both sides over two copies of one file. The new files have to be the same, page by
// page.

const SQLITE_COPY = 'copy.db';
const PACKAGE_COPY = 'package-copy.db';

const SHOWN_LENGTH = 600;

const oldFormatTopic = (name, setup) => ({ name: `the old format, ${name}`, isOldFormat: true, setup: setup });

const topics = [
  { name: 'an empty database', setup: [] },
  {
    name: 'rowids',
    setup: [
      'CREATE TABLE t(a, b)',
      'INSERT INTO t(rowid, a) VALUES (5, 1), (9, 2), (-3, 4)',
      'CREATE TABLE keyed(a INTEGER PRIMARY KEY, b)',
      'INSERT INTO keyed VALUES (7, 1), (70, 2)',
    ],
    statements: ['SELECT rowid, * FROM t', 'SELECT rowid, * FROM keyed'],
  },
  {
    name: 'tables of every kind',
    setup: [
      'CREATE TABLE plain(a, b REAL, c TEXT DEFAULT 5)',
      "INSERT INTO plain VALUES (1, 2, 3), (NULL, 2.5, 'x'), (x'00ff', -1, '')",
      'CREATE TABLE keyed(a TEXT PRIMARY KEY, b, c UNIQUE)',
      "INSERT INTO keyed VALUES ('x', 1, 2), ('a', 2, 1)",
      'CREATE TABLE rowless(a, b, c REAL, PRIMARY KEY (c, a), UNIQUE (b)) WITHOUT ROWID',
      'INSERT INTO rowless VALUES (1, 2, 3), (2, 1, 2), (0, 5, 3)',
      'CREATE TABLE computed(a, b AS (a + 1), c AS (a * 2) STORED, d)',
      'INSERT INTO computed VALUES (1, 2), (3, 4)',
      'CREATE INDEX computed_b ON computed(b, c)',
      'CREATE TABLE rowless_computed(a, b AS (a + 1), c AS (a * 2) STORED, d, PRIMARY KEY (d, a)) WITHOUT ROWID',
      'INSERT INTO rowless_computed VALUES (1, 2), (3, 1)',
      'CREATE TABLE strict(a INT PRIMARY KEY, b ANY, c TEXT) STRICT',
      "INSERT INTO strict VALUES (1, '5', 'x'), (2, 5, 'y')",
      'CREATE TABLE empty(a UNIQUE)',
    ],
    statements: ['SELECT * FROM computed', 'SELECT * FROM rowless', 'SELECT rowid, * FROM strict'],
  },
  {
    name: 'AUTOINCREMENT',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY AUTOINCREMENT, b UNIQUE)',
      'INSERT INTO t VALUES (1, 1), (50, 2)',
      'DELETE FROM t WHERE a = 50',
      'CREATE TABLE u(a INTEGER PRIMARY KEY AUTOINCREMENT)',
      'CREATE TABLE v(a)',
    ],
    statements: ['SELECT rowid, * FROM sqlite_sequence', 'INSERT INTO t(b) VALUES (3)', 'SELECT * FROM t'],
  },
  {
    name: 'statistics',
    setup: [
      'CREATE TABLE t(a UNIQUE, b)',
      'CREATE INDEX i ON t(b)',
      'INSERT INTO t VALUES (1, 2), (2, 2)',
      'ANALYZE',
      'CREATE TABLE u(a)',
    ],
    statements: ['SELECT * FROM sqlite_stat1'],
  },
  {
    name: 'indexes',
    setup: [
      'CREATE TABLE t(a, b TEXT, c)',
      "INSERT INTO t VALUES (3, 'x', 1), (1, 'Y', 2), (2, 'y', NULL), (NULL, 'z', 5)",
      'CREATE INDEX i ON t(b COLLATE NOCASE DESC, a)',
      'CREATE UNIQUE INDEX j ON t(a)',
      'CREATE INDEX k ON t(a) WHERE c IS NOT NULL',
      'CREATE INDEX l ON t(length(b), c + 1) WHERE a > 1',
    ],
    statements: ['REINDEX', 'SELECT * FROM t'],
  },
  {
    name: 'objects without a tree',
    setup: [
      'CREATE TABLE t(a, b)',
      'CREATE VIEW v AS SELECT a FROM t',
      'CREATE TRIGGER r AFTER INSERT ON t BEGIN DELETE FROM t WHERE a = new.b; END',
      'CREATE INDEX i ON t(b)',
      'CREATE VIEW w(x) AS SELECT 1',
      'CREATE TABLE u(a)',
      'INSERT INTO t VALUES (1, 2), (2, 1)',
    ],
    statements: ['SELECT rowid, * FROM sqlite_schema', 'INSERT INTO t VALUES (5, 2)', 'SELECT * FROM t'],
  },
  { name: 'a view alone', setup: ['CREATE VIEW v AS SELECT 1'] },
  {
    // The rows of the schema table stand in another order than that of the roots.
    name: 'pages that were free',
    setup: [
      'CREATE TABLE gone(a, b)',
      `${MANY_ROWS} INSERT INTO gone SELECT i, 'text ' || i FROM n`,
      'CREATE TABLE t(a UNIQUE, b)',
      `INSERT INTO t VALUES (1, ${buildLongText(20_000)}), (2, 'x')`,
      'DROP TABLE gone',
      'CREATE TABLE u(a, b)',
      'INSERT INTO u VALUES (1, 2)',
      'CREATE INDEX i ON t(b)',
      'DELETE FROM t WHERE a = 1',
    ],
    statements: ['SELECT * FROM t'],
  },
  {
    name: 'trees of many pages',
    setup: [
      'CREATE TABLE t(a INTEGER PRIMARY KEY, b UNIQUE, c)',
      `${MANY_ROWS} INSERT INTO t SELECT i * 3, i * 7919 % 3001, 'text ' || (i % 100) FROM n`,
      'CREATE INDEX i ON t(c DESC, b) WHERE b > 1000',
      'CREATE TABLE keyed(a PRIMARY KEY, b, c) WITHOUT ROWID',
      `${MANY_ROWS} INSERT INTO keyed SELECT 'key ' || (i * 7919 % 3001), i, NULL FROM n`,
      'CREATE INDEX j ON keyed(b)',
      'DELETE FROM t WHERE b % 3 = 0',
    ],
  },
  {
    name: 'numbers of the header',
    setup: [
      'PRAGMA user_version = 77',
      'PRAGMA application_id = -5',
      'PRAGMA default_cache_size = 123',
      'CREATE TABLE t(a)',
      'INSERT INTO t VALUES (1)',
    ],
  },
  {
    name: 'small pages with reserved bytes',
    pageSize: 512,
    reserved: 16,
    setup: [
      'CREATE TABLE t(a, b UNIQUE)',
      `${MANY_ROWS} INSERT INTO t SELECT i, 'text ' || (i * 7919 % 3001) FROM n`,
      `INSERT INTO t VALUES (1, ${buildLongText(9000)})`,
      'DELETE FROM t WHERE a % 5 = 1',
    ],
  },
  {
    name: 'a file that a query names',
    setup: [
      'CREATE TABLE names(name)',
      "INSERT INTO names VALUES ('copy'), ('Another')",
      'CREATE VIEW ends(ending) AS SELECT max(name) FROM names',
    ],
    writeFile: (file) =>
    {
      const [name, ending] = file.split('copy');

      return `(WITH w AS (SELECT * FROM ends) SELECT '${name}' || ending || '${ending}' FROM w WHERE ending IN names)`;
    },
    statements: [
      'VACUUM INTO (SELECT 1, 2)',
      'VACUUM INTO (SELECT nothing FROM names)',
      'VACUUM INTO (SELECT name FROM names WHERE 0)',
    ],
  },
  oldFormatTopic('an index that ascends', [
    'CREATE TABLE t(a UNIQUE, b)',
    'INSERT INTO t(rowid, a, b) VALUES (5, 1, 2), (9, 2, 1)',
    'CREATE INDEX i ON t(b)',
  ]),
  oldFormatTopic('an index that descends', [
    'CREATE TABLE t(a, b)',
    'INSERT INTO t(rowid, a, b) VALUES (5, 1, 2), (9, 2, 1), (12, 3, 5)',
    'CREATE INDEX i ON t(b DESC, a)',
  ]),
  oldFormatTopic('a UNIQUE beside an index that descends', [
    'CREATE TABLE t(a UNIQUE, b, c)',
    'INSERT INTO t(rowid, a, b, c) VALUES (5, 9, 2, 1), (9, 2, 1, 1), (12, 3, 5, 1)',
    'CREATE INDEX i ON t(b DESC)',
    'CREATE UNIQUE INDEX j ON t(a DESC, b)',
    'CREATE TABLE keyed(a INTEGER PRIMARY KEY, b)',
    'INSERT INTO keyed VALUES (7, 1), (70, 2)',
    'CREATE INDEX k ON keyed(b DESC)',
  ]),
  oldFormatTopic('a table WITHOUT ROWID', [
    'CREATE TABLE t(a, b, c, PRIMARY KEY (b DESC, a)) WITHOUT ROWID',
    'INSERT INTO t VALUES (1, 2, 3), (2, 1, 4), (5, 2, 0)',
    'CREATE INDEX i ON t(c DESC)',
  ]),
];

// The use of each page of a file, such as "leaf of t", as sqlite3 has it. A page of the pointer map has none.
const loadPageUses = async ({ inspector }, name) =>
{
  const rows = await inspector.ask([
    `.open ${name}`,
    "SELECT pageno || ' ' || pagetype || ' of ' || name || path FROM dbstat ORDER BY pageno;",
  ].join('\n'));

  return new Map(rows.split('\n').map((row) => [Number.parseInt(row, 10), row.slice(row.indexOf(' ') + 1)]));
};

// What each page says, as texts. Where the cells of a page of a tree stand is left out: the two balance the pages of a
// tree to the same cells, but each moves them within the page in its own way.
const describePages = async (session, name) =>
{
  const file = await readFile(toSessionPath(session.bench, name));
  const uses = await loadPageUses(session, name);
  const pageSize = readPageSize(file);

  const pages = Array.from({ length: file.length / pageSize }, (_, i) =>
  {
    const use = uses.get(i + 1);
    const isTreePage = use !== undefined && !use.startsWith('overflow ');

    return isTreePage
      ? [use, ...describeTreePage(file, i + 1)]
      : [use ?? 'no page of a tree', file.subarray(i * pageSize, (i + 1) * pageSize).toString('hex')];
  });

  return [['the header', file.subarray(0, HEADER_LENGTH).toString('hex')], ...pages];
};

const findFileDifferences = async (session, sqliteFile, packageFile) =>
{
  const sqlitePages = await describePages(session, sqliteFile);
  const packagePages = await describePages(session, packageFile);

  if (sqlitePages.length !== packagePages.length)
  {
    return [`${sqliteFile} has ${sqlitePages.length - 1} pages, ${packageFile} has ${packagePages.length - 1}`];
  }

  return sqlitePages.flatMap((page, i) =>
  {
    const place = page.findIndex((text, j) => text !== packagePages[i][j]);

    return place === -1 && page.length === packagePages[i].length
      ? []
      : [`page ${i} of ${packageFile}, ${page[0]}:\n${page[place]}\n${packagePages[i][place]}`];
  });
};

const writeText = (text) => `'${text}'`;

// writeFile gives the expression behind VACUUM INTO for the name of the new file.
const compareCopies = async (bench, { statements = [], writeFile = writeText, ...database }, options) =>
{
  const session = await openSession(bench, 'planner');
  await startDatabase(session, { ...options, ...database });
  // Without it sqlite3 leaves what a page held before between its cells, where the package writes zeros.
  await expectAnswer(session.sqlite, 'PRAGMA secure_delete = ON;', '1');
  const intoStatement = { packageStatement: `VACUUM INTO ${writeFile(PACKAGE_COPY)}` };
  const into = await compareStatement(session, `VACUUM INTO ${writeFile(SQLITE_COPY)}`, intoStatement);
  const copyDifferences = await findFileDifferences(session, SQLITE_COPY, PACKAGE_COPY);
  const vacuumed = await compareStatement(session, 'VACUUM');
  const differences = [
    ...into.differences,
    ...vacuumed.differences,
    ...copyDifferences,
    ...(await findFileDifferences(session, SQLITE_DATABASE, PACKAGE_DATABASE)),
    ...(await findDifferences(session, statements)),
    ...(await findDamage(session)),
  ];
  expectNoDifferences(differences.map((text) => text.slice(0, SHOWN_LENGTH)));
};

export const plannerVacuumCases = createTopicCases({
  subject: 'planner: VACUUM',
  firstSeed: 84000,
  topics: withAutoVacuumModes(topics),
  check: (bench, { name, ...topic }, { encoding }) => compareCopies(bench, topic, { encoding: encoding }),
});
