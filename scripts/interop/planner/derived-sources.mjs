import { isPicked, repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { buildJoin, joinSources } from './joins.mjs';
import { buildSource } from './scopes.mjs';
import { innerQueriesOver, writeQuery, writeValues } from './statements.mjs';
import { buildJoinedTables } from './tables.mjs';

// Queries made from a seed that read other queries behind FROM: over a table, over a join, over another such query, or
// over a list of rows, and a join in parentheses, which SQLite takes for such a query too. Among the tables that they
// read can be views and common tables, each as { name, columns, isQuery: true } in the place of a table of tables.mjs.

const resultNames = ['a', 'b', 'c d', 'x', 'y'];

const quote = (name) => (/^\w+$/u.test(name) ? name : `"${name}"`);

// How many queries stand in each other behind one FROM.
const MOST_LEVELS = 2;

// What gives rows by a query, as a source of scopes.mjs with these columns. A loop can search it by an index over its
// rows alone, so each column is one that a condition asks for.
const nameSource = ({ written, names, alias, encoding, statement, writeInnerQuery = null }) =>
{
  const columns = names.map((name) => `${alias}.${name}`);

  return {
    names: names,
    written: `${written} AS ${alias}`,
    scope: {
      table: alias,
      columns: columns,
      searched: columns,
      indexes: [],
      filters: [],
      encoding: encoding,
      statement: statement,
      writeInnerQuery: writeInnerQuery,
    },
  };
};

const buildRows = (random, source) =>
{
  const count = 1 + random.pickBelow(3);
  const names = Array.from({ length: count }, (_, i) => `column${i + 1}`);
  const { encoding, statement } = source;
  const scope = { encoding: encoding, statement: statement, writeInnerQuery: null };

  return nameSource({ ...source, written: `(${writeValues(random, scope, count)})`, names: names });
};

const pickNames = (random) =>
{
  const start = random.pickBelow(resultNames.length);
  const names = [...resultNames.slice(start), ...resultNames.slice(0, start)].slice(0, 1 + random.pickBelow(3));

  return names.map(quote);
};

// A query with a result for each of the names. It can read what the rows around the statement hold, but nothing of what
// stands beside it.
const writeQueryOver = (random, { around = [], ...source }, pickSource, names) =>
{
  const inner = { ...source, alias: `${source.alias}_`, around: around, earlier: [] };
  const pick = () =>
  {
    const { scope, written } = isPicked(random, 5)
      ? joinSources(random, { ...inner, sourceCount: 2 }, pickSource)
      : pickSource(random, inner);

    return { scope: { ...scope, columns: [...scope.columns, ...around] }, from: ` FROM ${written}` };
  };
  const { scope, from } = pick();

  return writeQuery(random, scope, from, { resultNames: names, pickOther: pick });
};

// The query of a view or of a common table over a source, and that one as a table for the queries behind it. The names
// of the columns stand in front of the query at times, whose results then have others.
const writeDefinition = (random, source, name, pickSource) =>
{
  const names = pickNames(random);
  const isListed = isPicked(random, 4);
  const query = writeQueryOver(random, source, pickSource, isListed ? names.map(() => null) : names);
  const head = isListed ? `${name}(${names.join(', ')})` : name;

  return { table: { name: name, columns: names, isQuery: true }, head: head, query: query };
};

const hints = ['', '', '', '', ' MATERIALIZED', ' NOT MATERIALIZED'];

// As many common tables as wanted in front of a query, each of which can read those before it: { written, tables },
// where each stands among the tables three times.
const writeCommonTables = (random, { tables, ...source }, count, pickSource) =>
{
  const definitions = [];
  let known = tables;

  for (let i = 1; i <= count; i += 1)
  {
    const { table, head, query } =
      writeDefinition(random, { ...source, tables: known }, `${source.alias}c${i}`, pickSource);
    definitions.push(`${head} AS${random.pickFrom(hints)} (${query})`);
    known = [...known, table, table, table];
  }

  return { written: definitions.length === 0 ? '' : `WITH ${definitions.join(', ')} `, tables: known };
};

const buildQuery = (random, source, pickSource) =>
{
  const names = pickNames(random);
  const { written, tables } = writeCommonTables(random, source, isPicked(random, 8) ? 1 : 0, pickSource);
  const query = writeQueryOver(random, { ...source, tables: tables }, pickSource, names);

  return nameSource({ ...source, written: `(${written}${query})`, names: names });
};

// The sources in it keep their names.
const buildParentheses = (random, source, pickSource) =>
{
  const joined = joinSources(random, { ...source, sourceCount: 2 }, pickSource);

  return { ...joined, written: `(${joined.written})` };
};

const derivedKinds = repeatByWeight([
  [8, buildQuery],
  [1, buildParentheses],
  [1, buildRows],
]);

const pickRead = (random, { tables, ...source }) =>
{
  const table = random.pickFrom(tables);

  return table.isQuery
    ? nameSource({ ...source, written: table.name, names: table.columns })
    : buildSource(random, { ...source, table: table });
};

const pickSourceBelow = (levels) => (random, { tables, ...source }) =>
{
  const isRead = levels === 0 || isPicked(random, 2);

  return isRead
    ? pickRead(random, { ...source, tables: tables })
    : random.pickFrom(derivedKinds)(random, { ...source, tables: tables }, pickSourceBelow(levels - 1));
};

const pickSource = pickSourceBelow(MOST_LEVELS);

const buildQueryOverQuery = (random, { tables }, encoding, statement) =>
{
  const { written, scope } = random.pickFrom(derivedKinds)(random, {
    tables: tables,
    alias: 's1',
    earlier: [],
    encoding: encoding,
    statement: statement,
    writeInnerQuery: isPicked(random, 3) ? innerQueriesOver(tables, pickSource) : null,
  }, pickSourceBelow(MOST_LEVELS - 1));

  return encodeStatement(writeQuery(random, scope, ` FROM ${written}`));
};

const queryKinds = repeatByWeight([
  [1, buildQueryOverQuery],
  [1, (random, database, encoding, statement) =>
    buildJoin(random, database, encoding, { pickSource: pickSource, statement: statement })],
]);

// A query over the tables of buildJoinedTables and over queries of them. It has so many expressions that most would
// have a fault, so only every fourth one may have any.
export const buildDerivedQuery = (random, database, encoding) =>
{
  const statement = { hasFault: !isPicked(random, 4) };

  return random.pickFrom(queryKinds)(random, database, encoding, statement);
};

// One to three views over the tables, each of which can read those before it. A view takes no parameter, so a question
// mark, also one in a pattern, becomes another text. traits are those of its statement.
const buildViews = (random, tables, encoding, traits) =>
{
  const views = [];
  const setup = [];

  for (let i = 1 + random.pickBelow(3); i > 0; i -= 1)
  {
    const known = [...tables, ...views];
    const { table, head, query } = writeDefinition(random, {
      tables: known,
      alias: 'v',
      encoding: encoding,
      statement: { ...traits, hasFault: true, isInSchema: true },
      writeInnerQuery: isPicked(random, 4) ? innerQueriesOver(known, pickSource) : null,
    }, `v${views.length + 1}`, pickSourceBelow(1));
    views.push(table);
    setup.push(`CREATE VIEW ${head} AS ${query.replaceAll('?', 'NULL')}`);
  }

  return { views: views, setup: setup };
};

const buildViewsWith = (traits) => (random, encoding) =>
{
  const database = buildJoinedTables(random, encoding);
  const { views, setup } = buildViews(random, database.tables, encoding, traits);

  // Each view stands there twice, so that a statement reads one of them about as often as a table.
  return { ...database, tables: [...database.tables, ...views, ...views], setup: [...database.setup, ...setup] };
};

const buildNamedQueryWith = (traits) => (random, database, encoding) =>
{
  const statement = { ...traits, hasFault: !isPicked(random, 4) };
  const { written, tables } = writeCommonTables(random, {
    tables: database.tables,
    alias: '',
    encoding: encoding,
    statement: statement,
    writeInnerQuery: isPicked(random, 4) ? innerQueriesOver(database.tables, pickSource) : null,
  }, random.pickBelow(4), pickSourceBelow(1));

  return encodeStatement(written) +
    random.pickFrom(queryKinds)(random, { ...database, tables: tables }, encoding, statement);
};

// The database of buildJoinedTables with views among its tables.
export const buildViewedTables = buildViewsWith({});

// A statement of buildDerivedQuery that also reads the views, and common tables in front of it.
export const buildNamedQuery = buildNamedQueryWith({});

// The same, where many of the queries at every place are compounds.
const compounds = { takesCompounds: true };
export const buildCompoundViews = buildViewsWith(compounds);
export const buildCompoundQuery = buildNamedQueryWith(compounds);
