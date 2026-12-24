import assert from 'node:assert/strict';

import { askForValue } from '../bench.mjs';
import { buildObjectsQuery, buildSchemaChange, parseObject } from '../schema/changes.mjs';
import { judgePreparation } from '../schema/refusals.mjs';
import { askForSchemaCorpus, openSchemaSession, setSchema } from '../schema/sessions.mjs';
import { askPackage, askSqlite, expectSameVerdicts, formatAnswers, loadRows, pickTexts } from '../syntax/judging.mjs';
import { buildMutatedStatement, createMutationSource, narrowMutationSource } from '../syntax/mutations.mjs';
import {
  buildRunQuestion,
  decodeStatement,
  encodeStatement,
  joinLinesBehindSemicolon,
  normalizeLineEnds,
  statementToHex,
} from '../syntax/questions.mjs';
import { createSeedCases } from '../topics.mjs';
import { formatRow, toWordsSql } from '../values.mjs';

const SEQUENCE_COUNT = 1000;
const STATEMENTS_PER_SEQUENCE = 12;
// Of the changes both programs refuse, the share for which SQLite may name another fault than the package does. Nearly
// all are damaged statements whose syntax the package reads to the end before it looks at the schema.
const MOST_OTHER_FAULTS = 0.025;
// Of the changes, the smallest share that is carried out, so that the comparison is one of schemas and not of refusals.
const FEWEST_TAKEN = 0.3;

const changePattern = /^(?:create|drop|alter)\b/iu;
const stateColumns = ['rowid', 'type', 'name', 'tbl_name', '(rootpage > 0)', 'sql'];

// What has the name of the first of the tables that a module keeps for itself, of a later one, and of one that a rename
// makes, with and without an apostrophe in it.
const moduleRefusals = [
  {
    creations: ['CREATE TABLE f_data(a)'],
    statement: 'CREATE VIRTUAL TABLE f USING fts5(a)',
  },
  {
    creations: ['CREATE TABLE t(a)', 'CREATE INDEX f_data ON t(a)'],
    statement: 'CREATE VIRTUAL TABLE f USING fts5(a)',
  },
  {
    creations: [`CREATE TABLE "it's_data"(a)`],
    statement: `CREATE VIRTUAL TABLE "it's" USING fts5(a)`,
  },
  {
    creations: ['CREATE TABLE t(a)', `CREATE INDEX "it's_config" ON t(a)`],
    statement: `CREATE VIRTUAL TABLE "it's" USING fts5(a)`,
  },
  {
    creations: ['CREATE VIEW f_docsize AS SELECT 1'],
    statement: 'CREATE VIRTUAL TABLE f USING fts5(a, b)',
  },
  {
    creations: ['CREATE TABLE t(a)', 'CREATE VIRTUAL TABLE f USING fts5(a)', `CREATE INDEX "g'_idx" ON t(a)`],
    statement: `ALTER TABLE f RENAME TO "g'"`,
  },
  {
    creations: ['CREATE VIRTUAL TABLE f USING fts5(a)', 'CREATE TABLE g_idx(a)'],
    statement: 'ALTER TABLE f RENAME TO g',
  },
  {
    creations: ['CREATE VIRTUAL TABLE f USING fts5(a)', 'CREATE VIEW g_config AS SELECT 1'],
    statement: 'ALTER TABLE f RENAME TO g',
  },
  {
    creations: ['CREATE VIRTUAL TABLE f USING fts5(a)'],
    statement: 'ALTER TABLE f RENAME TO sqlite',
  },
];

const loadDatabases = async (session) =>
{
  const databases = await loadRows(session, 'SELECT name FROM pragma_database_list');

  return databases.includes('temp') ? databases : [...databases, 'temp'];
};

const loadObjects = async (session, databases) =>
{
  return (await loadRows(session, buildObjectsQuery(databases))).map(parseObject);
};

const formatState = (cookie, rows) =>
{
  return [`cookie ${cookie}`, ...rows.map((row) => formatRow(row, 'UTF-8'))].join('\n');
};

// The rows of the schema table of a database and its cookie, from both programs. A schema of the package begins with the
// cookie 1.
const loadStates = async (session, database) =>
{
  const query = `SELECT ${toWordsSql(stateColumns)} FROM ${database}.sqlite_schema ORDER BY rowid`;
  const [cookie] = await loadRows(session, `PRAGMA ${database}.schema_version`);
  const rows = await loadRows(session, query);
  const answer = await askForValue(session.schema, `state ${database}`);
  const [, packageCookie, packageRows] = answer.split(' ');

  return {
    sqliteState: formatState(Number(cookie) + 1, rows),
    packageState: formatState(packageCookie, packageRows.split(';').filter((row) => row !== '')),
  };
};

const findStateDifferences = async (session, databases) =>
{
  const differences = [];

  for (const database of databases)
  {
    const { sqliteState, packageState } = await loadStates(session, database);

    if (sqliteState !== packageState)
    {
      differences.push(`the schemas of ${database} differ`, `sqlite3: ${sqliteState}`, `package: ${packageState}`);
    }
  }

  return differences;
};

// What stands behind the statement would run in sqlite3 alone, so it is cut off where the package says where that ends.
const judgeChange = async (session, databases, statement) =>
{
  const command = `change ${statementToHex(statement)}`;
  const packageAnswer = await askPackage(session.schema, command, { statement: statement, state: 'changed' });
  const text = packageAnswer.isTaken ? statement.slice(0, Number(packageAnswer.words[0])) : statement;
  const sqliteAnswer = await askSqlite(session, buildRunQuestion(text));
  const { verdict, reasons } = judgePreparation(session.plannerRefusals, sqliteAnswer, packageAnswer);
  const differences = verdict === 'fault' ? [] : await findStateDifferences(session, databases);

  return {
    verdict: differences.length > 0 ? 'fault' : verdict,
    lines: [...reasons, ...formatAnswers(sqliteAnswer, packageAnswer), ...differences],
  };
};

const pickStatement = (random, objects, sources) =>
{
  const kind = random.pickBelow(6);

  if (kind < 3 && objects.length > 0)
  {
    return encodeStatement(buildSchemaChange(random, objects));
  }

  const { own, all } = sources;

  return kind === 3 ? buildMutatedStatement(random, own) : random.pickFrom(random.pickFrom([own, all]).statements);
};

// The changes among the statements, and what their mutations take from.
const pickChanges = (source, statements) =>
{
  const changes = statements.filter((statement) => changePattern.test(statement));

  return { statements: changes, ...narrowMutationSource(source, changes) };
};

// The judgements of the statements one after the other over one schema, up to the first fault.
const judgeSequence = async (session, random, creations, sources) =>
{
  await setSchema(session, creations);
  const databases = await loadDatabases(session);
  const history = creations.map(decodeStatement);
  const judgements = [];

  while (judgements.length < STATEMENTS_PER_SEQUENCE)
  {
    const picked = pickStatement(random, await loadObjects(session, databases), sources);
    const statement = normalizeLineEnds(joinLinesBehindSemicolon(picked));

    if (!changePattern.test(statement))
    {
      continue;
    }

    session.restartSteps(...history);
    const { verdict, lines } = await judgeChange(session, databases, statement);
    history.push(decodeStatement(statement));
    judgements.push({ verdict: verdict, text: [...history, ...lines].join('\n') });

    if (verdict === 'fault')
    {
      break;
    }
  }

  return judgements;
};

const checkSequences = async (bench, { random }) =>
{
  const session = await openSchemaSession(bench);
  const corpus = await askForSchemaCorpus(session);
  const everyStatement = corpus.flatMap(({ creations, statements }) => [...creations, ...statements]);
  const source = createMutationSource(everyStatement);
  const all = pickChanges(source, everyStatement);
  const groups = corpus
    .map(({ creations, statements }) => ({ creations: creations, own: pickChanges(source, statements) }))
    .filter(({ own }) => own.statements.length > 0);
  const judgements = [];

  for (let i = 0; i < SEQUENCE_COUNT; i += 1)
  {
    const { creations, own } = random.pickFrom(groups);
    judgements.push(...(await judgeSequence(session, random, creations, { own: own, all: all })));
  }

  expectSameVerdicts(judgements, MOST_OTHER_FAULTS);
  const takenCount = pickTexts(judgements, 'taken').length;
  assert.ok(takenCount >= FEWEST_TAKEN * judgements.length, `only ${takenCount} of ${judgements.length} are carried out`);
};

// The module refuses each statement, since something else has the name of one of its own tables. Those it made or renamed
// by then have to be as before again.
const checkModuleRefusals = async (bench) =>
{
  const session = await openSchemaSession(bench);
  const judgements = [];

  for (const { creations, statement } of moduleRefusals)
  {
    session.restartSteps(...creations);
    await setSchema(session, creations.map(encodeStatement));
    const { verdict, lines } = await judgeChange(session, await loadDatabases(session), encodeStatement(statement));
    judgements.push({ verdict: verdict, text: [...creations, statement, ...lines].join('\n') });
  }

  expectSameVerdicts(judgements, 0);
  assert.equal(pickTexts(judgements, 'refused').length, moduleRefusals.length, 'the statements that the module refuses');
};

export const changeCases = [
  { name: 'changes: what is in the way of the tables of a module', run: checkModuleRefusals },
  ...createSeedCases(
    `changes: ${SEQUENCE_COUNT} schemas under ${STATEMENTS_PER_SEQUENCE} changes each`,
    [0, 1],
    checkSequences,
  ),
];
