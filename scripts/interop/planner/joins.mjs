import { repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { writeCondition, writeSearched, writeSearchTerm } from './conditions.mjs';
import { buildSource, mergeScopes } from './scopes.mjs';
import { writeQuery } from './statements.mjs';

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

  return ` ON ${Array.from({ length: count }, () => random.pickFrom(terms)(random, joined, before)).join(' AND ')}`;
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

// A source over one of the tables. It gets what buildJoin gives a pickSource.
export const pickTable = (random, { tables, ...source }) =>
{
  return buildSource(random, { ...source, table: random.pickFrom(tables) });
};

// A query over two or more of the tables, or over one of them several times. pickSource gets the random numbers and
// { tables, alias, earlier, encoding, statement }, where earlier holds the sources in front, and gives a source.
export const buildJoin = (random, { tables, sourceCount }, encoding, pickSource = pickTable) =>
{
  const shared = { tables: tables, encoding: encoding, statement: { hasFault: false } };
  const sources = [];

  for (let i = 2 + random.pickBelow(sourceCount - 1); i > 0; i -= 1)
  {
    sources.push(pickSource(random, { ...shared, alias: `s${sources.length + 1}`, earlier: [...sources] }));
  }

  const [first, ...others] = sources;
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
