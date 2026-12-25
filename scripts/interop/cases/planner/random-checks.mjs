import assert from 'node:assert/strict';

import { damageDatabase, isDifferenceStated } from '../../damage.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { encodings } from '../../layouts.mjs';
import { loadDamagedFile, openDamagedFile, READ_SCHEMA_AGAIN, rewrite } from '../../planner/damaged-files.mjs';
import { compareStatement, openPlannerSession, startDatabase } from '../../planner/sessions.mjs';
import { isPicked, maybe } from '../../random.mjs';
import { createSeedCases } from '../../topics.mjs';
import { wordToText } from '../../values.mjs';

// The checks of the rows over random databases, whose schema random texts replace once the rows stand in them. Each is
// checked as it is, and then with a damage of its pages, such as an end that is cut off.

const DATABASE_COUNT = 200;
const DAMAGE_COUNT = 3;
const PAGE_SIZE = 512;

const values = [
  'NULL', '0', '1', '2', '3', '-1', '1.5', '3.0', '1e15', '0.1', '9223372036854775807', "'1'", "'2.0'", "'x'", "'X'",
  "'x '", "''", "'2x'", "x'31'", "x''",
];
const longValues = ["printf('%.200c', 'x')", "printf('%.1500c', 'y')", 'zeroblob(700)'];
const types = ['', '', 'INT', 'TEXT', 'REAL', 'NUMERIC', 'BLOB'];
const strictTypes = ['INT', 'INTEGER', 'TEXT', 'REAL', 'BLOB', 'ANY'];
const collations = ['', '', '', ' COLLATE NOCASE', ' COLLATE RTRIM'];
const conditions = ['a > 1', 'b IS NOT NULL', "c < 'x'", 'a + b > 2', "typeof(c) = 'text'", 'abs(b) < 3'];
const expressions = ['a + b', 'b * 0.1', 'lower(c)', 'a || c', 'abs(a)'];

// The columns of a table before its text is another one. Its key and whether it has a rowid stay the same.
const looseColumns = {
  'rowid': 'a, b, c, d',
  'integer key': 'a INTEGER PRIMARY KEY, b, c, d',
  'no rowid': 'a, b, c, d, PRIMARY KEY (a, b)',
};

const repeat = (count, build) => Array.from({ length: count }, (_, i) => build(i));

const pickValue = (random) => (isPicked(random, 12) ? random.pickFrom(longValues) : random.pickFrom(values));

const formatCondition = (condition) => (condition === '' ? '' : ` WHERE ${condition}`);

const formatTable = ({ name, form }, columns, isStrict) =>
{
  const options = [form === 'no rowid' ? 'WITHOUT ROWID' : '', isStrict ? 'STRICT' : ''].filter(Boolean);

  return `CREATE TABLE ${name}(${columns}) ${options.join(', ')}`;
};

const buildTable = (random, table) =>
{
  const { form } = table;
  const isStrict = isPicked(random, 4);
  const buildColumn = (name) =>
    [
      `${name} ${random.pickFrom(isStrict ? strictTypes : types)}`,
      maybe(random, 4, () => ' NOT NULL'),
      random.pickFrom(collations),
      maybe(random, 6, () => ` CHECK (${random.pickFrom(conditions)})`),
    ].join('');
  const pickType = () => random.pickFrom(['INT', 'TEXT']);
  const parts = [
    form === 'integer key' ? 'a INTEGER PRIMARY KEY' : buildColumn('a'),
    ...['b', 'c', 'd'].map(buildColumn),
    // The rows that are there have no value for this one.
    maybe(random, 5, () => `e ${pickType()}${random.pickFrom(['', ' NOT NULL', " NOT NULL DEFAULT '7'"])}`),
    maybe(random, 8, () => `f ${pickType()} AS (${random.pickFrom(expressions)})`),
    form === 'no rowid' ? `PRIMARY KEY (a${maybe(random, 4, () => ' DESC')}, b)` : '',
    maybe(random, 6, () => `CHECK (${random.pickFrom(conditions)})`),
  ];

  return formatTable(table, parts.filter(Boolean).join(', '), isStrict);
};

const buildKey = (random, terms) =>
{
  return repeat(1 + random.pickBelow(3), () =>
    `${random.pickFrom(terms)}${random.pickFrom(collations)}${maybe(random, 6, () => ' DESC')}`).join(', ');
};

// Another text of an index is mostly the same but for one thing.
const buildIndex = (random, { name, table, key, condition }) =>
{
  const otherKey = isPicked(random, 4) ? buildKey(random, ['a', 'b', 'c', 'd', ...expressions]) : key;
  const otherCondition = isPicked(random, 3) ? random.pickFrom(['', ...conditions]) : condition;
  const unique = maybe(random, 3, () => 'UNIQUE ');

  return `CREATE ${unique}INDEX ${name} ON ${table}(${otherKey})${formatCondition(otherCondition)}`;
};

const buildRows = (random, { name, form }, count) =>
{
  const pickFirst = () =>
    form === 'integer key' ? random.pickFrom(['NULL', '1', '7', '300', '70000']) : pickValue(random);
  const rows = repeat(count, () => `(${[pickFirst(), ...repeat(3, () => pickValue(random))].join(', ')})`);

  return `INSERT OR IGNORE INTO ${name} VALUES ${rows.join(', ')}`;
};

const changeRows = (random, table) =>
{
  const condition =
    table.form === 'no rowid' ? `c = ${pickValue(random)}` : `rowid % ${2 + random.pickBelow(6)} = 1`;
  const column = random.pickFrom(['b', 'c', 'd']);

  return random.pickFrom([
    `DELETE FROM ${table.name} WHERE ${condition}`,
    `UPDATE OR IGNORE ${table.name} SET ${column} = ${pickValue(random)} WHERE ${condition}`,
    buildRows(random, table, 1 + random.pickBelow(3)),
  ]);
};

// Tables and indexes whose texts are others than their rows were written under. Rows change too while some indexes
// take nothing in, so that these lack entries and have some that belong to no row.
const buildRewrittenDatabase = (random) =>
{
  const tables = ['t', 'u'].slice(0, 1 + random.pickBelow(2)).map((name) => ({
    name: name,
    form: random.pickFrom(['rowid', ...Object.keys(looseColumns)]),
  }));
  const indexes = tables.flatMap((table) =>
    repeat(random.pickBelow(4), (i) => ({
      name: `${table.name}${i}`,
      table: table.name,
      key: buildKey(random, ['a', 'b', 'c', 'd']),
      condition: maybe(random, 4, () => random.pickFrom(conditions)),
    })));
  const asleep = indexes.filter(() => isPicked(random, 3));
  const isRewritten = (index) => asleep.includes(index) || isPicked(random, 2);

  return {
    setup: [
      ...tables.map((table) => formatTable(table, looseColumns[table.form], false)),
      ...indexes.map(({ name, table, key, condition }) =>
        `CREATE INDEX ${name} ON ${table}(${key})${formatCondition(condition)}`),
      ...tables.map((table) => buildRows(random, table, random.pickFrom([1, 3, 8, 30]))),
    ],
    damage: [
      ...asleep.map(({ name, table, key }) => rewrite(name, `CREATE INDEX ${name} ON ${table}(${key}) WHERE 0`)),
      READ_SCHEMA_AGAIN,
      ...(asleep.length === 0 ? [] : tables.map((table) => changeRows(random, table))),
      ...tables.filter(() => !isPicked(random, 3)).map((table) => rewrite(table.name, buildTable(random, table))),
      ...indexes.filter(isRewritten).map((index) => rewrite(index.name, buildIndex(random, index))),
    ],
  };
};

const buildRowChecks = (random) =>
{
  const most = random.pickFrom(['', '', '(1)', '(5)', '(200)']);
  const pragma = random.pickFrom(['integrity_check', 'quick_check']);

  return [
    `PRAGMA integrity_check${most}`,
    `PRAGMA quick_check${most}`,
    `PRAGMA ${pragma}(${random.pickFrom(['t', 'u'])})`,
  ];
};

const keyValues =['NULL', '0', '1', '2', '3', '1.0', "'1'", "'x'", "'X'", "'x '", "'2'", "x'31'"];

const buildParent = (random, name) =>
{
  const form = random.pickFrom(['rowid', 'integer key', 'no rowid']);
  const type = () => `${random.pickFrom(types)}${random.pickFrom(collations)}`;
  const [first, key] = {
    'rowid': [`a ${type()}`, maybe(random, 2, () => ', PRIMARY KEY (a)')],
    'integer key': ['a INTEGER PRIMARY KEY', ''],
    'no rowid': [`a ${type()}`, `, PRIMARY KEY (${random.pickFrom(['a', 'a, b', 'b DESC, a'])})`],
  }[form];
  const unique = maybe(random, 2, () => `, UNIQUE (${random.pickFrom(['b', 'c', 'b, c', 'c, b'])})`);

  return {
    name: name,
    form: form,
    text: formatTable({ name: name, form: form }, `${first}, b ${type()}, c ${type()}${key}${unique}`, false),
    index: `CREATE UNIQUE INDEX ${name}i ON ${name}(${random.pickFrom(['a', 'b', 'b', 'c, a', 'b COLLATE NOCASE'])})`,
  };
};

const buildChild = (random, name) =>
{
  const pickParent = () => random.pickFrom(['p', 'q', 'p', 'q', 'gone', name]);
  const references = () => `REFERENCES ${pickParent()}${random.pickFrom(['', '', '(a)', '(b)', '(b)', '(c)'])}`;
  const columns = ['a', 'b', 'c'].map((column) =>
    `${column} ${random.pickFrom(types)} ${maybe(random, 3, references)}`);
  const pair = maybe(random, 4, () =>
  {
    const key = random.pickFrom(['a, b', 'c, a']);

    return `, FOREIGN KEY (${key}) REFERENCES ${pickParent()}${random.pickFrom(['', '(b, c)', '(c, b)', '(a, c)'])}`;
  });

  return {
    name: name,
    form: 'rowid',
    text: formatTable({ name: name, form: 'rowid' }, `${columns.join(', ')}${pair}`, false),
  };
};

// Parents and children that nothing held to their foreign keys, of which some do not fit.
const buildKeyDatabase = (random) =>
{
  const parents = ['p', 'q'].map((name) => buildParent(random, name));
  const children = ['c', 'd'].map((name) => buildChild(random, name));
  const buildFamilyRows = ({ name, form }) =>
  {
    const pickFirst = () => random.pickFrom(form === 'integer key' ? ['NULL', '1', '2', '3'] : keyValues);
    const rows = repeat(1 + random.pickBelow(12), () =>
      `(${[pickFirst(), ...repeat(2, () => random.pickFrom(keyValues))].join(', ')})`);

    return `INSERT OR IGNORE INTO ${name} VALUES ${rows.join(', ')}`;
  };

  return {
    setup: [
      ...parents.flatMap(({ text, index }) => [text, index]),
      ...children.map(({ text }) => text),
      ...[...parents, ...children].map(buildFamilyRows),
    ],
    damage: [],
  };
};

const buildKeyChecks = () => ['', '(c)', '(d)'].map((table) => `PRAGMA foreign_key_check${table}`);

const MALFORMED = 'database disk image is malformed';

const malformedRow = `t:${Buffer.from(MALFORMED).toString('hex')}`;

const isStartOf = (rows, longer) => rows.length <= longer.length && rows.every((row, i) => row === longer[i]);

const toLines = (rows) => (rows.length === 0 ? [] : wordToText(rows[0]).split('\n').slice(1));

// Whether an answer differs in a way that "What differs from SQLite" of the README of the package states. Either one
// side ends the check at the damage of a page that the other one still reads, the package with an error or with its
// last row, and sqlite3 with an error where the file ends within a page: until then both have given the same rows. Or
// the page is one of those that sqlite_btree says to read in another way.
const isStated = (file, { rows, isTaken, packageAnswer }) =>
{
  const { rows: packageRows, failure } = packageAnswer;
  const isLastRow = packageRows.at(-1) === malformedRow;
  const soundRows = isLastRow ? packageRows.slice(0, -1) : packageRows;
  const isEndOfPackage = (isLastRow || failure?.message === MALFORMED) && isStartOf(soundRows, rows);
  const isEndOfSqlite = !isTaken && isStartOf(rows, soundRows);

  return isEndOfPackage || isEndOfSqlite || isDifferenceStated(file, toLines(rows), toLines(packageRows));
};

// Whether sqlite3 reads the schema of a file that the package does not open.
const isSchemaRead = async ({ sqlite }) =>
{
  return !/^Parse error/u.test(await sqlite.ask('SELECT count(*) FROM sqlite_schema;'));
};

const compareChecks = async (session, checks) =>
{
  const compared = [];

  for (const check of checks)
  {
    compared.push(await compareStatement(session, check, { isPlanLeftOut: true }));
  }

  return compared;
};

const isDifferent = ({ differences }) => differences.length > 0;

const isFault = ({ rows }) => rows.some((row) => row !== `t:${Buffer.from('ok').toString('hex')}`);

const checkDatabase = async (session, kind, { random, encoding }) =>
{
  const { setup, damage } = kind.buildDatabase(random);
  await startDatabase(session, { encoding: encoding, pageSize: PAGE_SIZE, setup: setup });
  const file = await loadDamagedFile(session, damage);
  assert.equal(await openDamagedFile(session, file), 'ok');
  const texts = [...setup, ...damage].join(';\n');
  const compared = await compareChecks(session, kind.buildChecks(random));
  const differences = compared.flatMap((answers) => answers.differences.map((text) => `${texts}\n${text}`));
  const pages = await session.sqlite.ask("SELECT group_concat(pageno) FROM dbstat WHERE name = 'sqlite_schema';");
  const database = { file: file, pageSize: PAGE_SIZE, schemaPages: pages.split(',').map(Number) };
  let leftOutCount = 0;

  for (let i = 0; i < DAMAGE_COUNT; i += 1)
  {
    const { step, file: damaged } = damageDatabase(random, database);
    const opened = await openDamagedFile(session, damaged);

    if (opened !== 'ok')
    {
      if (await isSchemaRead(session))
      {
        assert.equal(opened, `error ${MALFORMED}`);
        leftOutCount += 1;
      }

      continue;
    }

    const different = (await compareChecks(session, kind.buildChecks(random))).filter(isDifferent);
    const others = different.filter((answers) => !isStated(damaged, answers));
    leftOutCount += different.length - others.length;
    differences.push(...others.flatMap((answers) =>
      answers.differences.map((text) => `${texts}\n${step}\n${text}`)));
  }

  return { differences: differences, isFaulty: compared.some(isFault), leftOutCount: leftOutCount };
};

const checkDatabases = async (bench, kind, { seed, random, encoding }) =>
{
  const session = await openPlannerSession(bench);
  const differences = [];
  let faultyCount = 0;
  let leftOutCount = 0;

  for (let i = 0; i < DATABASE_COUNT; i += 1)
  {
    bench.restartSteps(`seed ${seed}`, `database ${i}`);
    const checked = await checkDatabase(session, kind, { random: random, encoding: encoding });
    differences.push(...checked.differences.map((text) => `seed ${seed}, database ${i}: ${text}`));
    faultyCount += checked.isFaulty ? 1 : 0;
    leftOutCount += checked.leftOutCount;
  }

  bench.restartSteps(`seed ${seed}`);
  expectNoDifferences(differences);
  assert.ok(faultyCount >= DATABASE_COUNT / 3, `sqlite3 finds a fault in only ${faultyCount} databases`);
  assert.equal(leftOutCount, kind.leftOutCounts[encoding], 'the number of answers left out');
};

// leftOutCounts is how many answers over the damaged files of an encoding differ in a way that is stated. The seed
// fixes it, so another number is a change of what the checks find.
const kinds = [
  {
    name: 'rows under another schema',
    leftOutCounts: { 'UTF-8': 70, 'UTF-16le': 62, 'UTF-16be': 76 },
    buildDatabase: buildRewrittenDatabase,
    buildChecks: buildRowChecks,
  },
  {
    name: 'foreign keys',
    leftOutCounts: { 'UTF-8': 31, 'UTF-16le': 29, 'UTF-16be': 42 },
    buildDatabase: buildKeyDatabase,
    buildChecks: buildKeyChecks,
  },
];

export const randomCheckCases = kinds.flatMap((kind) => encodings.flatMap((encoding, i) =>
  createSeedCases(`planner: checks of ${kind.name} in ${DATABASE_COUNT} databases, ${encoding}`, [i],
    (bench, { seed, random }) =>
      checkDatabases(bench, kind, { seed: seed, random: random, encoding: encoding }))));
