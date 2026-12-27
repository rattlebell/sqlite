// A plan is a list of the rows of EXPLAIN QUERY PLAN, each { id, parent, detail }.

const numberPattern = /\b(SUBQUERY |subquery-|join-)(\d+)/gu;

// The plan where each query behind an IN that has its lines a second time is said to be used again. SQLite writes one
// that reads the row at hand from a copy each time, so the queries that it makes for the windows there have new numbers.
export const withReusedSets = (plan) =>
{
  const seenNumbers = new Set();
  const leftOut = new Set();

  return plan.flatMap((line) =>
  {
    const { id, parent, detail } = line;
    const number = /^(?:CORRELATED )?LIST SUBQUERY (\d+)$/u.exec(detail)?.[1];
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

const listLinesBelow = (plan, place) =>
{
  const ids = new Set([plan[place].id]);
  const end = plan.findIndex(({ id, parent }, i) => i > place && !(ids.has(parent) && ids.add(id)));

  return plan.slice(place + 1, end < 0 ? plan.length : end);
};

const hasSameShape = (lines, others) =>
{
  const write = (listed) => listed.map(({ detail }) => detail.replaceAll(numberPattern, '$1')).join('\n');

  return write(lines) === write(others);
};

// The plan where a query for a value that has its lines a second time has the numbers of the first time there. SQLite
// writes the first operand of a BETWEEN and of a CASE from a copy each time too.
export const withFirstNumbers = (plan) =>
{
  const firstPlaces = new Map();
  const numbered = [...plan];

  for (const [place, { detail }] of plan.entries())
  {
    const number = /^(?:CORRELATED )?SCALAR SUBQUERY (\d+)$/u.exec(detail)?.[1];
    const firstPlace = firstPlaces.get(number) ?? place;
    const lines = listLinesBelow(numbered, place);
    const firstLines = listLinesBelow(numbered, firstPlace);

    if (number !== undefined && hasSameShape(lines, firstLines))
    {
      firstPlaces.set(number, firstPlace);
      numbered.splice(place + 1, lines.length, ...lines.map((line, i) => ({ ...line, detail: firstLines[i].detail })));
    }
  }

  return numbered;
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
