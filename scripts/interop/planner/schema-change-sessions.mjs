import { autoVacuumModes } from '../layouts.mjs';
import { isPicked } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { compareDatabases, compareSchemaStatement, loadObjects } from './databases.mjs';
import { buildSessionStatement } from './schema-statements.mjs';
import { askForMissingPart, compareStatement } from './sessions.mjs';
import { createStatementTrail } from './shown-statements.mjs';

// Sessions of random statements that change the schema, with the whole database behind each of them.

// Runs one statement on both sides and compares the databases behind it: { isTaken, isInTransaction, differences }.
export const compareBehindStatement = async (session, statement) =>
{
  const { isTaken, differences } = await compareSchemaStatement(session, statement);
  const databases = await compareDatabases(session);

  return {
    isTaken: isTaken,
    isInTransaction: databases.isInTransaction,
    differences: [...differences, ...databases.differences],
  };
};

// The objects come from the statements, which find an empty database.
const buildDatabase = (random) =>
{
  return { setup: [], options: { autoVacuum: random.pickFrom(autoVacuumModes) }, enforcesKeys: isPicked(random, 2) };
};

// The next statement that the package takes. What it lacks is mostly in the steps of a trigger, such as a join.
export const buildTakenStatement = async (session, random, state) =>
{
  let text = buildSessionStatement(random, state);

  while ((await askForMissingPart(session, encodeStatement(text))) !== '')
  {
    text = buildSessionStatement(random, state);
  }

  return text;
};

const openDatabase = async (session, { random, database: { options: { autoVacuum }, enforcesKeys } }) =>
{
  await compareStatement(session, `PRAGMA foreign_keys = ${enforcesKeys}`);
  const noteStatement = createStatementTrail(
    `auto_vacuum ${autoVacuum}, foreign keys ${enforcesKeys ? 'on' : 'off'}`,
  );
  let state = { objects: [], isInTransaction: false };

  return async () =>
  {
    const text = await buildTakenStatement(session, random, state);
    const { isTaken, isInTransaction, differences } = await compareBehindStatement(session, encodeStatement(text));
    const shown = noteStatement(text, differences);
    state = { objects: await loadObjects(session), isInTransaction: isInTransaction };

    // Behind a difference the two sides are not the same any more.
    return { isTaken: isTaken, differences: shown, isLast: shown.length > 0 };
  };
};

// As random-sessions.mjs has a kind.
export const schemaChangeSessionKind = {
  name: 'changes of the schema',
  unit: 'database',
  databaseCount: 17,
  statementCount: 40,
  fewestTaken: 0.4,
  buildDatabase: buildDatabase,
  openDatabase: openDatabase,
};
