import { maybe } from '../random.mjs';
import { writeCondition, writeSearched } from './conditions.mjs';
import { writeDirection, writeExpression } from './expressions.mjs';

// Calls of functions over rows, made from a seed over a scope as statements.mjs builds it.

export const oneArgumentNames = [
  ...['min', 'max', 'min', 'max', 'min', 'max', 'count', 'count', 'count', 'sum', 'sum', 'total', 'avg'],
  ...['group_concat', 'group_concat', 'json_group_array'],
];
export const twoArgumentNames = ['group_concat', 'string_agg', 'json_group_object'];

export const writeArgument = (random, scope) =>
{
  const isSearched = scope.columns.length > 0 && random.pickBelow(3) > 0;

  return isSearched ? writeSearched(random, scope) : writeExpression(random, scope, random.pickBelow(3));
};

// At times by the argument itself, which then need not be kept beside the term.
const writeOrder = (random, scope, argument) =>
{
  const terms = Array.from({ length: 1 + random.pickBelow(2) }, () => writeArgument(random, scope));
  const ordered = random.pickBelow(3) === 0 ? [argument] : terms;

  return ` ORDER BY ${ordered.map((term) => `${term}${writeDirection(random)}`).join(', ')}`;
};

const writeArguments = (random, scope) =>
{
  const kind = random.pickBelow(8);
  const first = writeArgument(random, scope);

  if (kind === 0)
  {
    return `count(${random.pickFrom(['', '*'])})`;
  }

  if (kind === 1)
  {
    const order = maybe(random, 4, () => writeOrder(random, scope, first));

    return `${random.pickFrom(twoArgumentNames)}(${first}, ${writeArgument(random, scope)}${order})`;
  }

  const distinct = maybe(random, 4, () => 'DISTINCT ');
  const order = maybe(random, 5, () => writeOrder(random, scope, first));

  return `${random.pickFrom(oneArgumentNames)}(${distinct}${first}${order})`;
};

export const writeAggregate = (random, scope) =>
{
  const filter = maybe(random, 6, () => ` FILTER (WHERE ${writeCondition(random, { scope: scope })})`);

  return `${writeArguments(random, scope)}${filter}`;
};
