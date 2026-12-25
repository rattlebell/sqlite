import { buildDamage, buildDamageStatements, expectStatedDifferences, findDamageDifferences } from '../../fts5/damage.mjs';
import { knownDamages } from '../../fts5/known-damages.mjs';
import { createRandom } from '../../random.mjs';

// Both sides get the same damaged database, and each statement has to end in both with the same answer or the same
// error. The README of sqlite_fts5 says where the package is stricter and where SQLite reads on.

const DAMAGE_COUNT = 25;
const TABLE = 't';
const ROWID = 30;

// A fixed seed makes the damages of a table, so the counts are fixed too. What the package is stricter with here is a
// list that goes on over the next term of its leaf or over a row that begins on a later one, and with secure-delete a
// term without a row too. SQLite reads on where the structure names a last leaf that is too low.
const randomTables = [
  { options: '', pageSize: 32, encoding: 'UTF-8', strictCount: 12 },
  { options: ', detail=column', pageSize: 64, encoding: 'UTF-16le', strictCount: 11 },
  { options: ', detail=none', pageSize: 32, encoding: 'UTF-8' },
  { options: ", prefix='1'", pageSize: 200, encoding: 'UTF-16be', strictCount: 4 },
  { options: ", content='', contentless_delete=1", pageSize: 64, encoding: 'UTF-8', strictCount: 6 },
  { options: ', tokendata=1', pageSize: 64, encoding: 'UTF-8', readOnCount: 1 },
  {
    options: '',
    settings: ["INSERT INTO t(t, rank) VALUES('secure-delete', 1)"],
    pageSize: 32,
    encoding: 'UTF-8',
    strictCount: 7,
  },
];

const buildSetup = ({ options, settings = [], pageSize }) => [
  `CREATE VIRTUAL TABLE t USING fts5(a, b${options})`,
  `INSERT INTO t(t, rank) VALUES('pgsz', ${pageSize})`,
  ...settings,
  `WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i + 1 FROM n WHERE i < 60)
   INSERT INTO t(rowid, a, b)
     SELECT i, 'aa ' || CASE i % 5 WHEN 0 THEN 'bb ab' ELSE 'cc aa' END, 'word' || i || ' bb' FROM n`,
];

const describeTable = ({ options, settings = [] }) => `fts5(a, b${options})${settings.length > 0 ? ' with settings' : ''}`;

const randomCases = randomTables.map((table, i) => ({
  name: `fts5: random damages, ${describeTable(table)}`,
  run: async (bench) =>
  {
    const seed = 97000 + i;
    bench.steps.push(`seed ${seed}`);
    const random = createRandom(seed);
    const differences = await findDamageDifferences(bench, {
      encoding: table.encoding,
      setup: buildSetup(table),
      damages: Array.from({ length: DAMAGE_COUNT }, () => buildDamage(random, TABLE)),
      statements: buildDamageStatements({ table: TABLE, first: 'aa', second: 'bb', rowid: ROWID }),
    });
    expectStatedDifferences(differences, table);
  },
}));

const knownCases = knownDamages.map((known) => ({
  name: `fts5: damages of the tests of SQLite, ${known.name}`,
  run: async (bench) =>
  {
    const [first, second] = known.words;
    const statements = buildDamageStatements({ table: TABLE, first: first, second: second, rowid: known.rowid });
    const differences = await findDamageDifferences(bench, {
      encoding: 'UTF-8',
      setup: known.setup,
      damages: known.damages,
      statements: [...statements, ...(known.statements ?? [])],
    });
    expectStatedDifferences(differences, known);
  },
}));

export const fts5DamageCases = [...randomCases, ...knownCases];
