import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { collations } from '../values.mjs';
import { writeAggregate } from './aggregates.mjs';
import { writeCondition, writeSearched } from './conditions.mjs';
import { takeFault, withoutFault, writeDirection, writeExpression, writeLiteral, writeRow } from './expressions.mjs';
import { buildScope, buildSource, pickTable, writeSource, writeWithoutCollatedOrder } from './scopes.mjs';
import { collate } from './tables.mjs';
import { writeWindows } from './windows.mjs';

// Statements made from a seed over a table of tables.mjs. A clause is a function that gets the random numbers and the
// query so far, and gives its text, or an empty one. A query is { scope, given, ordered, terms, results, windows,
// isGathered }: scope is that of the rows, given that of the results and of HAVING, ordered that of ORDER BY, terms are
// those of GROUP BY, and windows is the clause that names windows. A new clause is a function and its entry in clauses,
// a new kind of query one in queryKinds, a new kind of statement one in statementKinds. What changes a table stands in
// random-changes.mjs.

const MOST_RESULTS = 4;

// { expression, name }: name is an alias, if it has one. Every third one can come from an index alone.
const buildResult = (random, scope, place) =>
{
  const isSearched = random.pickBelow(3) === 0 && scope.columns.length > 0;
  const expression = isSearched ? writeSearched(random, scope) : writeExpression(random, scope);

  return { expression: expression, name: random.pickBelow(3) === 0 ? `r${place}` : null };
};

// As many as wanted, or as the random numbers say for null.
export const buildResults = (random, scope, count) =>
{
  if (count === null && scope.table !== null && random.pickBelow(6) === 0)
  {
    return [{ expression: random.pickFrom(['*', `${scope.table}.*`]), name: null }];
  }

  const length = count ?? 1 + random.pickBelow(MOST_RESULTS);

  return Array.from({ length: length }, (_, i) => buildResult(random, scope, i + 1));
};

export const writeFrom = (random, scope) =>
{
  return scope.table === null ? '' : ` FROM ${writeSource(random, scope)}`;
};

export const writeWhere = (random, query) =>
{
  return maybe(random, 2, () => ` WHERE ${writeCondition(random, query)}`);
};

// A term as it is, or by the number or the name of a result that is the same.
const writeGroupTerm = (random, term, results) =>
{
  const place = results.findIndex((result) => result.expression === term);

  if (place < 0)
  {
    return term;
  }

  return random.pickFrom([term, `${place + 1}`, results[place].name ?? term]);
};

const writeGroupBy = (random, { terms, results }) =>
{
  const written = terms.map((term) => writeGroupTerm(random, term, results));

  return terms.length === 0 ? '' : ` GROUP BY ${written.join(', ')}`;
};

const writeHaving = (random, { isGathered, given }) =>
{
  return isGathered ? maybe(random, 3, () => ` HAVING ${writeCondition(random, { scope: given })}`) : '';
};

const writeOrderTerm = (random, { ordered: scope, results }) =>
{
  const names = results.flatMap((result) => (result.name === null ? [] : [result.name]));
  const term = random.pickFrom([
    () => writeExpression(random, scope, 1 + random.pickBelow(2)),
    () => `${1 + random.pickBelow(results.length)}`,
    ...(names.length > 0 ? [() => random.pickFrom(names)] : []),
    ...(scope.columns.length > 0 ? Array.from({ length: 4 }, () => () => writeSearched(random, scope)) : []),
  ])();
  const collation = random.pickBelow(3) === 0 ? collate(random) : '';

  return `${takeFault(random, scope, 30) ? '99' : term}${collation}${writeDirection(random)}`;
};

const writeOrderBy = (random, query) =>
{
  return maybe(random, 2, () =>
  {
    const terms = Array.from({ length: 1 + random.pickBelow(3) }, () => writeOrderTerm(random, query));

    return ` ORDER BY ${terms.join(', ')}`;
  });
};

const writeCount = (random, scope) =>
{
  if (takeFault(random, scope, 20))
  {
    return 'a';
  }

  // A count that is no whole number is a fault too.
  if (takeFault(random, scope, 8))
  {
    return random.pickFrom([() => random.pickFrom(["'x'", 'NULL', '1.5']), () => writeLiteral(random, scope)])();
  }

  return random.pickFrom([
    () => `${random.pickBelow(6)}`,
    () => `${random.pickBelow(6)}`,
    () => random.pickFrom(['-1', '0', '1 + 1', '2.0', "'3'", '9223372036854775807']),
  ])();
};

const writeLimit = (random, { scope, isDistinctRow }) =>
{
  return maybe(random, 2, () =>
  {
    const count = writeCount(random, scope);
    const offset = writeCount(random, scope);
    // Where OFFSET leaves no row of a distinct row of values, sqlite3 can keep some of another one, as the README of
    // sqlite_planner says.
    const limits = isDistinctRow ? [count] : [count, `${count} OFFSET ${offset}`, `${offset}, ${count}`];

    return ` LIMIT ${random.pickFrom(limits)}`;
  });
};

// Those of each query of a compound, which has one ORDER BY and one LIMIT for all.
const clauses = [writeWhere, writeGroupBy, writeHaving, (random, { windows }) => windows];

// The scope behind rows that are gathered, where a call stands as one more column. A few calls and terms are enough,
// so that one stands in several places of the query.
const gatherScope = (random, scope, terms) =>
{
  const calls = Array.from({ length: 1 + random.pickBelow(3) }, () => writeAggregate(random, withoutFault(scope)));

  return { ...scope, columns: [...scope.columns, ...terms, ...calls], searched: [...terms, ...calls], calls: calls };
};

const buildPlainQuery = (random, scope, resultCount) =>
{
  const results = buildResults(random, scope, resultCount);

  return { scope: scope, given: scope, terms: [], results: results, isGathered: false };
};

// The call that is always there makes the query one over all rows. Alone it can be read off one end of an index.
const buildQueryOverAllRows = (random, scope, resultCount) =>
{
  const given = gatherScope(random, scope, []);
  const call = { expression: random.pickFrom(given.calls), name: null };
  const isAlone = resultCount === null ? random.pickBelow(2) === 0 : resultCount === 1;
  const others = isAlone ? [] : buildResults(random, given, resultCount === null ? null : resultCount - 1);

  return { scope: scope, given: given, terms: [], results: [call, ...others], isGathered: true };
};

// The parentheses let it stand within any other expression.
const writeGroupKey = (random, scope) =>
{
  const isSearched = scope.columns.length > 0 && random.pickBelow(4) > 0;
  const key = isSearched ? writeSearched(random, scope) : writeExpression(random, scope, 1 + random.pickBelow(2));

  return / /u.test(key) ? `(${key})` : key;
};

const buildQueryOverGroups = (random, scope, resultCount) =>
{
  const count = random.pickFrom([1, 1, 2, 2, 3]);
  const terms = Array.from({ length: count }, () => writeGroupKey(random, withoutFault(scope)));
  const given = gatherScope(random, scope, terms);
  const results = buildResults(random, given, resultCount);

  return { scope: scope, given: given, terms: terms, results: results, isGathered: true };
};

// The kinds of queries with how often each is taken.
const queryKinds = repeatByWeight([
  [5, buildPlainQuery],
  [2, buildQueryOverAllRows],
  [3, buildQueryOverGroups],
]);

// In a query with windows sqlite3 takes a whole number that a term of GROUP BY has come to for the place of a result once
// more, as the README of sqlite_planner says. It answers a test for NULL, an empty list, and AND itself where it can.
const isWholeNumber = (term) =>
{
  return /^[\s(+-]*(?:(?:un)?likely\([\s(+-]*)?(?:0x[\da-f]+|\d+)[\s)]*(?:COLLATE \w+[\s)]*)*$/iu.test(term) ||
    /\b(?:IS|AND|ISNULL|NOTNULL|NOT NULL)\b|\bIN \(\)/u.test(term);
};

const isStar = ({ expression }) => expression === '*' || expression.endsWith('.*');

// The same query with calls over windows in some of its results and in its ORDER BY. No query stands beside such a call
// in one expression, since it could read the call as a value of the row around it, where the call would belong to that
// query itself. A query over all rows keeps the call that makes it one, since HAVING needs it outside of any window.
const addWindows = (random, query) =>
{
  const { given, results, terms, isGathered } = query;
  const isKept = (result, place) => isStar(result) || (place === 0 && isGathered && terms.length === 0);
  const { calls, clause } = writeWindows(random, given);
  const ordered = {
    ...given, columns: [...given.columns, ...calls, ...calls], searched: [...given.searched, ...calls],
    writeInnerQuery: null,
  };
  const write = () => (isPicked(random, 3) ? writeExpression(random, ordered, 2) : random.pickFrom(calls));
  const windowed = results.map((result, place) =>
    (isKept(result, place) || isPicked(random, 3) ? result : { ...result, expression: write() }));

  const grouped = terms.map((term) => (isWholeNumber(term) ? `abs(${term})` : term));

  return { ...query, ordered: ordered, terms: grouped, results: windowed, windows: clause };
};

export const writeResult = ({ expression, name }) =>
{
  return name === null ? expression : `${expression} AS ${name}`;
};

const writeQueryWith = (writers) => (random, { scope, from }, resultNames, resultCount) =>
{
  const plain = random.pickFrom(queryKinds)(random, scope, resultCount);
  const hasWindows = scope.statement.takesWindows && isPicked(random, 2);
  const built = hasWindows ? addWindows(random, plain) : { ...plain, ordered: plain.given, windows: '' };
  const named = built.results.map((result, i) => ({ ...result, name: resultNames?.[i] ?? result.name }));
  const query = { ...built, results: named };
  const distinct = maybe(random, 4, () => 'DISTINCT ');
  const results = named.map(writeResult).join(', ');
  const isDistinctRow = distinct !== '' && resultCount > 1;
  const written = writers.map((write) => write(random, { ...query, isDistinctRow: isDistinctRow })).join('');

  return `SELECT ${distinct}${results}${from}${written}`;
};

const writeWholeQuery = writeQueryWith([...clauses, writeOrderBy, writeLimit]);
const writeQueryOfCompound = writeQueryWith(clauses);

export const operators = repeatByWeight([[5, 'UNION ALL'], [4, 'UNION'], [2, 'EXCEPT'], [2, 'INTERSECT']]);

// A term orders by a column of the results, by its number or by the name that it has in the first query. A COLLATE is
// left out within an ON and behind WINDOW, where sqlite3 loses rows by it.
export const writeCompoundOrder = (random, scope, names) =>
{
  const writeTerm = () =>
  {
    const place = random.pickBelow(names.length);
    const term = names[place] !== null && isPicked(random, 2) ? names[place] : `${place + 1}`;
    const collation = isPicked(random, 4) && !scope.statement.losesCollatedRows ? collate(random) : '';

    return `${takeFault(random, scope, 30) ? '99' : term}${collation}${writeDirection(random)}`;
  };

  return ` ORDER BY ${Array.from({ length: 1 + random.pickBelow(3) }, writeTerm).join(', ')}`;
};

// Queries with operators between them: over the source, over others that pickOther gives, over none, and rows of
// VALUES, behind which SQL has neither an ORDER BY nor a LIMIT. Behind IN no rows of several values end it, since
// sqlite3 then searches by some of the values alone, and loses rows.
const writeCompound = (random, { pickOther, isInExpression, ...source }, names) =>
{
  const { scope } = source;
  const writeOver = (read, resultNames = null) => writeQueryOfCompound(random, read, resultNames, names.length);
  const writeRows = () => writeValues(random, { ...scope, writeInnerQuery: null }, names.length);
  const writeNext = (isLast) => random.pickFrom([
    isLast && isInExpression && names.length > 1 ? () => writeOver(source) : writeRows,
    () => writeOver({ scope: withoutTable(scope), from: '' }),
    () => writeOver(source),
    ...Array.from({ length: 4 }, () => () => writeOver(pickOther())),
  ])();
  const isUniform = isPicked(random, 2);
  const only = random.pickFrom(operators);
  const isNamed = names.some((name) => name !== null);
  let written = !isNamed && isPicked(random, 8) ? writeRows() : writeOver(source, names);
  let endsWithRows = false;

  for (let i = random.pickFrom([1, 1, 1, 2, 2, 3, 5]); i > 0; i -= 1)
  {
    const next = writeNext(i === 1);
    endsWithRows = next.startsWith('VALUES');
    written = `${written} ${isUniform ? only : random.pickFrom(operators)} ${next}`;
  }

  if (endsWithRows)
  {
    return written;
  }

  const order = maybe(random, 2, () => writeCompoundOrder(random, scope, names));

  return `${written}${order}${writeLimit(random, { scope: scope })}`;
};

// A query over what from holds, whose columns are those of the scope, with as many results as wanted. resultNames gives
// each result its name, and how many there are. Where the statement takes compounds, some queries are one, with others
// over { scope, from } of pickOther. isInExpression tells whether it stands there.
export const writeQuery = (random, scope, from, options = {}) =>
{
  const { resultNames = null, resultCount = resultNames?.length ?? null, isInExpression = false } = options;
  const source = { scope: scope, from: from };

  if (scope.statement.takesCompounds && isPicked(random, 3))
  {
    const names = resultNames ?? Array.from({ length: resultCount ?? 1 + random.pickBelow(3) }, () => null);
    const { pickOther = () => source } = options;

    return writeCompound(random, { ...source, pickOther: pickOther, isInExpression: isInExpression }, names);
  }

  return writeWholeQuery(random, source, resultNames, resultCount);
};

const writeSelect = (random, scope) =>
{
  return writeQuery(random, scope, writeFrom(random, scope));
};

export const withoutTable = (scope) =>
{
  return { ...scope, table: null, columns: [], searched: [], filters: [] };
};

// How many queries stand in each other below a statement.
const MOST_LEVELS = 2;

// The writeInnerQuery of a scope whose queries are over a source of pickSource each, which is as pickTable of
// scopes.mjs. Half of the queries also read a few columns of the rows around them, whose names have an alias in front.
export const innerQueriesOver = (tables, pickSource = pickTable, levels = MOST_LEVELS) =>
{
  const writeInnerQuery = levels === 1 ? null : innerQueriesOver(tables, pickSource, levels - 1);

  const write = (random, outer, resultCount, { canBeRows = false } = {}) =>
  {
    const isCorrelated = outer.columns.length > 0 && random.pickBelow(2) === 0;
    const read = Array.from({ length: isCorrelated ? 1 + random.pickBelow(3) : 0 }, () =>
      random.pickFrom(outer.columns));

    // Rows of VALUES, which SQLite numbers and copies as it does queries.
    if (outer.statement.takesCompounds && canBeRows && resultCount === 1 && isPicked(random, 4))
    {
      const rows = writeValues(random, { ...outer, writeInnerQuery: null }, resultCount);

      return isCorrelated ? rows.replace('VALUES ', `VALUES (${random.pickFrom(read)}), `) : rows;
    }

    if (random.pickBelow(10) === 0)
    {
      const scope = { ...withoutTable(outer), columns: read, writeInnerQuery: writeInnerQuery };

      return writeQuery(random, scope, '', { resultCount: resultCount, isInExpression: true });
    }

    // sqlite3 never plans a query whose value a constant decides without it, as in 0 AND (SELECT …), so it takes an
    // INDEXED BY in it that does not serve, for which the package refuses the statement.
    const { encoding, statement } = outer;
    const inner = { encoding: encoding, statement: statement, writeInnerQuery: writeInnerQuery, canNameIndex: false };
    const around = read.length === 0 ? [] : [{ scope: { columns: read } }];
    const source = { ...inner, tables: tables, alias: `q${levels}`, earlier: around, around: read };
    const pick = () =>
    {
      const { scope, written } = pickSource(random, source);

      return { scope: { ...scope, columns: [...scope.columns, ...read] }, from: ` FROM ${written}` };
    };
    const first = pick();

    return writeQuery(random, first.scope, first.from, {
      resultCount: resultCount, pickOther: pick, isInExpression: true,
    });
  };

  // What is written here can come to stand behind WINDOW, as a term that the query is grouped by.
  return (random, outer, ...wanted) => (outer.statement.takesWindows
    ? writeWithoutCollatedOrder(outer.statement, () => write(random, outer, ...wanted))
    : write(random, outer, ...wanted));
};

// The table under an alias, by which the queries within the statement can tell it from their own.
const writeSelectWithQueries = (random, { encoding, statement }, table) =>
{
  const inner = { encoding: encoding, statement: statement, writeInnerQuery: innerQueriesOver([table]) };
  const { scope, written } = buildSource(random, { ...inner, table: table, alias: 's1' });

  return random.pickBelow(8) === 0
    ? writeSelect(random, withoutTable(scope))
    : writeQuery(random, scope, ` FROM ${written}`);
};

// A constant without a collation, and by its || without the affinity of a CAST. No row with an IS is constant for
// SQLite, since a TRUE behind it could still be the name of a column.
const writeConstant = (random, scope) =>
{
  const value = writeExpression(random, scope, 2).replaceAll(/ COLLATE \w+/gu, '');

  return `(${/ IS /u.test(value) ? writeLiteral(random, scope) : value}) || ''`;
};

// A row is constant, or it has a COLLATE, by which it counts as one that is not. Rows of both kinds are a compound.
// Left out is a fault with rows behind it, since SQLite can find it before it has read them. sqlite3MultiValues in
// insert.c.
export const writeValues = (random, scope, columnCount) =>
{
  const inner = withoutTable(scope);
  const kinds = [
    () => writeConstant(random, inner),
    () => `(${writeExpression(random, inner, 2)}) COLLATE ${random.pickFrom(collations)}`,
  ];
  const taken = isPicked(random, 3) ? kinds : [random.pickFrom(kinds)];
  const rows = Array.from({ length: 1 + random.pickBelow(4) }, () => writeRow(columnCount, random.pickFrom(taken)));

  return `VALUES ${(scope.statement.hasFault ? rows.slice(0, 1) : rows).join(', ')}`;
};

// The kinds of statements with how often each is taken. Each gets the random numbers, the scope, and the table.
const statementKinds = [
  [8, writeSelect],
  [5, writeSelectWithQueries],
  [1, (random, scope) => writeSelect(random, withoutTable(scope))],
  [1, (random, scope) => writeValues(random, scope, 1 + random.pickBelow(3))],
];

const weightedKinds = repeatByWeight(statementKinds);

// A statement over the table, with one character for each of its bytes.
export const buildStatement = (random, table, encoding) =>
{
  return encodeStatement(random.pickFrom(weightedKinds)(random, buildScope(table, encoding), table));
};
