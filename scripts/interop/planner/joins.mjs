import { repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { writeCondition, writeSearched } from './conditions.mjs';
import { writeRow } from './expressions.mjs';
import { buildScope, writeQuery, writeSource } from './statements.mjs';

// Queries made from a seed over several tables of tables.mjs. A source is { alias, scope }, where scope is that of
// statements.mjs with the alias in front of each name. A new form of an ON is a function that gets the random numbers,
// the scope of the source it joins, and that of the sources before it, and its entry in constraints.

const names = /"[^"]*"|'[^']*'|\w+/gu;

// The expression of an index with the alias in front of each column in it.
const qualify = (expression, alias, columns) =>
{
  return expression.replaceAll(names, (name) => (columns.includes(name) ? `${alias}.${name}` : name));
};

const buildSource = (random, { tables, encoding, statement }, place) =>
{
  const table = random.pickFrom(tables);
  const scope = buildScope(table, encoding);
  const alias = `s${place}`;
  const known = [...scope.columns, ...scope.keys];
  const qualifyAll = (expressions) => expressions.map((expression) => qualify(expression, alias, known));

  return {
    alias: alias,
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

const mergeScopes = (random, scopes) =>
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

const linkOperators = ['=', '=', '=', '=', '=', '=', 'IS', '<', '>=', '<>'];

const writeLink = (random, joined, before) =>
{
  const sides = [writeSearched(random, joined), writeSearched(random, before)];

  return `${sides[0]} ${random.pickFrom(linkOperators)} ${sides[1]}`;
};

const writeRowLink = (random, joined, before) =>
{
  const count = 2 + random.pickBelow(2);
  const row = writeRow(count, () => writeSearched(random, joined));

  return `${row} ${random.pickFrom(['=', '=', '>', '<='])} ${writeRow(count, () => writeSearched(random, before))}`;
};

const writeListLink = (random, joined, before) =>
{
  const values = Array.from({ length: 1 + random.pickBelow(3) }, () =>
    random.pickFrom([() => writeSearched(random, before), () => `${random.pickBelow(5)}`])());

  return `${writeSearched(random, joined)} IN (${values.join(', ')})`;
};

// A condition over the joined source with the values of all of them.
const writeSearch = (random, joined, before) =>
{
  return writeCondition(random, { scope: { ...joined, columns: [...joined.columns, ...before.columns] } });
};

const terms = repeatByWeight([
  [8, writeLink],
  [1, (random, joined, before) => writeLink(random, before, joined)],
  [1, writeRowLink],
  [1, writeListLink],
  [2, writeSearch],
  // It says nothing of the joined source.
  [1, (random, joined, before) => writeCondition(random, { scope: before })],
  [1, (random) => random.pickFrom(['1', '0', 'NULL', '?'])],
]);

const writeOn = (random, joined, before) =>
{
  const count = random.pickFrom([1, 1, 1, 2, 2, 3]);

  return ` ON ${Array.from({ length: count }, () => random.pickFrom(terms)(random, joined, before)).join(' AND ')}`;
};

const joinWords = [
  ...[', ', ' JOIN ', ' JOIN ', ' JOIN ', ' INNER JOIN ', ' CROSS JOIN '],
  ...[' LEFT JOIN ', ' LEFT JOIN ', ' LEFT JOIN ', ' LEFT JOIN ', ' LEFT OUTER JOIN '],
];

// The source behind the ones before it: { sql, names }, with the columns that it shares with them by USING or NATURAL.
const joinSource = (random, source, before) =>
{
  const word = random.pickFrom(joinWords);
  const shared = source.names.filter((name) => before.names.includes(name));
  const kind = random.pickBelow(16);

  if (kind === 0 && word !== ', ')
  {
    return ` NATURAL${word}${source.written}`;
  }

  if (kind === 1 && shared.length > 0)
  {
    const some = shared.filter(() => random.pickBelow(2) === 0);

    return `${word}${source.written} USING (${(some.length === 0 ? shared : some).join(', ')})`;
  }

  return `${word}${source.written}${kind === 2 ? '' : writeOn(random, source.scope, before.scope)}`;
};

// A query over two or more of the tables, or over one of them several times.
export const buildJoin = (random, { tables, sourceCount }, encoding) =>
{
  const parts = { tables: tables, encoding: encoding, statement: { hasFault: false } };
  const count = 2 + random.pickBelow(sourceCount - 1);
  const [first, ...others] = Array.from({ length: count }, (_, i) => buildSource(random, parts, i + 1));
  let from = ` FROM ${first.written}`;
  let before = { names: first.names, scope: first.scope };

  for (const source of others)
  {
    from += joinSource(random, source, before);
    before = {
      names: [...before.names, ...source.names],
      scope: mergeScopes(random, [before.scope, source.scope]),
    };
  }

  return encodeStatement(writeQuery(random, before.scope, from));
};
