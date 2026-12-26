import { readFile, writeFile } from 'node:fs/promises';

import { expectAnswer } from '../bench.mjs';
import { PACKAGE_DATABASE, SQLITE_DATABASE, toSessionPath } from './sessions.mjs';

// Files of a session whose rows do not fit their schema any more, as another program could have left them.

// The statement that puts another text in the place of the one of an object of the schema, whose tree stays as it is.
export const rewrite = (name, sql) =>
  `UPDATE sqlite_schema SET sql = '${sql.replaceAll("'", "''")}' WHERE name = '${name}'`;

// Reads the schema again, so that the statements behind it go by the texts that rewrite left.
export const READ_SCHEMA_AGAIN = 'PRAGMA writable_schema = RESET;\nPRAGMA writable_schema = ON';

// The file behind statements that sqlite3 takes only while it lets the schema be written.
export const loadDamagedFile = async ({ bench, sqlite }, statements) =>
{
  await sqlite.ask('.dbconfig defensive off');
  const commands = ['PRAGMA writable_schema = ON', ...statements].map((sql) => `${sql};`);
  await expectAnswer(sqlite, [...commands, `.open ${SQLITE_DATABASE}`].join('\n'), '');

  return await readFile(bench.databasePath);
};

// Has both programs begin anew on this file, and gives the answer of the package, ok or an error. It reads the schema
// then, and sqlite3 with the first statement.
export const openDamagedFile = async ({ bench, sqlite, packageProgram }, file) =>
{
  await Promise.all([SQLITE_DATABASE, PACKAGE_DATABASE].map((name) => writeFile(toSessionPath(bench, name), file)));
  await expectAnswer(sqlite, `.open ${SQLITE_DATABASE}`, '');

  return await packageProgram.ask(`open ${PACKAGE_DATABASE}`);
};
