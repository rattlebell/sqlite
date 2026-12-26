import { askForValue } from '../bench.mjs';
import { expectNoDifferences } from '../differences.mjs';
import { compareDatabases, compareSchemaStatement } from '../planner/databases.mjs';
import { isInTransaction, openSession, startDatabase } from '../planner/sessions.mjs';
import { findDifferencesBehind } from '../planner/shown-statements.mjs';
import { encodeStatement } from '../syntax/questions.mjs';

// Statements that a connection of the package and sqlite3 run one behind the other, each over its own copy of one file,
// with all that a program can ask a connection behind each of them.

const findTransactionDifference = async (session) =>
{
  const sqliteState = (await isInTransaction(session)) ? 'transaction' : 'autocommit';
  const packageState = await askForValue(session.packageProgram, 'state');

  return sqliteState === packageState ? [] : [`sqlite3 is in ${sqliteState}, the package in ${packageState}`];
};

// The differences of the statements, and those of the two databases behind the last one. Each statement is a text of
// any characters.
export const findSessionDifferences = async (session, statements) =>
{
  const differences = await findDifferencesBehind(statements, async (statement) =>
  {
    // A plan asked for before a statement that calls changes() would set that back to 0 in sqlite3.
    const compared = await compareSchemaStatement(session, encodeStatement(statement), { isPlanLeftOut: true });

    return [...compared.differences, ...(await findTransactionDifference(session))];
  });

  return [...differences, ...(await compareDatabases(session)).differences];
};

// The check of createTopicCases for a topic of { statements, setup, autoVacuum }: the statements over a file with the
// last two.
export const compareConnectionTopic = async (
  bench,
  { statements, setup = [], autoVacuum = 'none' },
  { encoding },
) =>
{
  const session = await openSession(bench, 'connection');
  await startDatabase(session, { encoding: encoding, setup: setup, autoVacuum: autoVacuum });
  expectNoDifferences(await findSessionDifferences(session, statements));
};
