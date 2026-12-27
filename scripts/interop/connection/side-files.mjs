import { existsSync } from 'node:fs';
import { copyFile, writeFile } from 'node:fs/promises';

import { expectAnswer } from '../bench.mjs';
import { expectNoDifferences } from '../differences.mjs';
import { applyLayout, plainLayout } from '../layouts.mjs';
import { openSession, openSessionFiles, startDatabase, toSessionPath } from '../planner/sessions.mjs';
import { findCopyDifferences } from './copies.mjs';
import { findSessionDifferences, findStatementDifferences } from './sessions.mjs';

// Sessions of statements that name files beside the main one, as ATTACH and VACUUM INTO do. Where sqlite3 has side.db,
// the package has package-side.db, so that each works on a file of its own. A name stands for a pair of such files where
// it begins with side or copy; every other file is the same one for both.

const SIDE_FILE = /\b(?:side|copy)\w*\.db\b/gu;

const toPackageFile = (name) => `package-${name}`;

const toPackageStatement = (statement) => statement.replaceAll(SIDE_FILE, toPackageFile);

// The number and the name of a database in the rows of PRAGMA database_list, without the path of its file.
const leaveOutPaths = (rows) => rows.map((row) => row.split(',').slice(0, 2).join());

const findSideOptions = (statement) => ({
  packageStatement: toPackageStatement(statement),
  ...(/^pragma database_list$/iu.test(statement) ? { toComparedRows: leaveOutPaths } : {}),
});

// Has sqlite3 write a database with the statements of setup. The other fields are those of a layout, and isWalMode is
// whether it is in WAL mode.
const writeDatabase = async (inspector, name, { isWalMode = false, setup = [], ...layout }) =>
{
  await expectAnswer(inspector, `.open --new ${name}`, '');
  await applyLayout(inspector, { ...plainLayout, ...layout });
  await expectAnswer(inspector, ['BEGIN;', ...setup.map((sql) => `${sql};`), 'COMMIT;'].join('\n'), '');

  if (isWalMode)
  {
    await expectAnswer(inspector, 'PRAGMA journal_mode = wal;', 'wal');
  }

  // The end of its only connection brings the log into the file.
  await expectAnswer(inspector, '.open :memory:', '');
};

// Writes a file for both sides. What it holds is a text, or what writeDatabase makes a database with.
const writeSideFile = async ({ bench, inspector }, name, { text, ...database }) =>
{
  const [path, packagePath] = [name, toPackageFile(name)].map((file) => toSessionPath(bench, file));

  if (text === undefined)
  {
    await writeDatabase(inspector, name, database);
  }
  else
  {
    await writeFile(path, text);
  }

  await copyFile(path, packagePath);
};

const SIDE_FILE_CHECK = [
  ...['page_size', 'page_count', 'freelist_count', 'auto_vacuum', 'encoding', 'user_version', 'journal_mode']
    .map((name) => `PRAGMA ${name};`),
  'PRAGMA integrity_check;',
  '.dump',
].join('\n');

const loadSideFile = async ({ bench, inspector }, name) =>
{
  if (!existsSync(toSessionPath(bench, name)))
  {
    return 'no file';
  }

  const answer = await inspector.ask(`.open ${name}\n${SIDE_FILE_CHECK}`);
  await expectAnswer(inspector, '.open :memory:', '');

  // An error names the line of the input where it came up, which is another one each time.
  return answer.replaceAll(/ near line \d+/gu, '');
};

const findSideDifferences = async (session, names) =>
{
  const differences = [];

  for (const name of names)
  {
    const answer = await loadSideFile(session, name);
    const packageAnswer = await loadSideFile(session, toPackageFile(name));

    if (answer !== packageAnswer)
    {
      differences.push(`${name} of sqlite3:\n${answer}\nand ${toPackageFile(name)}:\n${packageAnswer}`);
    }
  }

  return differences;
};

const findStepDifferences = (session, step) =>
{
  return step.startsWith('.')
    ? findCopyDifferences(session, { command: step, packageCommand: toPackageStatement(step) })
    : findStatementDifferences(session, step, findSideOptions);
};

// What another connection does beside the statements of a session, such as to lock a file or to run ANALYZE: a step that
// runs statements by a third sqlite3, over side.db and its pair at once, with one lock on both.
const OTHER_CONNECTION = 'by another connection: ';

export const byOtherConnection = (sql) => `${OTHER_CONNECTION}${sql}`;

const createStepComparison = () =>
{
  let other = null;

  return async (session, step) =>
  {
    if (!step.startsWith(OTHER_CONNECTION))
    {
      return findStepDifferences(session, step);
    }

    if (other === null)
    {
      other = session.bench.startSqlite({ databaseName: 'side.db' });
      await expectAnswer(other, `ATTACH '${toPackageFile('side.db')}' AS package;`, '');
    }

    await expectAnswer(other, `${step.slice(OTHER_CONNECTION.length)};`, '');

    return [];
  };
};

// Holds the package to sqlite3 for statements that run one behind the other, and then for every file they left. In
// place of a statement can stand one of the commands of copies.mjs, or what byOtherConnection gives. files has a field
// for each file that is there before, whose value says what writeSideFile makes of it, in the encoding of the main one
// where it names none. open opens the session, as openSession does, and the other options are those of startDatabase.
export const compareSideStatements = async (
  bench,
  statements,
  { encoding, files = {}, open = openSession, ...options },
) =>
{
  const session = await open(bench, 'connection');

  for (const [name, file] of Object.entries(files))
  {
    await writeSideFile(session, name, { encoding: encoding, ...file });
  }

  await startDatabase(session, { encoding: encoding, ...options });
  const differences = await findSessionDifferences(session, statements, { findStepDifferences: createStepComparison() });
  // Both leave their files, some of which would be locked otherwise.
  await openSessionFiles(session, { sqliteFile: ':memory:', packageFile: '-' });
  const names = new Set([...Object.keys(files), ...statements.flatMap((sql) => sql.match(SIDE_FILE) ?? [])]);

  expectNoDifferences([...differences, ...(await findSideDifferences(session, names))]);
};
