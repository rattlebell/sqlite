import { askForValue, expectAnswer } from '../bench.mjs';
import { compareDatabases, compareSchemaStatement } from '../planner/databases.mjs';
import { isInTransaction, openSqliteFile, PACKAGE_DATABASE, SQLITE_DATABASE } from '../planner/sessions.mjs';
import { encodeStatement } from '../syntax/questions.mjs';

// Statements that a connection of the package and sqlite3 run one behind the other, each over its own copy of one file,
// with all that a program can ask a connection behind each of them.

const SHOWN_LENGTH = 200;

const findTransactionDifference = async (session) =>
{
  const sqliteState = (await isInTransaction(session)) ? 'transaction' : 'autocommit';
  const packageState = await askForValue(session.packageProgram, 'state');

  return sqliteState === packageState ? [] : [`sqlite3 is in ${sqliteState}, the package in ${packageState}`];
};

// The differences of the statements, and those of the two databases behind the last one. Each statement is a text of
// any characters. session is one of openInspectedSession.
export const findSessionDifferences = async (session, statements) =>
{
  const differences = [];

  for (const statement of statements)
  {
    // A plan asked for before a statement that calls changes() would set that back to 0 in sqlite3.
    const compared = await compareSchemaStatement(session, encodeStatement(statement), { isPlanLeftOut: true });
    const found = [...compared.differences, ...(await findTransactionDifference(session))];
    differences.push(...found.map((text) => `behind ${statement.slice(0, SHOWN_LENGTH)}\n${text}`));
  }

  return [...differences, ...(await compareDatabases(session)).differences];
};

// Has both programs of a session open their files, each by a new connection.
export const reopenSession = async ({ sqlite, packageProgram }) =>
{
  await openSqliteFile(sqlite, SQLITE_DATABASE);
  await expectAnswer(packageProgram, `open ${PACKAGE_DATABASE}`, 'ok');
};
