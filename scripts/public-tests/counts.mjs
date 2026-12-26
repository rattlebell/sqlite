// Counts by a name, such as a reason, each in a Map in which no name has the count 0.

export const addCount = (counts, name, count) =>
{
  if (count > 0)
  {
    counts.set(name, (counts.get(name) ?? 0) + count);
  }
};

// The sum for each name of pairs of a name and a count, in the order in which the names come up.
export const sumCounts = (entries) =>
{
  const counts = new Map();

  for (const [name, count] of entries)
  {
    addCount(counts, name, count);
  }

  return counts;
};
