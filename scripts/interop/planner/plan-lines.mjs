// A plan is a list of the rows of EXPLAIN QUERY PLAN, each { id, parent, detail }.

const numberPattern = /\b(SUBQUERY |subquery-|join-)(\d+)/gu;

// The plan where each query behind an IN that has its lines a second time is said to be used again.
export const withReusedSets = (plan) =>
{
  const seenNumbers = new Set();
  const leftOut = new Set();

  return plan.flatMap((line) =>
  {
    const { id, parent, detail } = line;
    const number = /^LIST SUBQUERY (\d+)$/u.exec(detail)?.[1];
    const isSeen = seenNumbers.has(number);

    if (leftOut.has(parent) || isSeen)
    {
      const isWithin = leftOut.has(parent);
      leftOut.add(id);

      return isWithin ? [] : [{ ...line, detail: `REUSE ${detail}` }];
    }

    if (number !== undefined)
    {
      seenNumbers.add(number);
    }

    return [line];
  });
};

// The lines of a plan as a reader wants to see them, each indented below the one it belongs to. The numbers of the
// queries count how often SQLite made a query object, copies among them, so they are given anew by first appearance.
export const formatPlan = (plan) =>
{
  const depths = new Map([['0', 0]]);
  const numbers = new Map();

  return plan.map(({ id, parent, detail }) =>
  {
    const depth = depths.get(parent);

    if (depth === undefined)
    {
      throw new Error(`a line belongs to ${parent}, which does not stand before it: ${detail}`);
    }

    depths.set(id, depth + 1);
    const renumbered = detail.replaceAll(numberPattern, (_, name, number) =>
    {
      numbers.set(number, numbers.get(number) ?? numbers.size + 1);

      return `${name}${numbers.get(number)}`;
    });

    return `${'  '.repeat(depth)}${renumbered}`;
  });
};
