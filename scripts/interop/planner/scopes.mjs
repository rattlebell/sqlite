// What a random statement can name of the tables of tables.mjs, for one table, or for several that each have an alias.

// The scope of expressions.mjs, with what the trees of the table are ordered by, the names of its indexes, and the
// filters of those.
export const buildScope = (table, encoding) =>
{
  return {
    table: table.name,
    columns: table.columns.map((column) => column.name),
    searched: [...table.keys, ...table.indexes.flatMap((index) => index.values)],
    indexes: table.indexes.map((index) => index.name),
    filters: table.indexes.flatMap((index) => (index.filter === null ? [] : [index.filter])),
    encoding: encoding,
    statement: { hasFault: false },
    hasSamples: table.hasSamples,
    writeInnerQuery: null,
  };
};

// The table as a statement reads it, at times with the index that it asks for.
export const writeSource = (random, { table, indexes }) =>
{
  const hints = [' NOT INDEXED', ...indexes.map((name) => ` INDEXED BY ${name}`)];

  return `${table}${random.pickBelow(8) === 0 ? random.pickFrom(hints) : ''}`;
};

const words = /"[^"]*"|'[^']*'|\w+/gu;

// The expression of an index with the alias in front of each column in it.
const qualify = (expression, alias, columns) =>
{
  return expression.replaceAll(words, (name) => (columns.includes(name) ? `${alias}.${name}` : name));
};

// A table under an alias: { names, written, scope }, where names holds its columns, written is how a statement reads
// it, and scope has the alias in front of each name. statement is what the sources of one statement share, and
// writeInnerQuery what gives them their queries, if they have any. canNameIndex is false where nobody may ask for an
// index.
export const buildSource = (
  random,
  { table, alias, encoding, statement, writeInnerQuery = null, canNameIndex = true },
) =>
{
  const scope = buildScope(table, encoding);
  const indexes = canNameIndex ? scope.indexes : [];
  const known = [...scope.columns, ...table.keys];
  const qualifyAll = (expressions) => expressions.map((expression) => qualify(expression, alias, known));

  return {
    names: scope.columns,
    written: writeSource(random, { table: `${table.name} AS ${alias}`, indexes: indexes }),
    scope: {
      ...scope,
      table: alias,
      columns: qualifyAll(scope.columns),
      searched: qualifyAll(scope.searched),
      filters: qualifyAll(scope.filters),
      statement: statement,
      writeInnerQuery: writeInnerQuery,
    },
  };
};

// What gives rows by a text of its own, such as a query or a call, as a source with these columns. keys are the names
// that a loop can search it by, which are all of its columns where an index over its rows is the only way.
export const nameSource = (
  { written, names, keys = names, alias, encoding, statement, writeInnerQuery = null },
) =>
{
  const qualifyAll = (columns) => columns.map((column) => `${alias}.${column}`);
  const table = {
    name: alias,
    columns: qualifyAll(names).map((column) => ({ name: column })),
    keys: qualifyAll(keys),
    indexes: [],
    hasSamples: false,
  };

  return {
    names: names,
    written: `${written} AS ${alias}`,
    scope: { ...buildScope(table, encoding), statement: statement, writeInnerQuery: writeInnerQuery },
  };
};

// A source of a query over one of these tables. Whoever has others gives a function of the same form, whose source also
// holds earlier, a list of { scope } for the sources and the rows around that its text can name.
export const pickTable = (random, { tables, ...source }) =>
{
  return buildSource(random, { ...source, table: random.pickFrom(tables) });
};

// What write gives for a place where no compound of the statement is ordered by a COLLATE, since sqlite3 loses rows by it
// there. What is written in between looks at the statement.
export const writeWithoutCollatedOrder = (statement, write) =>
{
  const { losesCollatedRows = false } = statement;
  statement.losesCollatedRows = true;
  const written = write();
  statement.losesCollatedRows = losesCollatedRows;

  return written;
};

export const mergeScopes = (random, scopes) =>
{
  const merge = (part) => scopes.flatMap((scope) => scope[part]);

  return {
    ...scopes[0],
    table: random.pickFrom(scopes).table,
    columns: merge('columns'),
    searched: merge('searched'),
    filters: merge('filters'),
    hasSamples: scopes.some((scope) => scope.hasSamples),
  };
};
