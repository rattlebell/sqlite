import { askForValue, expectAnswer, expectText } from '../../bench.mjs';
import { buildLayouts, encodings, formatLayout, pageSizes } from '../../layouts.mjs';
import { openSession, PACKAGE_DATABASE, startDatabase } from '../../planner/sessions.mjs';
import { createSeedCases } from '../../topics.mjs';

// The package reads and writes parts of the values of a file that sqlite3 made, through blobs that stay open, and
// sqlite3 reads the file back. The shell opens no blob itself, so what one refuses is in tests/sqlite/src/blobs.rt.

const FIRST_SEED = 2600;
const TURN_COUNT = 4;
const STEP_COUNT = 12;

// From a value within its page to one of some pages of the largest size.
const LENGTHS = [3, 400, 5000, 200000];

const COLUMNS = ['a', 'b'];

// The indexes and the last column stand beside what is written.
const setup = [
  'CREATE TABLE t(id INTEGER PRIMARY KEY, a TEXT, b BLOB, c)',
  ...LENGTHS.map((length, i) =>
    `INSERT INTO t VALUES (${i + 1}, substr(hex(randomblob(${length})), 1, ${length}), randomblob(${length}), ${i})`),
  'CREATE INDEX t_c ON t(c)',
];

// The bytes of a value as they stand in the file.
const loadValue = async (inspector, column, rowid) =>
{
  const answer = await inspector.ask(`SELECT hex(CAST(${column} AS BLOB)) FROM t WHERE id = ${rowid};`);

  return Buffer.from(answer, 'hex');
};

const loadValues = async ({ inspector }) =>
{
  await expectAnswer(inspector, `.open ${PACKAGE_DATABASE}`, '');
  const values = {};

  for (const column of COLUMNS)
  {
    values[column] = [];

    for (const i of LENGTHS.keys())
    {
      values[column].push(await loadValue(inspector, column, i + 1));
    }
  }

  await expectAnswer(inspector, 'PRAGMA integrity_check;', 'ok');
  await expectAnswer(inspector, '.open :memory:', '');

  return values;
};

// A part anywhere in a value, also an empty one and one up to its end.
const pickPart = (random, value) =>
{
  const offset = random.pickFrom([0, random.pickBelow(value.length + 1), random.pickBelow(value.length + 1)]);
  const left = value.length - offset;

  return { offset: offset, length: random.pickFrom([left, Math.min(left, random.pickBelow(3000))]) };
};

// The words of one blob that goes from row to row, with the bytes that its reads have to give. Each write changes
// values too.
const buildSteps = (random, values) =>
{
  const words = [];
  const expected = [];

  for (let i = 0; i < STEP_COUNT; i += 1)
  {
    const place = random.pickBelow(values.length);
    const value = values[place];
    words.push(`row:${place + 1}`);

    for (const isWrite of [false, true, false])
    {
      const { offset, length } = pickPart(random, value);

      if (isWrite)
      {
        const bytes = Buffer.from(Array.from({ length: length }, () => 0x41 + random.pickBelow(26)));
        bytes.copy(value, offset);
        words.push(`write:${offset}:${bytes.toString('hex')}`);
      }
      else
      {
        words.push(`read:${offset}:${length}`);
        expected.push(value.subarray(offset, offset + length).toString('hex'));
      }
    }
  }

  return { words: words.join(' '), expected: expected.join(',') };
};

const checkBlobs = async (bench, layout, random) =>
{
  const session = await openSession(bench, 'connection');
  await startDatabase(session, { ...layout, setup: setup });
  const values = await loadValues(session);

  for (let turn = 0; turn < TURN_COUNT; turn += 1)
  {
    const column = COLUMNS[turn % COLUMNS.length];
    const { words, expected } = buildSteps(random, values[column]);
    expectText(await askForValue(session.packageProgram, `blob t ${column} ${words}`), expected, 'what the blob read');

    const found = await loadValues(session);

    for (const name of COLUMNS)
    {
      for (const [i, value] of values[name].entries())
      {
        const subject = `${name} of the row ${i + 1} as sqlite3 reads it`;
        expectText(found[name][i].toString('hex'), value.toString('hex'), subject);
      }
    }
  }
};

export const connectionBlobCases = buildLayouts({ pageSizes: pageSizes, encodings: encodings }).flatMap((layout, i) =>
  createSeedCases(`blobs: parts of values, ${formatLayout(layout)}`, [FIRST_SEED + i], (bench, { random }) =>
    checkBlobs(bench, layout, random)));
