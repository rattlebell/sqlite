import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { writeSubquery } from './expressions.mjs';
import { buildJoin } from './joins.mjs';
import { pickTable } from './scopes.mjs';
import { innerQueriesOver, writeQuery } from './statements.mjs';

// Queries made from a seed that read json_each and json_tree, alone, beside each other, beside the tables of
// tables.mjs, and in the queries within them. The texts hold the values that conditions.mjs asks for.

const shownColumns = ['key', 'value', 'type', 'atom', 'id', 'parent', 'fullkey', 'path'];

const documents = [
  '[0,1,2,3,4]', '[1,1,"a","A","b",null,1.5,true]', '{"a":1,"b":[2,3,{"c":null}],"1x":"a"}', '[[1,2],[3,[4]],[]]',
  '["integer","text","é","abc"]', '{"a":{"a":{"a":0}}}', '[]', 'null', '5', '"a"',
];

const paths = ["'$'", "'$[1]'", "'$.b'", "'$.a'", "'$.nope'", 'NULL'];

const writeDocument = (random) => `'${random.pickFrom(documents)}'`;

// A text over a value that a source in front, a row around, or a query gives. Not every value holds one of JSON, so a
// few of these fail.
const writeGivenDocument = (random, value) =>
{
  return random.pickFrom([
    `json_array(${value}, 1)`,
    `json_quote(${value})`,
    `json_object('a', ${value}, 'b', 2)`,
    `CASE WHEN json_valid(${value}) THEN ${value} END`,
    value,
  ]);
};

const writeArguments = (random, { earlier, encoding, statement, writeInnerQuery }) =>
{
  const columns = earlier.flatMap(({ scope }) => scope.columns);
  const scope = { columns: columns, encoding: encoding, statement: statement, writeInnerQuery: writeInnerQuery };
  const given = [
    ...(columns.length === 0 ? [] : [() => random.pickFrom(columns)]),
    ...(writeInnerQuery === null ? [] : [() => writeSubquery(random, scope)]),
  ];
  const document = given.length > 0 && isPicked(random, 2)
    ? writeGivenDocument(random, random.pickFrom(given)())
    : writeDocument(random);

  return `${document}${maybe(random, 4, () => `, ${random.pickFrom(paths)}`)}`;
};

// A call as a source of scopes.mjs. Without arguments it has rows only where a condition gives its text.
const buildCall = (random, { alias, writeInnerQuery = null, ...source }) =>
{
  const { earlier, encoding, statement } = source;
  const name = random.pickFrom(['json_each', 'json_tree']);
  const isBare = isPicked(random, 12);
  const written = isBare
    ? name
    : `${name}(${writeArguments(random, { ...source, writeInnerQuery: writeInnerQuery })})`;
  const qualify = (columns) => columns.map((column) => `${alias}.${column}`);
  // Of a text that is computed sqlite3 can give another value for json, as the README of the package says.
  const hiddenColumns = earlier.length === 0 && writeInnerQuery === null ? ['json', 'root'] : ['root'];

  return {
    names: shownColumns,
    written: `${written} AS ${alias}`,
    scope: {
      table: alias,
      columns: qualify(shownColumns),
      searched: qualify([...shownColumns, ...hiddenColumns, 'rowid']),
      indexes: [],
      filters: [],
      encoding: encoding,
      statement: statement,
      writeInnerQuery: writeInnerQuery,
    },
  };
};

const pickSource = (random, { tables, ...source }) =>
{
  return isPicked(random, 3) ? pickTable(random, { ...source, tables: tables }) : buildCall(random, source);
};

const buildQueryOverCall = (random, { tables }, encoding) =>
{
  const { written, scope } = buildCall(random, {
    alias: 's1',
    earlier: [],
    encoding: encoding,
    statement: { hasFault: false },
    writeInnerQuery: isPicked(random, 3) ? innerQueriesOver(tables, pickSource) : null,
  });

  return encodeStatement(writeQuery(random, scope, ` FROM ${written}`));
};

const queryKinds = repeatByWeight([
  [1, buildQueryOverCall],
  [2, (random, database, encoding) => buildJoin(random, database, encoding, pickSource)],
]);

// A query over the tables of buildJoinedTables and over calls.
export const buildVirtualQuery = (random, database, encoding) =>
{
  return random.pickFrom(queryKinds)(random, database, encoding);
};
