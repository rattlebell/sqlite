import { sumCounts } from './counts.mjs';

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
  const failuresByPackage = sumCounts(failures.map(({ place }) => [packageNames.get(place) ?? 'not on the list', 1]));
  const leftOut = sumCounts(outcomes.flatMap((outcome) => Array.from(outcome.leftOut)));

  return [
    `${format}, ${outcomes.length} files:`,
    `  ${sum((outcome) => outcome.passed)} passed`,
    `  ${sum((outcome) => outcome.unsupported)} unsupported`,
    `  ${failures.length} failed`,
    ...formatCounts(failuresByPackage),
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
