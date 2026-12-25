import { expectNoDifferences } from '../../differences.mjs';
import {
  exchangeFiles, findSearchDifferences, findShadowDifferences, openSearchSession,
} from '../../fts5/sessions.mjs';
import { findDamage } from '../../planner/sessions.mjs';
import { createTopicCases } from '../../topics.mjs';

// Tables with so many rows that their segments have several levels, their terms lists over many leaves, and these an
// index of their own. Each side goes on in the file of the other one while a merge is under way. The planner does not
// search the key of a table WITHOUT ROWID yet, so each look for a term passes over all of ft_idx, and more rows take
// far longer.

const ROW_COUNT = 800;

// Every row has the word common, one of 7 the word seventh, and each a word of its own.
const buildSource = [
  'CREATE TABLE src(id INTEGER PRIMARY KEY, a, b)',
  `WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < ${ROW_COUNT})
   INSERT INTO src SELECT i, 'common ' || CASE i % 7 WHEN 0 THEN 'seventh common' ELSE 'other' END || ' word' || i,
     printf('%.*c', i % 40, 'y') || ' häuser number' || (i % 90) FROM n`,
];

const buildInsert = (first, last) =>
{
  return `INSERT INTO ft(rowid, a, b) SELECT id, a, b FROM src WHERE id BETWEEN ${first} AND ${last}`;
};

const command = (name, value = 'NULL') => `INSERT INTO ft(ft, rank) VALUES('${name}', ${value})`;

const reads = [
  "SELECT rowid FROM ft WHERE ft MATCH 'common' AND rowid > 590 AND rowid < 604",
  "SELECT rowid FROM ft WHERE ft MATCH 'common' AND rowid < 210 ORDER BY rowid DESC",
  "SELECT rowid FROM ft WHERE ft MATCH 'seventh AND number3*'",
  "SELECT rowid, bm25(ft) FROM ft WHERE ft MATCH 'word11* OR seventh' ORDER BY rank",
];

const parts = [
  [
    ...[1, 101, 201, 301, 401, 501].map((first) => buildInsert(first, first + 99)),
    command('merge', '6'),
    command('merge', '6'),
  ],
  [
    command('merge', '-40'),
    buildInsert(601, 700),
    command('merge', '10'),
    ...['rowid = 150', 'rowid > 250 AND rowid < 300', 'rowid > 690'].map((where) => `DELETE FROM ft WHERE ${where}`),
  ],
  [
    ...['BEGIN', 'DELETE FROM ft WHERE rowid = 7', 'SAVEPOINT s', buildInsert(701, 750), 'ROLLBACK TO s'],
    ...[buildInsert(751, ROW_COUNT), 'COMMIT', command('merge', '20')],
  ],
  [command('optimize'), "DELETE FROM ft WHERE ft MATCH 'seventh' AND rowid < 150", command('integrity-check')],
];

const topics = [
  { name: 'small pages', options: '', settings: [command('pgsz', '64'), command('automerge', '0')] },
  {
    name: 'pages of 200 bytes with merges on their own',
    options: ", detail=column, prefix='2'",
    settings: [command('pgsz', '200'), command('automerge', '2'), command('usermerge', '2')],
  },
  {
    name: 'merges that wait until they have to',
    options: ', detail=none, columnsize=0',
    settings: [command('pgsz', '100'), command('automerge', '0'), command('crisismerge', '3')],
  },
  {
    name: 'secure deletes',
    options: ", prefix='1'",
    settings: [command('pgsz', '80'), command('usermerge', '3'), command('secure-delete', '1')],
  },
  {
    name: 'secure deletes without positions',
    options: ', detail=none',
    settings: [command('pgsz', '80'), command('secure-delete', '1')],
  },
  {
    name: 'tombstones',
    options: ", content='', contentless_delete=1",
    settings: [command('pgsz', '64'), command('automerge', '0'), command('deletemerge', '5')],
    // The README of sqlite_fts5 says why last_insert_rowid() differs behind a DELETE without the text.
    toComparedCounters: ([changes]) => [changes],
  },
];

export const fts5MergeCases = createTopicCases({
  subject: 'fts5: merges',
  firstSeed: 91000,
  topics: topics,
  check: async (bench, { options, settings, ...comparison }, { encoding }) =>
  {
    const setup = [...buildSource, `CREATE VIRTUAL TABLE ft USING fts5(a, b${options})`, ...settings];
    const session = await openSearchSession(bench, { encoding: encoding, setup: setup });
    const differences = [];

    for (const [i, statements] of parts.entries())
    {
      differences.push(
        ...(await findSearchDifferences(session, [...statements, ...reads], comparison)),
        ...(await findShadowDifferences(session, 'ft', comparison)),
      );
      await exchangeFiles(session, i % 2 === 1);
    }

    expectNoDifferences([...differences, ...(await findDamage(session))]);
  },
});
