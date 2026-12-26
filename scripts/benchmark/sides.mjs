import { DatabaseSync } from 'node:sqlite';

import { encodeText } from '../interop/values.mjs';

const encodeValue = (value) => (typeof value === 'string' ? encodeText(value, 'UTF-8') : `i:${value}`);

// The command of tests/src/interop/benchmark.rt, without the name of its set.
export const formatCommand = (databasePath, { way, texts, rows }) =>
{
  const textWords = texts.map((text) => Buffer.from(text, 'utf8').toString('hex'));
  const rowWords = rows.map((row) => (row.length === 0 ? '-' : row.map(encodeValue).join(',')));

  return `${way} ${databasePath} ${textWords.join(',')} ${rowWords.join(';')}`;
};

export const parseAnswer = (answer) =>
{
  const [, nanoseconds, rowCount, changeCount] = answer.match(/^ok (\d+) (\d+) (\d+)$/u) ?? [];

  if (nanoseconds === undefined)
  {
    throw new Error(`the test program answered "${answer}"`);
  }

  return { milliseconds: Number(nanoseconds) / 1e6, rowCount: Number(rowCount), changeCount: Number(changeCount) };
};

// Arrays, since an object for each row would cost Node more than the row costs SQLite.
const prepareStatement = (database, text) =>
{
  const statement = database.prepare(text);
  statement.setReturnArrays(true);

  return statement;
};

const runPrepared = (database, { texts, rows }) =>
{
  let rowCount = 0;

  for (const text of texts)
  {
    const statement = prepareStatement(database, text);

    for (const row of rows)
    {
      rowCount += statement.all(...row).length;
    }
  }

  return rowCount;
};

const runEach = ({ texts, rows }, runText) =>
{
  let rowCount = 0;

  for (const text of texts)
  {
    for (const row of rows)
    {
      rowCount += runText(text, row);
    }
  }

  return rowCount;
};

const runText = (database, text, row) => prepareStatement(database, text).all(...row).length;

const runOpening = (databasePath, text, row) =>
{
  const database = new DatabaseSync(databasePath);
  const rowCount = runText(database, text, row);
  database.close();

  return rowCount;
};

const measureWork = (work) =>
{
  const start = process.hrtime.bigint();
  const rowCount = work();

  return { milliseconds: Number(process.hrtime.bigint() - start) / 1e6, rowCount: rowCount };
};

// Does the work of a case with the SQLite within Node, by the ways that tests/src/interop/benchmark.rt describes.
export const runWithSqlite = (databasePath, { way, texts, rows }) =>
{
  const work = { texts: texts, rows: rows };

  if (way === 'opening')
  {
    const measured = measureWork(() => runEach(work, (text, row) => runOpening(databasePath, text, row)));

    return { ...measured, changeCount: 0 };
  }

  const database = new DatabaseSync(databasePath);
  const ways = {
    prepared: () => runPrepared(database, work),
    transaction: () =>
    {
      database.exec('BEGIN');
      const rowCount = runPrepared(database, work);
      database.exec('COMMIT');

      return rowCount;
    },
    text: () => runEach(work, (text, row) => runText(database, text, row)),
  };

  try
  {
    const measured = measureWork(ways[way]);
    const { changeCount } = database.prepare('SELECT total_changes() AS changeCount').get();

    return { ...measured, changeCount: changeCount };
  }
  finally
  {
    database.close();
  }
};

export const loadSqliteVersion = () =>
{
  const database = new DatabaseSync(':memory:');
  const { version } = database.prepare('SELECT sqlite_version() AS version').get();
  database.close();

  return version;
};

// Fills a new file with the database of a case.
export const createDatabase = (databasePath, statements) =>
{
  const database = new DatabaseSync(databasePath);
  database.exec('BEGIN');

  for (const { sql, rows } of statements)
  {
    const statement = database.prepare(sql);
    rows.forEach((row) => statement.run(...row));
  }

  database.exec('COMMIT');
  database.close();
};
