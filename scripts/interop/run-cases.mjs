import { openBench } from './bench.mjs';

const SHOWN_LENGTH = 160;
const SHOWN_BEFORE_DIFFERENCE = 40;

// A long text is cut to the part around the first place where it differs from other.
export const shortenAroundDifference = (text, other) =>
{
  if (text.length <= SHOWN_LENGTH)
  {
    return text;
  }

  const difference = Array.from(text).findIndex((character, i) => character !== other[i]);
  const start = Math.max(0, difference - SHOWN_BEFORE_DIFFERENCE);
  const shown = text.slice(start, start + SHOWN_LENGTH);

  return `${shown} (from character ${start} of ${text.length})`;
};

// On one line, whatever the value holds.
const formatValue = (value) =>
{
  return String(value).replaceAll('\n', '\\n');
};

const formatFailure = (error, steps) =>
{
  const expected = formatValue(error.expected);
  const actual = formatValue(error.actual);
  const comparison =
    error.code === 'ERR_ASSERTION'
      ? [
          `  expected: ${shortenAroundDifference(expected, actual)}`,
          `  came:     ${shortenAroundDifference(actual, expected)}`,
        ]
      : [];

  return [
    // The lines below the first of an assertion are a comparison in the form of node.
    `  ${error.message.split('\n')[0]}`,
    ...comparison,
    '  the steps that lead there:',
    ...steps.map((step) => `    ${shortenAroundDifference(formatValue(step), '')}`),
  ].join('\n');
};

// The text of the failure, or null for a case that passes.
const findCaseFailure = async (testCase, programs) =>
{
  const bench = await openBench(programs);

  try
  {
    await testCase.run(bench);

    return null;
  }
  catch (error)
  {
    return formatFailure(error, bench.steps);
  }
  finally
  {
    await bench.close();
  }
};

// Runs every case, also after one that fails, and returns how many failed. A case is { name, run }, where run takes a
// bench and throws where an answer is not what it has to be.
export const runCases = async (cases, programs, print) =>
{
  let failureCount = 0;

  for (const testCase of cases)
  {
    const failure = await findCaseFailure(testCase, programs);
    failureCount += failure === null ? 0 : 1;
    print(failure === null ? `ok ${testCase.name}` : `FAILED ${testCase.name}\n${failure}`);
  }

  return failureCount;
};
