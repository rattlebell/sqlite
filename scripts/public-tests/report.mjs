// What a run of the public tests prints.

const sumLeftOut = (leftOut) => Array.from(leftOut.values()).reduce((sum, count) => sum + count, 0);

export const formatOutcome = ({ name, passed, unsupported, leftOut, failures }, durationMs) =>
{
  const counts = [
    `${passed} passed`,
    `${failures.length} failed`,
    `${unsupported} unsupported`,
    `${sumLeftOut(leftOut)} left out`,
  ];

  return `${name}: ${counts.join(', ')} (${(durationMs / 1000).toFixed(1)} s)`;
};

const countBy = (items, toKey) =>
{
  const counts = new Map();

  for (const item of items)
  {
    counts.set(toKey(item), (counts.get(toKey(item)) ?? 0) + 1);
  }

  return counts;
};

const formatCounts = (counts) =>
{
  return Array.from(counts)
    .toSorted(([, left], [, right]) => right - left)
    .map(([name, count]) => `    ${count} ${name}`);
};

const formatFormatTotals = (format, outcomes, packageNames) =>
{
  const sum = (toCount) => outcomes.reduce((total, outcome) => total + toCount(outcome), 0);
  const failures = outcomes.flatMap((outcome) => outcome.failures);
  const leftOut = new Map();

  for (const [reason, count] of outcomes.flatMap((outcome) => Array.from(outcome.leftOut)))
  {
    leftOut.set(reason, (leftOut.get(reason) ?? 0) + count);
  }

  return [
    `${format}, ${outcomes.length} files:`,
    `  ${sum((outcome) => outcome.passed)} passed`,
    `  ${sum((outcome) => outcome.unsupported)} unsupported`,
    `  ${failures.length} failed`,
    ...formatCounts(countBy(failures, ({ place }) => packageNames.get(place) ?? 'not on the list')),
    `  ${sumLeftOut(leftOut)} left out`,
    ...formatCounts(leftOut),
  ];
};

// The counts of a run for each format, which is the first folder of the name of a file, with the failures by the
// package that the list of known failures names.
export const formatTotals = (outcomes, known) =>
{
  const packageNames = new Map(known.map(({ place, packageName }) => [place, packageName]));
  const byFormat = Object.groupBy(outcomes, ({ name }) => name.split('/')[0]);

  return Object.entries(byFormat)
    .flatMap(([format, ownOutcomes]) => formatFormatTotals(format, ownOutcomes, packageNames))
    .join('\n');
};
