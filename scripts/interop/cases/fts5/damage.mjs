import { createCommandWriter } from '../../fts5/commands.mjs';
import { buildDamage, buildDamageStatements, expectStatedDifferences, findDamageDifferences } from '../../fts5/damage.mjs';
import { knownDamages } from '../../fts5/known-damages.mjs';
import { buildNumbers } from '../../planner/sql-parts.mjs';
import { createSeedCases } from '../../topics.mjs';

// Both sides get the same damaged database, and each statement has to end in both with the same answer or the same
// error. The README of sqlite_fts5 says where the package is stricter and where SQLite reads on.

const DAMAGE_COUNT = 25;
const FIRST_SEED = 97000;

const command = createCommandWriter('t');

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
    settings: [command('secure-delete', 1)],
    pageSize: 32,
    encoding: 'UTF-8',
    strictCount: 7,
  },
];

const buildSetup = ({ options, settings = [], pageSize }) => [
  `CREATE VIRTUAL TABLE t USING fts5(a, b${options})`,
  command('pgsz', pageSize),
  ...settings,
  `${buildNumbers(60)}
   INSERT INTO t(rowid, a, b)
     SELECT i, 'aa ' || CASE i % 5 WHEN 0 THEN 'bb ab' ELSE 'cc aa' END, 'word' || i || ' bb' FROM n`,
];

const describeTable = ({ options, settings = [] }) => `fts5(a, b${options})${settings.length > 0 ? ' with settings' : ''}`;

// Holds the package to sqlite3 over each damage of a table, whose fields known-damages.mjs describes.
const compareDamages = async (bench, damagedTable) =>
{
  const { encoding = 'UTF-8', setup, damages, words, rowid, statements = [], ...counts } = damagedTable;
  const differences = await findDamageDifferences(bench, {
    encoding: encoding,
    setup: setup,
    damages: damages,
    statements: [...buildDamageStatements({ words: words, rowid: rowid }), ...statements],
  });
  expectStatedDifferences(differences, counts);
};

const randomCases = randomTables.flatMap(({ encoding, strictCount, readOnCount, ...table }, i) =>
  createSeedCases(`fts5: random damages, ${describeTable(table)}`, [FIRST_SEED + i], (bench, { random }) =>
    compareDamages(bench, {
      encoding: encoding,
      setup: buildSetup(table),
      damages: Array.from({ length: DAMAGE_COUNT }, () => buildDamage(random)),
      words: ['aa', 'bb'],
      rowid: 30,
      strictCount: strictCount,
      readOnCount: readOnCount,
    })));

const knownCases = knownDamages.map(({ name, ...known }) => ({
  name: `fts5: damages of the tests of SQLite, ${name}`,
  run: (bench) => compareDamages(bench, known),
}));

export const fts5DamageCases = [...randomCases, ...knownCases];
