// What a random statement can name of the tables of tables.mjs, for one table, or for several that each have an alias.

// The scope of expressions.mjs, with what the trees of the table are ordered by, the names of its indexes, and the
// filters of those.
export const buildScope = (table, encoding) =>
{
  return {
    table: table.name,
    columns: table.columns.map((column) => column.name),
    keys: table.keys,
    searched: [...table.keys, ...table.indexes.flatMap((index) => index.values)],
    indexes: table.indexes.map((index) => index.name),
    filters: table.indexes.flatMap((index) => (index.filter === null ? [] : [index.filter])),
    encoding: encoding,
    statement: { hasFault: false },
  };
};

// The table as a statement reads it, at times with the index that it asks for.
export const writeSource = (random, { table, indexes }) =>
{
  const hints = [' NOT INDEXED', ...indexes.map((name) => ` INDEXED BY ${name}`)];

  return `${table}${random.pickBelow(8) === 0 ? random.pickFrom(hints) : ''}`;
};

const names = /"[^"]*"|'[^']*'|\w+/gu;

// The expression of an index with the alias in front of each column in it.
const qualify = (expression, alias, columns) =>
{
  return expression.replaceAll(names, (name) => (columns.includes(name) ? `${alias}.${name}` : name));
};

// A table under an alias: { names, written, scope }, where names holds its columns, written is how a statement reads
// it, and scope has the alias in front of each name. statement is what the sources of one statement share.
export const buildSource = (random, { table, alias, encoding, statement }) =>
{
  const scope = buildScope(table, encoding);
  const known = [...scope.columns, ...scope.keys];
  const qualifyAll = (expressions) => expressions.map((expression) => qualify(expression, alias, known));

  return {
    names: scope.columns,
    written: writeSource(random, { table: `${table.name} AS ${alias}`, indexes: scope.indexes }),
    scope: {
      ...scope,
      table: alias,
      columns: qualifyAll(scope.columns),
      keys: qualifyAll(scope.keys),
      searched: qualifyAll(scope.searched),
      filters: qualifyAll(scope.filters),
      statement: statement,
    },
  };
};

export const mergeScopes = (random, scopes) =>
{
  const merge = (part) => scopes.flatMap((scope) => scope[part]);

  return {
    ...scopes[0],
    table: random.pickFrom(scopes).table,
    columns: merge('columns'),
    keys: merge('keys'),
    searched: merge('searched'),
    filters: merge('filters'),
  };
};
