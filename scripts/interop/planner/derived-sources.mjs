import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { writeCondition } from './conditions.mjs';
import { writeExpression, writeLiteral } from './expressions.mjs';
import { buildJoin, buildQueryOver, joinSources } from './joins.mjs';
import { buildSource, nameSource } from './scopes.mjs';
import { innerQueriesOver, operators, writeCompoundOrder, writeQuery, writeValues } from './statements.mjs';
import { buildJoinedTables } from './tables.mjs';
import { withoutLongTexts } from './windows.mjs';

// Queries made from a seed that read other queries behind FROM: over a table, over a join, over another such query, or
// over a list of rows, and a join in parentheses, which SQLite takes for such a query too. Among the tables that they
// read can be views and common tables, each as { name, columns, isQuery: true } in the place of a table of tables.mjs.
// One that reads itself has isRecursion: true too.

const resultNames = ['a', 'b', 'c d', 'x', 'y'];

const quote = (name) => (/^\w+$/u.test(name) ? name : `"${name}"`);

// How many queries stand in each other behind one FROM.
const MOST_LEVELS = 2;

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

// The column of a recursion that counts its steps.
const STEP_COLUMN = 'step';

// The table once behind the FROM of a query of its own, alone or beside a table: { scope, written, step, mostSteps },
// where step is the column that counts. Fewer steps are enough where each row can meet many.
const joinOwnTable = (random, inner, table, pickSource) =>
{
  const place = random.pickFrom([0, 0, 1]);
  const nameOwn = (source) => nameSource({ ...source, written: table.name, names: table.columns });
  const pickBeside = (_, source) =>
    (source.earlier.length === place ? nameOwn(source) : pickSource(random, source));

  return isPicked(random, 3)
    ? { ...nameOwn(inner), step: `${inner.alias}.${STEP_COLUMN}`, mostSteps: 5 }
    : {
      ...joinSources(random, { ...inner, sourceCount: 2 }, pickBeside),
      step: `${inner.alias}${place + 1}.${STEP_COLUMN}`,
      mostSteps: 2,
    };
};

// As writeDefinition, for a common table that reads itself. The condition on its first column ends it, whatever else
// its queries hold. That condition also makes an inner join of one whose rows sqlite3 loses, of which the README of
// sqlite_planner tells under "A common table on the right side of an outer join".
const writeRecursion = (random, { around = [], ...source }, name, pickSource) =>
{
  const names = pickNames(random);
  const table = { name: name, columns: [STEP_COLUMN, ...names], isQuery: true, isRecursion: true };
  const inner = { ...source, alias: `${source.alias}_`, around: around, earlier: [] };

  // Few conditions beside those that are needed, since most of them leave no row to go on from.
  const writeOver = ({ scope, written }, first, conditions) =>
  {
    const read = { ...scope, columns: [...scope.columns, ...around] };
    const values = [first, ...names.map(() => writeExpression(random, read, 2))];
    const others = isPicked(random, 4) ? [writeCondition(random, { scope: read })] : [];
    const all = [...conditions, ...others];
    const where = all.length === 0 ? '' : ` WHERE ${all.join(' AND ')}`;

    return { distinct: maybe(random, 6, () => 'DISTINCT '), values: values, rest: ` FROM ${written}${where}` };
  };
  const writeRow = () =>
    ({ distinct: '', values: ['0', ...names.map(() => writeLiteral(random, inner))], rest: '' });
  const pickSetup = () =>
    (isPicked(random, 2) ? writeRow() : writeOver(pickSource(random, inner), `${random.pickBelow(2)}`, []));
  const pickStep = () =>
  {
    const { step, mostSteps, ...joined } = joinOwnTable(random, inner, table, pickSource);

    return writeOver(joined, `${step} + 1`, [`${step} < ${1 + random.pickBelow(mostSteps)}`]);
  };
  const writeSelect = ({ distinct, values, rest }) => `SELECT ${distinct}${values.join(', ')}${rest}`;

  // The ORDER BY knows the names of the first query alone.
  const first = pickSetup();
  const named = { ...first, values: first.values.map((value, i) => `${value} AS ${table.columns[i]}`) };
  const operator = random.pickFrom(['UNION', 'UNION ALL']);
  const setup = Array.from(
    { length: random.pickBelow(3) },
    () => ` ${random.pickFrom(operators)} ${writeSelect(pickSetup())}`,
  );
  const steps = Array.from(
    { length: random.pickFrom([1, 1, 1, 2]) },
    () => ` ${operator} ${writeSelect(pickStep())}`,
  );
  const scope = { statement: source.statement };
  const order = maybe(random, 2, () => writeCompoundOrder(random, scope, table.columns));
  // The rows of two recursions that meet would be millions.
  const limit = source.tables.some((other) => other.isRecursion)
    ? ` LIMIT ${random.pickFrom(rowLimits)}`
    : maybe(random, 2, () => ` LIMIT ${random.pickFrom([...rowLimits, '-1', '-1 OFFSET 3'])}`);

  return {
    table: table,
    head: isPicked(random, 2) ? `${name}(${table.columns.join(', ')})` : name,
    query: `${writeSelect(named)}${setup.join('')}${steps.join('')}${order}${limit}`,
  };
};

const rowLimits = ['0', '1', '5', '9', '20', '40', '7 OFFSET 2', '30 OFFSET 5'];

// All rows of a common table, alone, beside a table, or each with a value that another read of it gives.
const writePlainRead = (random, tables, { name }) =>
{
  const other = random.pickFrom(tables);

  return random.pickFrom([
    `SELECT * FROM ${name}`,
    `SELECT * FROM ${name} ORDER BY 1 DESC, 2`,
    `SELECT s1.*, s2.${other.columns[0]} FROM ${name} AS s1 JOIN ${other.name} AS s2`,
    `SELECT s1.* FROM ${other.name} AS s2 LEFT JOIN ${name} AS s1 WHERE s1.${STEP_COLUMN} >= 0`,
    `SELECT *, (SELECT count(*) FROM ${name} AS s2 WHERE s2.${STEP_COLUMN} <= s1.${STEP_COLUMN}) FROM ${name} AS s1`,
    `SELECT * FROM ${other.name} WHERE ${other.columns[0]} NOT IN (SELECT ${STEP_COLUMN} FROM ${name})`,
  ]);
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
    const isRecursive = source.statement.takesRecursions && !isPicked(random, 4);
    const write = isRecursive ? writeRecursion : writeDefinition;
    const { table, head, query } = write(random, { ...source, tables: known }, `${source.alias}c${i}`, pickSource);
    definitions.push(`${head} AS${random.pickFrom(hints)} (${query})`);
    known = [...known, table, table, table];
  }

  return { written: definitions.length === 0 ? '' : `WITH ${definitions.join(', ')} `, tables: known };
};

const buildQuery = (random, source, pickSource) =>
{
  const names = pickNames(random);
  const share = source.statement.takesRecursions ? 3 : 8;
  const { written, tables } = writeCommonTables(random, source, isPicked(random, share) ? 1 : 0, pickSource);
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
  const canRead = () => (source.statement.takesRecursions ? !isPicked(random, 4) : isPicked(random, 2));
  const isRead = levels === 0 || canRead();

  return isRead
    ? pickRead(random, { ...source, tables: tables })
    : random.pickFrom(derivedKinds)(random, { ...source, tables: tables }, pickSourceBelow(levels - 1));
};

// A source as pickTable of scopes.mjs gives it: one of the tables, or a query over them.
export const pickSource = pickSourceBelow(MOST_LEVELS);

const buildQueryOverQuery = (random, database, encoding, statement) =>
{
  return buildQueryOver(random, database, encoding, {
    pickSource: pickSource,
    statement: statement,
    buildRead: (source) => random.pickFrom(derivedKinds)(random, source, pickSourceBelow(MOST_LEVELS - 1)),
  });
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

// As many common tables as wanted in front of a statement over the tables, as writeCommonTables gives them.
export const writeNamedTables = (random, known, encoding, { statement, count }) =>
{
  return writeCommonTables(random, {
    tables: known,
    alias: '',
    encoding: encoding,
    statement: statement,
    writeInnerQuery: isPicked(random, 4) ? innerQueriesOver(known, pickSource) : null,
  }, count, pickSourceBelow(1));
};

const buildNamedQueryWith = (traits) => (random, database, encoding) =>
{
  const statement = { hasFault: !isPicked(random, 4), ...traits };
  const fewest = traits.takesRecursions ? 1 : 0;
  const count = fewest + random.pickBelow(4 - fewest);
  const { written, tables } =
    writeNamedTables(random, database.tables, encoding, { statement: statement, count: count });

  const recursion = tables.findLast((table) => table.isRecursion);

  // The other queries leave a row in one case of six.
  if (recursion !== undefined && isPicked(random, 2))
  {
    return encodeStatement(`${written}${writePlainRead(random, database.tables, recursion)}`);
  }

  return encodeStatement(written) +
    random.pickFrom(queryKinds)(random, { ...database, tables: tables }, encoding, statement);
};

// The database of buildJoinedTables with views among its tables.
export const buildViewedTables = buildViewsWith({});

// A statement of buildDerivedQuery that also reads the views, and common tables in front of it.
export const buildNamedQuery = buildNamedQueryWith({});

// The same, where no statement gets a fault on purpose.
export const buildNamedQueryWithoutFault = buildNamedQueryWith({ hasFault: true });

// The same, where many of the queries at every place are compounds.
const compounds = { takesCompounds: true };
export const buildCompoundViews = buildViewsWith(compounds);
export const buildCompoundQuery = buildNamedQueryWith(compounds);

// The same, where many of the queries at every place have calls over windows, some compounds among them.
const windows = { takesWindows: true };
export const buildWindowViews = buildViewsWith(windows);
export const buildWindowQuery = withoutLongTexts((random, database, encoding) =>
  buildNamedQueryWith({ ...windows, takesCompounds: isPicked(random, 4) })(random, database, encoding));

// The same, where most common tables read themselves. A view that fails takes each statement over it along, and most
// leave few rows to go on from, so only every third database has any.
const recursions = { takesRecursions: true };
export const buildRecursiveViews = (random, encoding) =>
  (isPicked(random, 3) ? buildViewsWith(recursions) : buildJoinedTables)(random, encoding);
export const buildRecursiveQuery = buildNamedQueryWith(recursions);
