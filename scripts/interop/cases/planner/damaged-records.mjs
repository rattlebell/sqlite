import assert from 'node:assert/strict';

import { expectNoDifferences } from '../../differences.mjs';
import { loadDamagedFile, openDamagedFile } from '../../planner/damaged-files.mjs';
import { askSqlite, findDifferences, openSession, startDatabase } from '../../planner/sessions.mjs';
import { createTopicCases } from '../../topics.mjs';
import { LEAF_TABLE, readTreePage } from '../../tree-pages.mjs';

// A SELECT of each column of records whose bytes are no sound ones, each by itself, since the first fault ends a
// statement. A row of values shows the type of each.

const PAGE_SIZE = 512;

// Where the cell of a planted record begins in its page. A record that states many bytes has room behind that for all
// that stand beside the entry.
const CELL_START = 16;

// A page that no file here has.
const MISSING_PAGE = 9999;

// The records in hex, each behind the length that its cell states where that is not its own.
const damagedRecords = [
  { fault: 'none', record: '0401010f050761' },
  { fault: 'none, with a real that is no number', record: '0307097ff8000000000000' },
  { fault: 'a byte behind the last column', record: '0401010f05076162' },
  { fault: 'a byte behind the only column', record: '02010506' },
  { fault: 'the reserved type 10 in front of a column', record: '04090a09' },
  { fault: 'the reserved type 11 in front of a column', record: '04090b09' },
  { fault: 'the reserved type 10 at the end', record: '0401010a0507' },
  { fault: 'the reserved type 11 at the end', record: '0401010b0507' },
  { fault: 'a reserved type with a byte behind it', record: '03010a0506' },
  { fault: 'a header of 0', record: '00' },
  { fault: 'a header of 0 in front of bytes', record: '000101010506' },
  { fault: 'a header of 0 in two bytes', record: '800001010506' },
  { fault: 'a header of 1', record: '01' },
  { fault: 'a header of 1 in front of bytes', record: '010105' },
  { fault: 'a header of 1 in two bytes', record: '80010105' },
  { fault: 'a header of its own length alone', record: '80020105' },
  { fault: 'a header in more bytes than it needs', record: '800401010507' },
  { fault: 'a type that is cut', record: '030981' },
  { fault: 'a type that is cut in front of content', record: '03098105' },
  { fault: 'content that is cut', record: '0301060500' },
  { fault: 'content of the last column that is cut', record: '0401010f0507' },
  { fault: 'a text that is longer than the record', record: '0409810109' },
  { fault: 'a type of 32 bits', record: '0709ffffffff7f' },
  { fault: 'a type of 64 bits', record: '0b09ffffffffffffffffff' },
  { fault: 'a header that is longer than the record', record: '090105' },
  { fault: 'a header that is longer than any', record: '8680040105' },
  { fault: 'a header that is longer than any, in a long record', statedLength: '8180808000', record: '8680040105' },
  { fault: 'a length that is too long', statedLength: '0a', record: '0401010f050761' },
  { fault: 'a length that is too short', statedLength: '06', record: '0401010f050761' },
  { fault: 'a length of 2^28', statedLength: '8180808000', record: '0401010f050761' },
  { fault: 'a length of 2^31', statedLength: '8880808000', record: '0401010f050761' },
];

const integrityChecks = ['PRAGMA integrity_check', 'PRAGMA quick_check'];

const forms = [
  {
    form: 'rows of a table',
    setup: (columns) => [`CREATE TABLE t(${columns})`],
    tree: 't',
    source: 't',
    checks: integrityChecks,
  },
  {
    form: 'rows of a table WITHOUT ROWID',
    setup: (columns) => [`CREATE TABLE t(${columns}, PRIMARY KEY (a)) WITHOUT ROWID`],
    tree: 't',
    source: 't',
    // A check compares each row as a key, where the package takes faults for errors that sqlite3 reads past. The README
    // of `rattlebell__sqlite_vm` says so.
    checks: [],
  },
  {
    form: 'entries of an index',
    setup: (columns, names) => [`CREATE TABLE t(${columns})`, `CREATE INDEX i ON t(${names.join(', ')})`],
    tree: 'i',
    source: 't INDEXED BY i',
    checks: integrityChecks,
  },
];

// The file with this record as the only one of the tree on a page, which has none. The ones behind it name an overflow
// page that no file has, for a record that states more bytes than stand beside its entry.
const plantRecord = (file, page, { statedLength, record }) =>
{
  const planted = Buffer.from(file);
  const { start, kind, cellCount, pointersStart } = readTreePage(file, page);
  assert.equal(cellCount, 0, 'the entries of the tree in front of the damage');
  const length = statedLength ?? (record.length / 2).toString(16).padStart(2, '0');
  const rowid = kind === LEAF_TABLE ? '01' : '';
  const pageStart = (page - 1) * PAGE_SIZE;
  planted.writeUInt16BE(1, pageStart + start + 3);
  planted.writeUInt16BE(CELL_START, pageStart + start + 5);
  planted.writeUInt16BE(CELL_START, pageStart + pointersStart);
  planted.fill(1, pageStart + CELL_START, pageStart + PAGE_SIZE);
  planted.write(`${length}${rowid}${record}`, pageStart + CELL_START, 'hex');

  return planted;
};

const askForRoot = async (session, tree) =>
{
  const { rows } = await askSqlite(session, `SELECT rootpage FROM sqlite_schema WHERE name = '${tree}'`);

  return Number(rows[0].slice('i:'.length));
};

const findDifferencesOverFile = async (session, file, statements) =>
{
  assert.equal(await openDamagedFile(session, file), 'ok');

  return await findDifferences(session, statements);
};

const plantedTopics = forms.map(({ form, setup, tree, source, checks }) => ({
  name: `damaged ${form}`,
  setup: setup('a, b, c, d DEFAULT 5', ['a', 'b', 'c']),
  buildFiles: async (session, file) =>
  {
    const page = await askForRoot(session, tree);

    return damagedRecords.map((damaged) => ({ fault: damaged.fault, file: plantRecord(file, page, damaged) }));
  },
  statements: [
    ...['a', 'b', 'c', ...(tree === 'i' ? [] : ['d'])].flatMap((column) => [
      `SELECT ${column} FROM ${source}`,
      `SELECT typeof(${column}) FROM ${source}`,
    ]),
    `SELECT a, b FROM ${source}`,
    `SELECT c, a FROM ${source}`,
    `SELECT a, b FROM ${source} ORDER BY b`,
    ...checks,
  ],
}));

// Bytes of a long value that stand nowhere else in the file, on its first overflow page or on the second.
const MARK = 'deadbeef';
const LONG_VALUE = `x'${'00'.repeat(600)}${MARK}${'00'.repeat(2400)}'`;

// The file whose overflow chains end behind each page with the mark.
const breakChains = (file) =>
{
  const broken = Buffer.from(file);
  const mark = Buffer.from(MARK, 'hex');
  const places = [];

  for (let place = file.indexOf(mark); place !== -1; place = file.indexOf(mark, place + 1))
  {
    places.push(place);
  }

  assert.notEqual(places.length, 0, 'the file does not hold the mark');
  places.forEach((place) => broken.writeUInt32BE(MISSING_PAGE, place - (place % PAGE_SIZE)));

  return broken;
};

const beside = { a: '7', b: LONG_VALUE, c: 'NULL', d: '0', e: '1', f: "''", g: "x''", h: "'end'", i: '2.5' };

const brokenTopics = forms.map(({ form, setup, source }) => ({
  name: `values beside a long one with a broken chain, of ${form}`,
  setup: [
    ...setup(Object.keys(beside).join(', '), Object.keys(beside)),
    `INSERT INTO t VALUES (${Object.values(beside).join(', ')})`,
  ],
  buildFiles: async (_, file) => [{ fault: 'none', file: file }, { fault: 'a broken chain', file: breakChains(file) }],
  statements: [...Object.keys(beside), 'c, a, d, e, f, g', 'c, b', 'b, c'].map(
    (columns) => `SELECT ${columns} FROM ${source}`,
  ),
}));

const compareDamagedRecords = async (bench, { setup, buildFiles, statements }, { encoding }) =>
{
  const session = await openSession(bench, 'planner');
  await startDatabase(session, { encoding: encoding, pageSize: PAGE_SIZE, setup: setup });
  const files = await buildFiles(session, await loadDamagedFile(session, []));
  const differences = [];

  for (const { fault, file } of files)
  {
    const found = await findDifferencesOverFile(session, file, statements);
    differences.push(...found.map((difference) => `${fault}: ${difference}`));
  }

  expectNoDifferences(differences);
};

export const plannerDamagedRecordCases = createTopicCases({
  subject: 'planner: damaged records',
  firstSeed: 0,
  topics: [...plantedTopics, ...brokenTopics],
  check: compareDamagedRecords,
});
