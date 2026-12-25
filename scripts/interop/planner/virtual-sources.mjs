import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { buildJoin } from './joins.mjs';
import { buildSource } from './scopes.mjs';
import { writeQuery } from './statements.mjs';

// Queries made from a seed that read json_each and json_tree, alone, beside each other, and beside the tables of
// tables.mjs. The texts hold the values that conditions.mjs asks for.

const shownColumns = ['key', 'value', 'type', 'atom', 'id', 'parent', 'fullkey', 'path'];

const documents = [
  '[0,1,2,3,4]', '[1,1,"a","A","b",null,1.5,true]', '{"a":1,"b":[2,3,{"c":null}],"1x":"a"}', '[[1,2],[3,[4]],[]]',
  '["integer","text","é","abc"]', '{"a":{"a":{"a":0}}}', '[]', 'null', '5', '"a"',
];

const paths = ["'$'", "'$[1]'", "'$.b'", "'$.a'", "'$.nope'", 'NULL'];

const writeDocument = (random) => `'${random.pickFrom(documents)}'`;

// A text that a source in front gives. Not every column holds one of JSON, so a few of these fail.
const writeGivenDocument = (random, earlier) =>
{
  const { scope } = random.pickFrom(earlier);
  const write = random.pickFrom([
    (value) => `json_array(${value}, 1)`,
    (value) => `json_quote(${value})`,
    (value) => `json_object('a', ${value}, 'b', 2)`,
    (value) => `CASE WHEN json_valid(${value}) THEN ${value} END`,
    (value) => value,
  ]);

  return write(random.pickFrom(scope.columns));
};

const writeArguments = (random, earlier) =>
{
  const isGiven = earlier.length > 0 && isPicked(random, 2);
  const document = isGiven ? writeGivenDocument(random, earlier) : writeDocument(random);

  return `${document}${maybe(random, 4, () => `, ${random.pickFrom(paths)}`)}`;
};

// A call as a source of scopes.mjs. Without arguments it has rows only where a condition gives its text.
const buildCall = (random, { alias, earlier, encoding, statement }) =>
{
  const name = random.pickFrom(['json_each', 'json_tree']);
  const written = isPicked(random, 12) ? name : `${name}(${writeArguments(random, earlier)})`;
  const qualify = (columns) => columns.map((column) => `${alias}.${column}`);
  // Behind other sources sqlite3 can give another value for json, as the README of the package says.
  const hiddenColumns = earlier.length === 0 ? ['json', 'root'] : ['root'];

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
    },
  };
};

const pickSource = (random, { tables, ...source }) =>
{
  return isPicked(random, 3)
    ? buildSource(random, { ...source, table: random.pickFrom(tables) })
    : buildCall(random, source);
};

const buildQueryOverCall = (random, database, encoding) =>
{
  const { written, scope } =
    buildCall(random, { alias: 's1', earlier: [], encoding: encoding, statement: { hasFault: false } });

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
