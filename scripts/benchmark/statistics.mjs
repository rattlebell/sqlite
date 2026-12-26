const FEWEST_RUNS = 5;
const MOST_RUNS = 15;

// How many of the last runs may move the median by how much of it.
const SETTLED_RUNS = 2;
const LARGEST_MOVE = 0.02;

// The value below which the part of all lies that fraction says, between two neighbours where it falls there.
const computeQuantile = (numbers, fraction) =>
{
  const sorted = numbers.toSorted((left, right) => left - right);
  const position = (sorted.length - 1) * fraction;
  const below = sorted[Math.floor(position)];
  const above = sorted[Math.ceil(position)];

  return below + (above - below) * (position - Math.floor(position));
};

export const computeMedian = (numbers) => computeQuantile(numbers, 0.5);

// The width of the middle half of the numbers, as a part of their median.
export const computeSpread = (numbers) =>
{
  return (computeQuantile(numbers, 0.75) - computeQuantile(numbers, 0.25)) / computeMedian(numbers);
};

const isMedianSettled = (times) =>
{
  const median = computeMedian(times);
  const earlierMedians = Array.from({ length: SETTLED_RUNS }, (_, i) => computeMedian(times.slice(0, -1 - i)));

  return earlierMedians.every((earlier) => Math.abs(earlier - median) <= LARGEST_MOVE * median);
};

// Whether another run of both sides would tell nothing new, by the times of each side so far.
export const hasEnoughRuns = (sides) =>
{
  const runCount = sides[0].length;

  return runCount >= MOST_RUNS || (runCount >= FEWEST_RUNS && sides.every(isMedianSettled));
};
