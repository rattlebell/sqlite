import { expectAnswer, loadFilePages } from './bench.mjs';

// The start of each body, which the pager can change in place, in the table and in its index alike. Every text that
// takes its place is as long.
export const OLD_TEXT = 'aaaa';
export const NEW_TEXT = 'bbbb';

// 180 notes with an index, and the pages of 20 more that were deleted.
export const createNotes = async (sqlite) =>
{
  const sql = [
    'CREATE TABLE note(id INTEGER PRIMARY KEY, body);',
    'CREATE INDEX note_body ON note(body, id);',
    'WITH RECURSIVE number(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM number WHERE i < 200)',
    `INSERT INTO note SELECT i, '${OLD_TEXT}' || hex(zeroblob(200)) FROM number;`,
    'DELETE FROM note WHERE id > 180;',
  ];
  await expectAnswer(sqlite, sql.join(' '), '');
};

// Gives the sqlite3 that made the notes in the empty database of the bench.
export const startSqliteWithNotes = async (bench, pageSize) =>
{
  const sqlite = bench.startSqlite();
  await expectAnswer(sqlite, `PRAGMA page_size = ${pageSize};`, '');
  await createNotes(sqlite);

  return sqlite;
};

// The database is sound, and every note starts with text.
export const expectNotes = async (sqlite, text) =>
{
  await expectAnswer(sqlite, 'PRAGMA integrity_check;', 'ok');
  await expectAnswer(sqlite, `SELECT count(*), sum(body LIKE '${text}%') FROM note;`, '180|180');
};

// Has sqlite3 put newText at the start of every note in place of the text there.
export const replaceTextBySql = async (sqlite, newText) =>
{
  const sql = `UPDATE note SET body = '${newText}' || substr(body, ${OLD_TEXT.length + 1});`;
  await expectAnswer(sqlite, sql, '');
};

// Has the pager, in a transaction that writes, put newText in place of oldText on every page of the file.
export const replaceText = async (params) =>
{
  const pages = await loadFilePages(params.bench, params.pageSize);
  await replaceTextOnPages({ ...params, pages: pages });
};

// The same on pages, which are what the pager reads, so also those that the file does not have yet.
export const replaceTextOnPages = async (params) =>
{
  for (const [i, page] of params.pages.entries())
  {
    const bytes = Buffer.from(page, 'hex');

    for (
      let offset = bytes.indexOf(params.oldText);
      offset !== -1;
      offset = bytes.indexOf(params.oldText, offset + params.oldText.length)
    )
    {
      const hex = Buffer.from(params.newText).toString('hex');
      await expectAnswer(params.pager, `write ${i + 1} ${offset} ${hex}`, 'ok');
    }
  }
};
