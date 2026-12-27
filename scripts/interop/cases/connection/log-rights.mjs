import { chmod, copyFile, mkdir, writeFile } from 'node:fs/promises';

import { expectAnswer, toDatabasePaths } from '../../bench.mjs';
import { compareSideStatements } from '../../connection/side-files.mjs';
import { plainLayout } from '../../layouts.mjs';
import { toSessionPath } from '../../planner/sessions.mjs';

// A database in WAL mode in a folder where the user may write no file of the log and create none. What is there of the
// log and of its index decides whether it can be read, and by which code it is refused.

const SOURCE = 'source.db';
const FOLDER = 'locked';

// log and index say what is there: null for no file, 'empty', or 'filled', as a program that died leaves it.
const states = [
  { name: 'both files', log: 'filled', index: 'filled', modes: ['ro'] },
  { name: 'both files, empty', log: 'empty', index: 'empty', modes: ['ro'] },
  { name: 'no file', log: null, index: null, modes: ['ro', 'rw'] },
  { name: 'the log alone', log: 'filled', index: null, modes: ['ro', 'rw'] },
  { name: 'an empty log alone', log: 'empty', index: null, modes: ['ro', 'rw'] },
  { name: 'the index alone', log: null, index: 'filled', modes: ['ro', 'rw'] },
];

const writeCompanion = async (sourcePath, path, content) =>
{
  if (content === 'filled')
  {
    await copyFile(sourcePath, path);
  }
  else if (content === 'empty')
  {
    await writeFile(path, '');
  }

  if (content !== null)
  {
    await chmod(path, 0o444);
  }
};

const writeLockedFolder = async (bench, { log, index }) =>
{
  const source = toDatabasePaths(toSessionPath(bench, SOURCE));
  const locked = toDatabasePaths(toSessionPath(bench, `${FOLDER}/x.db`));
  await mkdir(toSessionPath(bench, FOLDER));

  const sqlite = bench.startSqlite({ databaseName: SOURCE });
  await expectAnswer(sqlite, 'PRAGMA journal_mode = wal;', 'wal');
  await expectAnswer(sqlite, 'CREATE TABLE t(a); INSERT INTO t VALUES (1), (2);', '');

  if (log !== 'filled')
  {
    // Without its log the database has to have every page itself.
    await expectAnswer(sqlite, 'PRAGMA wal_checkpoint(PASSIVE);', '0|3|3');
  }

  await copyFile(source.databasePath, locked.databasePath);
  await writeCompanion(source.walPath, locked.walPath, log);
  await writeCompanion(source.shmPath, locked.shmPath, index);
  await sqlite.finish();
};

const compareReads = async (bench, { modes, ...state }) =>
{
  await writeLockedFolder(bench, state);
  bench.obeyPermissions();
  await chmod(toSessionPath(bench, FOLDER), 0o555);

  try
  {
    const statements = modes.flatMap((mode) => [
      `ATTACH 'file:${FOLDER}/x.db?mode=${mode}' AS x`,
      'SELECT a FROM x.t',
      'DETACH x',
    ]);
    await compareSideStatements(bench, statements, { encoding: plainLayout.encoding });
  }
  finally
  {
    // The bench deletes what stands in the folder.
    await chmod(toSessionPath(bench, FOLDER), 0o755);
  }
};

export const connectionLogRightsCases = states.map(({ name, ...state }) => ({
  name: `connection: a log that cannot be written, with ${name}`,
  run: (bench) => compareReads(bench, state),
}));
