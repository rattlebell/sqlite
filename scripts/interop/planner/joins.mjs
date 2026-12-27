import { isPicked, repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { writeCondition, writeSearched, writeSearchTerm } from './conditions.mjs';
import { mergeScopes, pickTable } from './scopes.mjs';
import { innerQueriesOver, writeQuery } from './statements.mjs';

// Queries made from a seed over several tables of tables.mjs, each a source of scopes.mjs. A new form of an ON is a
// function that gets the random numbers, the scope of the source it joins, and that of the sources before it, and its
// entry in terms.

const writeLink = (random, joined, before) =>
{
  return writeSearchTerm(random, joined, () => writeSearched(random, before));
};

// A condition over the joined source with the values of all of them.
const writeSearch = (random, joined, before) =>
{
  return writeCondition(random, { scope: { ...joined, columns: [...joined.columns, ...before.columns] } });
};

const terms = repeatByWeight([
  [11, writeLink],
  [2, writeSearch],
  // It says nothing of the joined source.
  [1, (random, joined, before) => writeCondition(random, { scope: before })],
  [1, (random) => random.pickFrom(['1', '0', 'NULL', '?'])],
]);

const writeOn = (random, joined, before) =>
{
  const count = random.pickFrom([1, 1, 1, 2, 2, 3]);
  const { statement } = joined;
  const { isInOn = false } = statement;
  // What is written in between looks at it.
  statement.isInOn = true;
  const conditions = Array.from({ length: count }, () => random.pickFrom(terms)(random, joined, before));
  statement.isInOn = isInOn;

  return ` ON ${conditions.join(' AND ')}`;
};

const joinWords = [
  ...[', ', ' JOIN ', ' JOIN ', ' JOIN ', ' INNER JOIN ', ' CROSS JOIN '],
  ...[' LEFT JOIN ', ' LEFT JOIN ', ' LEFT JOIN ', ' LEFT JOIN ', ' LEFT OUTER JOIN '],
  ...[' RIGHT JOIN ', ' RIGHT JOIN ', ' RIGHT OUTER JOIN ', ' FULL JOIN ', ' FULL OUTER JOIN '],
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

// Two to sourceCount sources as one of scopes.mjs, each under the alias with its number. pickSource is as pickTable of
// scopes.mjs, and shared what it gets for each.
export const joinSources = (random, { sourceCount, alias, ...shared }, pickSource) =>
{
  const sources = [];

  for (let i = 2 + random.pickBelow(sourceCount - 1); i > 0; i -= 1)
  {
    sources.push(pickSource(random, { ...shared, alias: `${alias}${sources.length + 1}`, earlier: [...sources] }));
  }

  return sources.reduce((before, source) => ({
    names: [...before.names, ...source.names],
    written: `${before.written}${joinSource(random, source, before)}`,
    scope: mergeScopes(random, [before.scope, source.scope]),
  }));
};

// A query over what buildRead makes of the source that it gets, which is as for pickTable of scopes.mjs. pickSource
// gives the queries within it theirs, and statement is as in a scope.
export const buildQueryOver = (
  random,
  { tables },
  encoding,
  { buildRead, pickSource = pickTable, statement = { hasFault: false } },
) =>
{
  const { scope, written } = buildRead({
    tables: tables,
    alias: 's',
    earlier: [],
    encoding: encoding,
    statement: statement,
    writeInnerQuery: isPicked(random, 3) ? innerQueriesOver(tables, pickSource) : null,
  });

  return encodeStatement(writeQuery(random, scope, ` FROM ${written}`));
};

// A query over two or more of the tables, or over one of them several times.
export const buildJoin = (random, database, encoding, { pickSource = pickTable, statement } = {}) =>
{
  const { sourceCount } = database;

  return buildQueryOver(random, database, encoding, {
    pickSource: pickSource,
    statement: statement,
    buildRead: (source) => joinSources(random, { ...source, sourceCount: sourceCount }, pickSource),
  });
};
