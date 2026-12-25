import { expectNoDifferences } from '../../differences.mjs';
import { writeValues } from '../../fts5/changes.mjs';
import { buildSelect } from '../../fts5/queries.mjs';
import { findSearchDifferences, openSearchSession } from '../../fts5/sessions.mjs';
import { createTopicCases } from '../../topics.mjs';

// Queries from a seed over tables of each kind, half of whose rows sqlite3 wrote, and half each side itself. Of what a
// fault says, every byte has to be the same.

const ROW_COUNT = 60;
const QUERY_COUNT = 50;

const topics = [
  { name: 'plain', options: '' },
  { name: 'columns alone', options: ', detail=column' },
  { name: 'rows alone', options: ', detail=none' },
  { name: 'prefix indexes', options: ", prefix='1 2 3'" },
  { name: 'no sizes', options: ', columnsize=0' },
  { name: 'no content', options: ", content=''" },
  { name: 'content of another table', options: ', content=src', source: 'src' },
  { name: 'stemmed words', options: ", tokenize='porter unicode61 remove_diacritics 2'" },
  { name: 'trigrams', options: ', tokenize=trigram' },
  { name: 'tokens with data', options: ', tokendata=1, detail=column' },
  { name: 'a column that is not indexed', options: '', columns: 'a, b UNINDEXED, c' },
].map((topic) => ({ columns: 'a, b, c', ...topic }));

export const fts5QueryCases = createTopicCases({
  subject: 'fts5: random queries',
  firstSeed: 92000,
  topics: topics,
  check: async (bench, { options, source, columns }, { encoding, random }) =>
  {
    const rows = Array.from({ length: ROW_COUNT }, (_, i) => `(${i + 1}, ${writeValues(random, { hasLocale: false })})`);
    const buildInsert = (table, inserted) => `INSERT INTO ${table}(rowid, a, b, c) VALUES ${inserted.join(', ')}`;
    const half = ROW_COUNT / 2;
    const setup = [
      ...(source === undefined ? [] : [`CREATE TABLE ${source}(a, b, c)`, buildInsert(source, rows)]),
      `CREATE VIRTUAL TABLE ft USING fts5(${columns}${options})`,
      buildInsert('ft', rows.slice(0, half)),
    ];
    const session = await openSearchSession(bench, { encoding: encoding, setup: setup });
    const selects = Array.from({ length: QUERY_COUNT }, () => buildSelect(random));

    expectNoDifferences(await findSearchDifferences(session, [buildInsert('ft', rows.slice(half)), ...selects]));
  },
});
