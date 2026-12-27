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

const leaveOutLastRowid = ([changes, totalChanges]) => [changes, totalChanges];

// A session as openSession gives it whose statements can hold a VACUUM over a view or a trigger. In sqlite3 each of
// these counts as an inserted row there, so last_insert_rowid() is compared behind no statement.
export const openVacuumingSession = async (bench, commandSet) =>
{
  return { ...(await openSession(bench, commandSet)), toComparedCounters: leaveOutLastRowid };
};

// The differences of one statement, a text of any characters. findOptions gets it as compareStatement does, and gives
// further options of that for it.
export const findStatementDifferences = async (session, statement, findOptions = () => ({})) =>
{
  const encoded = encodeStatement(statement);
  // A plan asked for before a statement that calls changes() would set that back to 0 in sqlite3.
  const compared = await compareSchemaStatement(session, encoded, { isPlanLeftOut: true, ...findOptions(encoded) });

  return compared.differences;
};

// The differences of the statements, and those of the two databases behind the last one. findStepDifferences gives
// those of one statement.
export const findSessionDifferences = async (
  session,
  statements,
  { findStepDifferences = findStatementDifferences } = {},
) =>
{
  const differences = await findDifferencesBehind(statements, async (statement) =>
    [...(await findStepDifferences(session, statement)), ...(await findTransactionDifference(session))]);

  return [...differences, ...(await compareDatabases(session)).differences];
};

// A check of createTopicCases for a topic of { statements, setup }, which looks at each statement by itself:
// findDifferences gets the session, the statement, and the topic.
export const createStatementCheck = (findDifferences) => async (bench, topic, { encoding }) =>
{
  const session = await openSession(bench, 'connection');
  await startDatabase(session, { encoding: encoding, setup: topic.setup });
  expectNoDifferences(
    await findDifferencesBehind(topic.statements, (statement) => findDifferences(session, statement, topic)),
  );
};

// The check of createTopicCases for a topic of { statements, setup, autoVacuum, toComparedCounters }: the statements
// over a file with the next two. toComparedCounters is the option of compareStatement, without which all are compared.
export const compareConnectionTopic = async (
  bench,
  { statements, setup = [], autoVacuum = 'none', toComparedCounters = (counters) => counters },
  { encoding },
) =>
{
  const session = { ...(await openSession(bench, 'connection')), toComparedCounters: toComparedCounters };
  await startDatabase(session, { encoding: encoding, setup: setup, autoVacuum: autoVacuum });
  expectNoDifferences(await findSessionDifferences(session, statements));
};
