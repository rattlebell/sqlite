import { isPicked } from '../random.mjs';
import { columnTypes, constraintNames, listTokens, newNames, writeName, writeObject } from './writing.mjs';

// CREATE statements over the tables of a schema, as lists of tokens, whose texts then hold the names that ALTER TABLE
// changes in every place that can hold one.

const operators = ['=', '<', 'IS NOT', '+', '||', 'AND'];

const maybe = (random, tokens) =>
{
  return isPicked(random, 3) ? tokens : [];
};

const pickColumn = (random, table) =>
{
  return random.pickFrom(table.columns);
};

const nameConstraint = (random) =>
{
  return maybe(random, ['CONSTRAINT', random.pickFrom(constraintNames)]);
};

const writeValue = (random) =>
{
  return random.pickFrom(['1', "'x'", '"no such"', 'NULL', '-2.5', "'('"]);
};

// A column through the name its source has in the query, if it has one there.
const writeColumn = (random, table, qualifier) =>
{
  const name = writeName(random, pickColumn(random, table));

  return qualifier === null || random.pickBelow(2) === 0 ? [name] : [qualifier, '.', name];
};

const buildCondition = (random, table, qualifier) =>
{
  const column = writeColumn(random, table, qualifier);
  const other = random.pickBelow(2) === 0 ? writeColumn(random, table, qualifier) : [writeValue(random)];

  return random.pickFrom([
    [...column, random.pickFrom(operators), ...other],
    [...column, 'IN', '(', ...other, ',', '2', ')'],
    ['lower', '(', ...column, ')', 'IS NOT', ...other],
    ['CASE', ...column, 'WHEN', ...other, 'THEN', '1', 'END'],
    [...column, 'IS NOT', 'true'],
  ]);
};

const buildColumnConstraint = (random, table, objects) =>
{
  const parent = random.pickFrom(objects);

  return random.pickFrom([
    ['NOT NULL'],
    ['UNIQUE'],
    ['DEFAULT', random.pickFrom(['1', "'d'", '"d"', '( 1 + 2 )'])],
    ['COLLATE', 'nocase'],
    ['CHECK', '(', ...buildCondition(random, table, writeName(random, table.name)), ')'],
    ['REFERENCES', writeName(random, parent.name), '(', writeName(random, pickColumn(random, parent)), ')'],
    ['REFERENCES', writeName(random, table.name), '(', writeName(random, pickColumn(random, table)), ')'],
  ]);
};

const buildTableConstraint = (random, table, objects) =>
{
  const column = () => writeName(random, pickColumn(random, table));
  const parent = random.pickFrom([...objects, table]);

  return random.pickFrom([
    ['UNIQUE', '(', column(), 'COLLATE', 'nocase', ')'],
    ['PRIMARY KEY', '(', column(), 'DESC', ')'],
    ['PRIMARY KEY', '(', column(), ',', column(), ',', column(), ',', column(), ')'],
    ['CHECK', '(', ...buildCondition(random, table, writeName(random, table.name)), ')'],
    ['FOREIGN KEY', '(', column(), ')', 'REFERENCES', writeName(random, parent.name),
      ...maybe(random, ['ON DELETE CASCADE'])],
    ['FOREIGN KEY', '(', column(), ')', 'REFERENCES', writeName(random, parent.name), '(',
      writeName(random, pickColumn(random, parent)), ')'],
  ]);
};

const buildTable = (random, objects) =>
{
  const table = {
    name: random.pickFrom(['made', 'made 2', 'Made3']),
    columns: ['a', 'b', 'c d', 'e'].slice(0, 2 + random.pickBelow(3)),
  };
  const columns = table.columns.map((name) => [
    writeName(random, name),
    ...random.pickFrom(columnTypes),
    ...maybe(random, [...nameConstraint(random), ...buildColumnConstraint(random, table, objects)]),
    ...maybe(random, [...nameConstraint(random), ...buildColumnConstraint(random, table, objects)]),
  ]);
  const constraints = Array.from({ length: random.pickBelow(3) }, () => [
    ...nameConstraint(random),
    ...buildTableConstraint(random, table, objects),
  ]);
  const prefix = random.pickFrom([['CREATE', 'TABLE'], ['CREATE', 'TABLE'], ['CREATE', 'TEMP', 'TABLE']]);

  return [...prefix, writeName(random, table.name), '(', ...listTokens([...columns, ...constraints]), ')'];
};

const buildIndex = (random, objects) =>
{
  const table = random.pickFrom(objects);
  const term = () => random.pickFrom([
    [writeName(random, pickColumn(random, table)), ...maybe(random, ['COLLATE', 'rtrim']), ...maybe(random, ['DESC'])],
    ['(', ...buildCondition(random, table, null), ')'],
  ]);
  const filter = maybe(random, ['WHERE', ...buildCondition(random, table, writeName(random, table.name))]);

  return [
    'CREATE', ...maybe(random, ['UNIQUE']), 'INDEX', table.database, '.', random.pickFrom(newNames),
    'ON', writeName(random, table.name), '(', ...listTokens([term(), ...maybe(random, [term()])]), ')', ...filter,
  ];
};

const buildOneSource = (random, table, writeSource) =>
{
  const alias = random.pickFrom([null, 'x', '"y z"', writeName(random, table.name)]);
  const qualifier = alias ?? writeName(random, table.name);
  const column = () => writeColumn(random, table, qualifier);
  const results = random.pickFrom([
    ['*'],
    [qualifier, '.', '*'],
    [...column(), 'AS', 'r', ',', ...column()],
    ['count', '(', ...column(), ')', ',', ...column()],
  ]);

  return [
    'SELECT', ...results, 'FROM', ...writeSource(table), ...(alias === null ? [] : ['AS', alias]),
    ...maybe(random, ['WHERE', ...buildCondition(random, table, qualifier)]),
    ...maybe(random, ['GROUP BY', ...column()]),
    ...maybe(random, ['ORDER BY', ...column(), 'LIMIT', '1']),
  ];
};

const buildJoin = (random, tables, writeSource) =>
{
  const [left, right] = tables;
  const shared = left.columns.filter((name) => right.columns.includes(name));
  const leftColumn = writeName(random, pickColumn(random, left));
  const onCondition = ['ON', 'l', '.', leftColumn, '=', ...writeColumn(random, right, 'r')];
  const using = ['USING', '(', writeName(random, random.pickFrom([...shared, ...shared, pickColumn(random, left)])), ')'];
  const [natural, constraint] = random.pickFrom([[[], onCondition], [[], onCondition], [[], using], [['NATURAL'], []]]);
  const results = random.pickFrom([['*'], ['l', '.', '*'], ['l', '.', writeName(random, pickColumn(random, left))]]);

  return [
    'SELECT', ...results, 'FROM', ...writeSource(left), 'l',
    ...natural, 'JOIN', ...writeSource(right), 'r', ...constraint,
  ];
};

const buildNested = (random, tables, writeSource) =>
{
  const [outer, inner] = tables;
  const outerColumn = writeName(random, pickColumn(random, outer));
  const innerColumn = writeName(random, pickColumn(random, inner));
  const innerQuery = ['SELECT', innerColumn, 'FROM', ...writeSource(inner)];

  return random.pickFrom([
    ['SELECT', outerColumn, 'FROM', ...writeSource(outer), 'WHERE', outerColumn, 'IN', '(', ...innerQuery, ')'],
    ['SELECT', '(', ...innerQuery, 'AS', 'i', 'WHERE', 'i', '.', innerColumn, '=', 'o', '.', outerColumn, ')', 'FROM',
      ...writeSource(outer), 'o'],
    ['SELECT', outerColumn, 'FROM', ...writeSource(outer), 'UNION', ...innerQuery, 'ORDER BY', '1'],
    ['VALUES', '(', '1', ')', ',', '(', '(', ...innerQuery, ')', ')', 'UNION', 'SELECT', outerColumn, 'FROM',
      ...writeSource(outer), 'ORDER BY', outerColumn],
    ['SELECT', innerColumn, 'FROM', '(', ...innerQuery, ')'],
    ['SELECT', '*', 'FROM', ...writeSource(outer), 'JOIN', '(', ...writeSource(inner), 'JOIN', ...writeSource(outer),
      'AS', 'o', ')'],
    ['WITH', 'w', '(', 'k', ')', 'AS', '(', ...innerQuery, ')', 'SELECT', 'k', ',', outerColumn, 'FROM', 'w', ',',
      ...writeSource(outer)],
    ['WITH', 'w', 'AS', '(', ...innerQuery, ')', 'SELECT', outerColumn, 'FROM', ...writeSource(outer)],
    ['SELECT', 'sum', '(', outerColumn, ')', 'OVER', '(', 'PARTITION BY', outerColumn, ')', 'FROM', ...writeSource(outer)],
  ]);
};

const buildQuery = (random, objects, writeSource) =>
{
  const tables = [random.pickFrom(objects), random.pickFrom(objects)];

  return random.pickFrom([
    () => buildOneSource(random, tables[0], writeSource),
    () => buildJoin(random, tables, writeSource),
    () => buildNested(random, tables, writeSource),
  ])();
};

const buildView = (random, objects) =>
{
  const isTemporary = random.pickBelow(3) === 0;
  const { database } = random.pickFrom(objects);
  // Only a view of the temporary database may name a table of another one.
  const inReach = objects.filter((object) => isTemporary || object.database === database);
  const writeSource = (table) => (isTemporary ? writeObject(random, table) : [writeName(random, table.name)]);
  const place = isTemporary ? ['TEMP', 'VIEW'] : ['VIEW', database, '.'];

  return ['CREATE', ...place, random.pickFrom(newNames), 'AS', ...buildQuery(random, inReach, writeSource)];
};

const buildStep = (random, objects, row) =>
{
  const table = random.pickFrom(objects);
  const name = writeName(random, table.name);
  const column = writeName(random, pickColumn(random, table));
  const writeSource = (source) => [writeName(random, source.name)];
  const upsert = [
    'ON CONFLICT', 'DO UPDATE SET', column, '=', 'excluded', '.', column, 'WHERE', name, '.', column, '>', '1',
  ];

  return random.pickFrom([
    ['INSERT INTO', name, '(', column, ')', 'VALUES', '(', ...row, ')', ...maybe(random, upsert)],
    ['INSERT INTO', name, '(', column, ')', 'SELECT', ...row, 'FROM', ...writeSource(random.pickFrom(objects))],
    ['UPDATE', name, 'SET', column, '=', ...row, 'WHERE', ...buildCondition(random, table, name)],
    ['UPDATE', name, 'SET', '(', column, ')', '=', '(', ...row, ')',
      'FROM', ...writeSource(random.pickFrom(objects)), 'AS', 'other'],
    ['DELETE FROM', name, 'WHERE', ...buildCondition(random, table, name)],
    buildQuery(random, objects, writeSource),
  ]);
};

const buildTrigger = (random, objects) =>
{
  const table = random.pickFrom(objects);
  const isTemporary = random.pickBelow(3) === 0;
  const inReach = objects.filter((object) => isTemporary || object.database === table.database);
  const [event, rowName] = random.pickFrom([
    [['INSERT'], 'new'],
    [['DELETE'], 'old'],
    [['UPDATE'], 'old'],
    [['UPDATE OF', ...listTokens([[writeName(random, pickColumn(random, table))]])], 'NEW'],
  ]);
  const readRow = () => [rowName, '.', writeName(random, pickColumn(random, table))];
  const steps = Array.from({ length: 1 + random.pickBelow(2) }, () => [...buildStep(random, inReach, readRow()), ';']);

  return [
    'CREATE', ...(isTemporary ? ['TEMP', 'TRIGGER'] : ['TRIGGER', table.database, '.']), random.pickFrom(newNames),
    random.pickFrom(['BEFORE', 'AFTER']), ...event, 'ON',
    ...(isTemporary ? [table.database, '.'] : []), writeName(random, table.name),
    ...maybe(random, ['WHEN', ...readRow(), 'IS NOT', '3']), 'BEGIN', ...steps.flat(), 'END',
  ];
};

// The CREATE statement of a table, or of an index, a view, or a trigger over one of the tables, of which there has to be
// one.
export const buildCreation = (random, tables) =>
{
  return random.pickFrom([buildTable, buildIndex, buildView, buildView, buildTrigger, buildTrigger])(random, tables);
};
