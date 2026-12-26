import { isPicked, repeatByWeight } from '../random.mjs';
import { createCommandWriter } from './commands.mjs';

// Tables of FTS5 and the statements that change them, made from a seed. Every table is ft(a, b, c).

export const TABLE = 'ft';

const command = createCommandWriter(TABLE);

const words = [
  ...['one', 'two', 'three', 'ab', 'abc', 'abd', 'x', 'häuser', 'Été', 'zeta', 'of', 'the', 'a1', 'running', 'run'],
  ...['x'.repeat(70), String.fromCodePoint(0x1f642)],
];

export const pickWord = (random) => random.pickFrom(words);

export const contentKinds = [
  { name: 'content of its own', options: [] },
  { name: 'no content', options: ["content=''"] },
  { name: 'no content and DELETE', options: ["content=''", 'contentless_delete=1'] },
  { name: 'unindexed content alone', options: ["content=''", 'contentless_unindexed=1'] },
  {
    name: 'unindexed content alone and DELETE',
    options: ["content=''", 'contentless_delete=1', 'contentless_unindexed=1'],
  },
  { name: 'content of another table', options: ['content=src'], source: 'src' },
];

const tokenizers = ['porter', 'ascii', 'trigram', "'unicode61 remove_diacritics 0'", "'trigram case_sensitive 1'"];

const maybeOption = (random, outOf, option) => (isPicked(random, outOf) ? [option] : []);

const writeText = (random) =>
{
  const count = random.pickFrom([1, 2, 3, 5, 9, 40]);

  return `'${Array.from({ length: count }, () => pickWord(random)).join(' ')}'`;
};

const oddValues = ['NULL', 'NULL', '5', '7.5', "x'6f6e65'", "''"];
const localeValues = ["fts5_locale('en', 'one two')", "fts5_locale('', 'ab')", "fts5_locale('de', 'häuser')"];

// A value with a locale goes to a table alone that takes it, but in a new row: SQLite reads the random bytes of its
// mark as text where another table takes a row out by it.
const writeValue = (random, hasLocale) =>
{
  const odd = [...oddValues, ...(hasLocale ? localeValues : [])];

  return isPicked(random, 8) ? random.pickFrom(odd) : writeText(random);
};

// The values of a new row, beside each other.
export const writeValues = (random, table) =>
{
  return ['a', 'b', 'c'].map(() => writeValue(random, table.hasLocale)).join(', ');
};

// A table over the content of kind: { hasLocale, source, deletesWithoutText, setup }, where source is the table of the
// user with its texts, or undefined, and setup the statements that make it.
export const buildTable = (random, kind, detail) =>
{
  const hasLocale = isPicked(random, 5);
  const deletesWithoutText = kind.options.includes('contentless_delete=1');
  const table = { hasLocale: hasLocale, source: kind.source, deletesWithoutText: deletesWithoutText };
  const options = [
    ...['a', isPicked(random, 2) ? 'b UNINDEXED' : 'b', 'c', `detail=${detail}`],
    ...kind.options,
    ...(deletesWithoutText ? [] : maybeOption(random, 4, 'columnsize=0')),
    ...maybeOption(random, 3, `prefix='${random.pickFrom(['1', '1 2', '3'])}'`),
    ...maybeOption(random, 4, `tokenize=${random.pickFrom(tokenizers)}`),
    ...maybeOption(random, 5, 'tokendata=1'),
    ...(hasLocale ? ['locale=1'] : []),
  ];
  const settings = [
    ...maybeOption(random, 2, command('pgsz', random.pickFrom([32, 40, 64, 200]))),
    ...maybeOption(random, 3, command('automerge', random.pickFrom([0, 2, 3]))),
    ...maybeOption(random, 3, command('crisismerge', random.pickFrom([2, 3, 5]))),
    ...(deletesWithoutText ? [] : maybeOption(random, 3, command('secure-delete', 1))),
  ];
  const rows = Array.from({ length: 5 }, (_, i) => `(${i + 1}, ${writeValues(random, table)})`);
  const source = [`CREATE TABLE ${kind.source}(a, b, c)`, `INSERT INTO ${kind.source}(rowid, a, b, c) VALUES ${rows}`];
  const setup = [
    ...(kind.source === undefined ? [] : source),
    `CREATE VIRTUAL TABLE ${TABLE} USING fts5(${options.join(', ')})`,
    ...settings,
  ];

  return { ...table, setup: setup };
};

const conflictClauses = ['', '', '', '', ' OR REPLACE', ' OR REPLACE', ' OR IGNORE', ' OR FAIL', ' OR ABORT', ' OR ROLLBACK'];

const pickRowid = (random) => `${random.pickFrom([1 + random.pickBelow(12), random.pickBelow(400) - 3])}`;

const writeInsert = (random, table) =>
{
  const clause = random.pickFrom(conflictClauses);

  // Rows of VALUES of which one calls fts5_locale are a compound query, which the package does not take.
  const rowCount = random.pickFrom(table.hasLocale ? [1] : [1, 1, 1, 2, 8]);
  const rows = Array.from({ length: rowCount }, () =>
  {
    const rowid = isPicked(random, 12) ? random.pickFrom(["'4'", '6.0', "'x'"]) : pickRowid(random);

    return `(${isPicked(random, 3) ? 'NULL' : rowid}, ${writeValues(random, table)})`;
  });

  return `INSERT${clause} INTO ${TABLE}(rowid, a, b, c) VALUES ${rows.join(', ')}`;
};

const writeUpdate = (random) =>
{
  const names = ['a', 'b', 'c'].filter(() => !isPicked(random, 3));
  const assignments = names.map((name) => `${name} = ${writeValue(random, true)}`);

  if (names.length === 0 || isPicked(random, 4))
  {
    assignments.unshift(`rowid = ${random.pickFrom([pickRowid(random), pickRowid(random), "'x'", 'NULL'])}`);
  }

  const clause = random.pickFrom(conflictClauses);

  return `UPDATE${clause} ${TABLE} SET ${assignments.join(', ')} WHERE rowid = ${pickRowid(random)}`;
};

const writeDelete = (random) =>
{
  const condition = random.pickFrom([
    () => `rowid = ${pickRowid(random)}`,
    () => `rowid > ${random.pickBelow(20)} AND rowid < ${random.pickBelow(30)}`,
    () => `${TABLE} MATCH 'ab*' AND rowid < ${random.pickBelow(12)}`,
  ])();

  return `DELETE FROM ${TABLE} WHERE ${condition}`;
};

const commands = [
  ...['optimize', 'rebuild', 'merge', 'merge', 'merge', 'automerge', 'crisismerge', 'usermerge', 'flush', 'pgsz'],
  ...['integrity-check', 'delete-all', 'Optimize', 'nope', 'hashsize', 'deletemerge', 'insttoken', 'secure-delete'],
];
const commandValues = ['1', '2', '4', '16', '-3', '0', '64', 'NULL', "'x'", '1000'];
const rankValues = ["'bm25(1.0, 2)'", "'bm25'", "'nope('", 'NULL', '5'];

const writeCommand = (random, { isInTransaction }) =>
{
  const [name, value] = isPicked(random, 12)
    ? ['rank', random.pickFrom(rankValues)]
    : [random.pickFrom(commands), random.pickFrom(commandValues)];

  // SQLite ends the terms of a row with a check that stands between its DELETE and its INSERT, as the README of
  // sqlite_fts5 says.
  const isTaken = name !== 'integrity-check' || !isInTransaction;

  return command(isTaken ? name : 'flush', value);
};

const writeDeleteCommand = (random, table) =>
{
  const row = `${pickRowid(random)}, ${writeValues(random, table)}`;

  return `INSERT INTO ${TABLE}(${TABLE}, rowid, a, b, c) VALUES('delete', ${row})`;
};

const writeSourceChange = (random, table) =>
{
  return table.source === undefined
    ? writeInsert(random, table)
    : `INSERT OR REPLACE INTO ${table.source}(rowid, a, b, c) VALUES(${pickRowid(random)}, ${writeValues(random, table)})`;
};

const writeSavepoint = (random) =>
{
  const name = `s${random.pickBelow(2)}`;

  return `${random.pickFrom(['SAVEPOINT', 'SAVEPOINT', 'RELEASE', 'ROLLBACK TO'])} ${name}`;
};

const changeKinds = repeatByWeight([
  [9, writeInsert],
  [4, writeUpdate],
  [4, writeDelete],
  [4, writeCommand],
  [1, writeDeleteCommand],
  [1, writeSourceChange],
]);

// Changes of a table, of which a part stands in transactions. A script ends outside of one, unless a statement of it
// ended its transaction, whose COMMIT then fails.
export const buildChanges = (random, table, count) =>
{
  const statements = [];
  let isInTransaction = false;

  for (let i = 0; i < count; i += 1)
  {
    const isBoundary = isPicked(random, isInTransaction ? 8 : 6);

    if (isBoundary)
    {
      statements.push(isInTransaction ? random.pickFrom(['COMMIT', 'COMMIT', 'ROLLBACK']) : 'BEGIN');
      isInTransaction = !isInTransaction;
    }

    const writeStatement = isInTransaction && isPicked(random, 5) ? writeSavepoint : random.pickFrom(changeKinds);
    statements.push(writeStatement(random, { ...table, isInTransaction: isInTransaction }));
  }

  return isInTransaction ? [...statements, 'COMMIT'] : statements;
};
