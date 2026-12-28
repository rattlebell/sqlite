import { isPicked, maybe, repeatByWeight } from '../random.mjs';
import { encodeStatement } from '../syntax/questions.mjs';
import { oneArgumentNames, twoArgumentNames, writeArgument } from './aggregates.mjs';
import { writeCondition } from './conditions.mjs';
import { takeFault, withoutFault, writeDirection } from './expressions.mjs';
import { buildScope, writeWithoutCollatedOrder } from './scopes.mjs';
import { buildNumbers } from './sql-parts.mjs';

// Calls of functions over windows: every frame and every exclusion there is, and calls made from a seed over a scope as
// statements.mjs builds it.

export const frameUnits = ['ROWS', 'RANGE', 'GROUPS'];
export const exclusions =
  [' EXCLUDE NO OTHERS', '', ' EXCLUDE CURRENT ROW', ' EXCLUDE GROUP', ' EXCLUDE TIES'];

// Where a frame can begin or end, in the order in which the places stand in a partition. A frame that ends at an earlier
// place than it begins is a fault.
const places = ['UNBOUNDED PRECEDING', 'PRECEDING', 'CURRENT ROW', 'FOLLOWING', 'UNBOUNDED FOLLOWING'];
const isDistant = (place) => place === 'PRECEDING' || place === 'FOLLOWING';

const pairs = places.flatMap((start, i) => places.slice(i).map((end) => ({ start: start, end: end })))
  .filter(({ start, end }) => start !== 'UNBOUNDED FOLLOWING' && end !== 'UNBOUNDED PRECEDING');

// Each frame of a unit without its exclusion, with every pair of these distances where both ends have one.
export const listFrames = (unit, distances) =>
{
  const write = (place) => (isDistant(place) ? distances.map((distance) => `${distance} ${place}`) : [place]);

  return pairs.flatMap(({ start, end }) =>
    write(start).flatMap((first) => write(end).map((last) => `${unit} BETWEEN ${first} AND ${last}`)));
};

// Whether sqlite3 passes over rows of the frame where FILTER left out others: over one that counts rows, begins behind
// its row, and has no EXCLUDE. min and max alone are right there. Its answer stands beside the right one in
// cases/planner/windows.mjs.
export const losesFilteredRows = (frame) => /^ROWS BETWEEN .+ FOLLOWING AND (?!.*EXCLUDE)/u.test(frame);

const rangeDistances = ['0', '1', '2', '3', '1.5', "'1'", '1e3'];
const rowDistances = ['0', '1', '2', '3', '5', '1 + 1', "'2'"];
const faultyDistances = ['-1', 'NULL', "'x'", '1.25'];

// RANGE takes a distance over one term of ORDER BY alone, and GROUPS needs one.
const writeFrame = (random, scope, orderCount) =>
{
  const unit = random.pickFrom(orderCount === 0 ? ['ROWS', 'RANGE'] : frameUnits);
  const canBeDistant = unit !== 'RANGE' || orderCount === 1;
  const distances = unit === 'RANGE' ? rangeDistances : rowDistances;
  const writePlace = (place) =>
  {
    const isFaulty = isDistant(place) && takeFault(random, scope, 60);

    return isDistant(place) ? `${random.pickFrom(isFaulty ? faultyDistances : distances)} ${place}` : place;
  };
  const { start, end } =
    random.pickFrom(canBeDistant ? pairs : pairs.filter((pair) => !Object.values(pair).some(isDistant)));
  const isShort = start !== 'FOLLOWING' && isPicked(random, 4);
  const bounds = isShort ? writePlace(start) : `BETWEEN ${writePlace(start)} AND ${writePlace(end)}`;

  return `${unit} ${bounds}${maybe(random, 2, () => random.pickFrom(exclusions))}`;
};

// A window can stand in several places.
const writeTerm = (random, scope) => writeArgument(random, withoutFault(scope));

const writePartition = (random, scope) =>
  maybe(random, 2, () =>
  {
    const terms = Array.from({ length: random.pickFrom([1, 1, 2]) }, () => writeTerm(random, scope));

    return `PARTITION BY ${terms.join(', ')}`;
  });

const writeOrder = (random, scope, count) =>
{
  const terms = Array.from({ length: count }, () => `${writeTerm(random, scope)}${writeDirection(random)}`);

  return count === 0 ? '' : `ORDER BY ${terms.join(', ')}`;
};

const pickOrderCount = (random) => random.pickFrom([0, 1, 1, 1, 1, 2]);

const joinParts = (parts) => `(${parts.filter((part) => part !== '').join(' ')})`;

// A window with what it can add to one with a name, { name, orderCount }, with how many terms order that already: its
// text and its frame, which can be empty.
const writeWindow = (random, scope, base) =>
{
  const canOrder = base === null || base.orderCount === 0;
  const added = canOrder ? pickOrderCount(random) : 0;
  const orderCount = added + (base?.orderCount ?? 0);
  const start = base === null ? writePartition(random, scope) : base.name;
  const frame = isPicked(random, 4) ? '' : writeFrame(random, scope, orderCount);

  return { text: joinParts([start, writeOrder(random, scope, added), frame]), frame: frame };
};

// Up to two windows with names for a WINDOW clause, neither of which has a frame, since only such ones can be extended:
// [{ name, orderCount, definition }]. As within an ON, sqlite3 loses rows there by a COLLATE behind a compound.
const writeNamedWindows = (random, scope) =>
{
  const count = random.pickFrom([0, 0, 1, 2]);

  return writeWithoutCollatedOrder(scope.statement, () => Array.from({ length: count }, (_, i) =>
  {
    const orderCount = pickOrderCount(random);
    const parts = [writePartition(random, scope), writeOrder(random, scope, orderCount)];

    return { name: `w${i + 1}`, orderCount: orderCount, definition: joinParts(parts) };
  }));
};

const writeOver = (random, scope, named) =>
{
  const base = named.length === 0 ? null : random.pickFrom([null, ...named]);
  const isAlone = base !== null && isPicked(random, 2);

  return isAlone ? { text: base.name, frame: '' } : writeWindow(random, scope, base);
};

const plainCalls = ['row_number()', 'rank()', 'dense_rank()', 'percent_rank()', 'cume_dist()'];
const valueNames = ['first_value', 'last_value', 'lag', 'lead'];

const writeWindowFunction = (random, scope) =>
{
  const value = () => writeTerm(random, scope);

  const call = random.pickFrom([
    () => random.pickFrom(plainCalls),
    () => `ntile(${random.pickFrom(['1', '2', '3', '7'])})`,
    () => `${random.pickFrom(valueNames)}(${value()})`,
    () => `nth_value(${value()}, ${random.pickFrom(['1', '2', '3', "'2'"])})`,
    () => `${random.pickFrom(['lag', 'lead'])}(${value()}, ${random.pickFrom(['0', '1', '2', '-1', value()])})`,
    () => `${random.pickFrom(['lag', 'lead'])}(${value()}, ${random.pickFrom(['1', '3'])}, ${value()})`,
  ])();

  return { call: call, filter: '' };
};

const writeAggregateCall = (random, scope) =>
{
  const filter = maybe(random, 5, () => ` FILTER (WHERE ${writeCondition(random, { scope: withoutFault(scope) })})`);
  const value = () => writeTerm(random, scope);
  const call = random.pickFrom(repeatByWeight([
    [1, () => 'count(*)'],
    [1, () => `${random.pickFrom(twoArgumentNames)}(${value()}, ${value()})`],
    [5, () => `${random.pickFrom(oneArgumentNames)}(${value()})`],
  ]))();

  return { call: call, filter: filter };
};

const writeOverWindow = ({ call, filter }, { text, frame }) =>
{
  const isFilterLeftOut = losesFilteredRows(frame) && !/^(?:min|max)\(/u.test(call);

  return `${call}${isFilterLeftOut ? '' : filter} OVER ${text}`;
};

// One to four calls over windows, some of which can run together, and the clause that names windows for them:
// { calls, clause }, where clause can be empty.
export const writeWindows = (random, scope) =>
{
  const named = writeNamedWindows(random, scope);
  const windows = Array.from({ length: random.pickFrom([1, 1, 2, 3]) }, () => writeOver(random, scope, named));
  const calls = Array.from({ length: 1 + random.pickBelow(4) }, () =>
  {
    const write = random.pickFrom([writeWindowFunction, writeAggregateCall, writeAggregateCall]);

    return writeOverWindow(write(random, scope), random.pickFrom(windows));
  });
  const definitions = named.map(({ name, definition }) => `${name} AS ${definition}`);

  return { calls: calls, clause: named.length === 0 ? '' : ` WINDOW ${definitions.join(', ')}` };
};

const MOST_CHARACTERS = 30000;

// The same as build, which makes a statement from a seed, but for those that are too long. A call that stands in
// several places takes its queries to each, so one statement in thousands has a million characters, with which sqlite3
// is busy for seconds.
export const withoutLongTexts = (build) => (...asked) =>
{
  const statement = build(...asked);

  return statement.length > MOST_CHARACTERS ? withoutLongTexts(build)(...asked) : statement;
};

const buildValue = (random) =>
  random.pickFrom([
    () => `i % ${random.pickFrom([2, 7, 50, 700])}`,
    () => `i * 7919 % ${random.pickFrom([10, 1009])}`,
    () => `nullif(i % ${random.pickFrom([5, 90])}, 1)`,
    () => `char(65 + i % ${random.pickFrom([3, 26])}) || i % 4`,
    () => `i % ${random.pickFrom([9, 400])} / 4.0`,
  ])();

// A table with hundreds of rows, some of whose columns part them into a few partitions, and some into many.
export const buildTableOfManyRows = (random) =>
{
  const names = ['b', 'c', 'd'];
  const rowCount = random.pickFrom([200, 400, 800]);
  const values = names.map(() => buildValue(random));
  const index = maybe(random, 2, () => `CREATE INDEX i ON t(${random.pickFrom(names)}, ${random.pickFrom(['a', 'd'])})`);

  return {
    name: 't',
    columns: ['a', ...names].map((name) => ({ name: name })),
    keys: ['a'],
    indexes: [],
    hasSamples: false,
    // A frame that is computed anew for each row takes the longer the more there are.
    mostCalls: rowCount > 400 ? 1 : 4,
    setup: [
      `CREATE TABLE t(a INTEGER PRIMARY KEY, ${names.join(', ')})`,
      ...(index === '' ? [] : [index]),
      `${buildNumbers(rowCount)} INSERT INTO t SELECT i, ${values.join(', ')} FROM n`,
    ],
    analysis: [],
  };
};

// Calls over windows of such a table.
export const buildQueryOfManyRows = (random, table, encoding) =>
{
  const { calls, clause } = writeWindows(random, withoutFault(buildScope(table, encoding)));

  return encodeStatement(`SELECT a, ${calls.slice(0, table.mostCalls).join(', ')} FROM t${clause}`);
};
