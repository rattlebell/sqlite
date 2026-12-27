import { chmod, copyFile, mkdir, writeFile } from 'node:fs/promises';

import { expectAnswer, toDatabasePaths } from '../../bench.mjs';
import { compareSideStatements } from '../../connection/side-files.mjs';
import { plainLayout } from '../../layouts.mjs';
import { toSessionPath } from '../../planner/sessions.mjs';

// A database whose user has not every right to its folder, or to the files beside it: the journal, the log, and the
// index of the log. What is there of them decides whether the database can be read and written, and by which code it is
// refused.

const SOURCE = 'source.db';
const FOLDER = 'locked';
// Each side has a file of its own, by the names that compareSideStatements gives them.
const DATABASES = ['side.db', 'package-side.db'];

const WRITABLE_FOLDER = 0o755;
const LOCKED_FOLDER = 0o555;
const WRITE_PROTECTED = 0o444;
const UNREADABLE = 0o000;

const attach = (mode) => `ATTACH 'file:${FOLDER}/side.db?mode=${mode}' AS x`;

const read = (mode) => [attach(mode), 'SELECT a FROM x.t', 'DETACH x'];

const insert = [attach('rw'), 'INSERT INTO x.t VALUES (3)', 'SELECT a FROM x.t', 'DETACH x'];

const fill = [
  attach('rw'), 'CREATE TABLE x.t(a)', 'INSERT INTO x.t VALUES (3)', 'SELECT a FROM x.t', 'DETACH x',
];

const readBoth = [...read('ro'), ...read('rw')];

const lockedLog = { isWalMode: true, folderMode: LOCKED_FOLDER, fileMode: WRITE_PROTECTED };
const unreadable = { folderMode: WRITABLE_FOLDER, fileMode: UNREADABLE };

// journal, log, and index say what is there beside the database, with the permissions fileMode: nothing where they are
// left out, 'empty', or 'filled', as a program that died leaves it. isEmpty is whether the database has no bytes.
const states = [
  { ...lockedLog, name: 'a log that cannot be written, with both files',
    log: 'filled', index: 'filled', statements: read('ro') },
  { ...lockedLog, name: 'a log that cannot be written, with both files, empty',
    log: 'empty', index: 'empty', statements: read('ro') },
  { ...lockedLog, name: 'a log that cannot be written, with no file', statements: readBoth },
  { ...lockedLog, name: 'a log that cannot be written, with the log alone', log: 'filled', statements: readBoth },
  { ...lockedLog, name: 'a log that cannot be written, with an empty log alone', log: 'empty', statements: readBoth },
  { ...lockedLog, name: 'a log that cannot be written, with the index alone', index: 'filled', statements: readBoth },
  { ...unreadable, name: 'a log that can be created, with an index that cannot be read',
    isWalMode: true, index: 'filled', statements: readBoth },
  { ...unreadable, name: 'an empty log that cannot be read, beside a database with a rollback journal',
    log: 'empty', statements: [...readBoth, ...insert] },
  { ...unreadable, name: 'an empty journal that cannot be read', journal: 'empty', statements: readBoth },
  { ...unreadable, name: 'a log that cannot be read, beside an empty database',
    isWalMode: true, isEmpty: true, log: 'filled', statements: fill },
  { ...unreadable, name: 'a journal that cannot be read, beside an empty database',
    isEmpty: true, journal: 'filled', statements: fill },
  { ...unreadable, name: 'a journal that cannot be read', journal: 'filled', statements: readBoth },
  { name: 'a journal that cannot be created', folderMode: LOCKED_FOLDER, statements: insert },
];

const writeCompanion = async (sourcePath, path, { content, fileMode }) =>
{
  if (content === undefined)
  {
    return;
  }

  if (content === 'filled')
  {
    await copyFile(sourcePath, path);
  }
  else
  {
    await writeFile(path, '');
  }

  await chmod(path, fileMode);
};

const writeDatabase = async (source, databasePath, { isEmpty = false, journal, log, index, fileMode }) =>
{
  const paths = toDatabasePaths(databasePath);

  if (isEmpty)
  {
    await writeFile(paths.databasePath, '');
  }
  else
  {
    await copyFile(source.databasePath, paths.databasePath);
  }

  await writeCompanion(source.journalPath, paths.journalPath, { content: journal, fileMode: fileMode });
  await writeCompanion(source.walPath, paths.walPath, { content: log, fileMode: fileMode });
  await writeCompanion(source.shmPath, paths.shmPath, { content: index, fileMode: fileMode });
};

const writeFolder = async (bench, { isWalMode = false, ...state }) =>
{
  await mkdir(toSessionPath(bench, FOLDER));

  const sqlite = bench.startSqlite({ databaseName: SOURCE });
  const mode = isWalMode ? 'wal' : 'delete';
  await expectAnswer(sqlite, `PRAGMA journal_mode = ${mode};`, mode);
  await expectAnswer(sqlite, 'CREATE TABLE t(a); INSERT INTO t VALUES (1), (2);', '');

  if (isWalMode && state.log !== 'filled')
  {
    // Without its log the database has to have every page itself.
    await expectAnswer(sqlite, 'PRAGMA wal_checkpoint(PASSIVE);', '0|3|3');
  }

  if (!isWalMode)
  {
    // The journal is there as long as the transaction is open.
    await expectAnswer(sqlite, 'BEGIN; UPDATE t SET a = a + 10;', '');
  }

  for (const name of DATABASES)
  {
    const source = toDatabasePaths(toSessionPath(bench, SOURCE));
    await writeDatabase(source, toSessionPath(bench, `${FOLDER}/${name}`), state);
  }

  await sqlite.finish();
};

const compareRights = async (bench, { folderMode, statements, ...state }) =>
{
  await writeFolder(bench, state);
  bench.obeyPermissions();
  await chmod(toSessionPath(bench, FOLDER), folderMode);

  try
  {
    await compareSideStatements(bench, statements, { encoding: plainLayout.encoding });
  }
  finally
  {
    // The bench deletes what stands in the folder.
    await chmod(toSessionPath(bench, FOLDER), WRITABLE_FOLDER);
  }
};

export const connectionLogRightsCases = states.map(({ name, ...state }) => ({
  name: `connection: ${name}`,
  run: (bench) => compareRights(bench, state),
}));
