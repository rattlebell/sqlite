import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parseMarkdownTable } from '../../../rules/markdown-table.mjs';
import { expectNoDifferences } from '../../differences.mjs';
import { buildCall, findAnswerDifferences, openFunctions } from '../../functions.mjs';
import { encodings } from '../../layouts.mjs';
import { createRandom } from '../../random.mjs';
import { buildEdgeValues, encodeReal, pickOperand } from '../../values.mjs';

const readmePath = join(import.meta.dirname, '..', '..', '..', '..', 'packages/sqlite_functions/README.md');

const RANDOM_CALLS = 4000;

// Each of the spans of a function has the ranges its random arguments come from.
const functions = [
  { name: 'pi', spans: [[]] },
  { name: 'ceil', spans: [[[-1e3, 1e3]]] },
  { name: 'ceiling', spans: [[[-1e3, 1e3]]] },
  { name: 'floor', spans: [[[-1e3, 1e3]]] },
  { name: 'trunc', spans: [[[-1e3, 1e3]]] },
  { name: 'sqrt', spans: [[[0, 1e3]]] },
  { name: 'radians', spans: [[[-720, 720]]] },
  { name: 'degrees', spans: [[[-7, 7]]] },
  { name: 'ln', spans: [[[0, 2]], [[0, 1e3]]] },
  { name: 'log', spans: [[[0, 2]], [[0, 1e3]]] },
  { name: 'log10', spans: [[[0, 2]], [[0, 1e3]]] },
  { name: 'log2', spans: [[[0, 2]], [[0, 1e3]]] },
  { name: 'exp', spans: [[[-1, 1]], [[-746, 711]]] },
  { name: 'acos', spans: [[[-1, 1]]] },
  { name: 'asin', spans: [[[-1, 1]]] },
  { name: 'atan', spans: [[[-1, 1]], [[-50, 50]]] },
  { name: 'cos', spans: [[[-7, 7]], [[-1e6, 1e6]]] },
  { name: 'sin', spans: [[[-7, 7]], [[-1e6, 1e6]]] },
  { name: 'tan', spans: [[[-7, 7]], [[-1e6, 1e6]]] },
  { name: 'cosh', spans: [[[-2, 2]], [[-712, 712]]] },
  { name: 'sinh', spans: [[[-2, 2]], [[-712, 712]]] },
  { name: 'tanh', spans: [[[-2, 2]], [[-23, 23]]] },
  { name: 'acosh', spans: [[[1, 3]], [[1, 1e6]]] },
  { name: 'asinh', spans: [[[-3, 3]], [[-1e6, 1e6]]] },
  { name: 'atanh', spans: [[[-1, 1]]] },
  { name: 'mod', spans: [[[-1e3, 1e3], [-10, 10]], [[-1e300, 1e300], [-1, 1]]] },
  { name: 'atan2', spans: [[[-10, 10], [-10, 10]], [[-1e6, 1e6], [-1, 1]]] },
  { name: 'pow', spans: [[[0, 10], [-10, 10]], [[0.9, 1.1], [-7000, 7000]], [[0, 1e6], [-50, 50]]] },
  { name: 'power', spans: [[[0, 10], [-10, 10]], [[0.9, 1.1], [-7000, 7000]], [[0, 1e6], [-50, 50]]] },
  { name: 'log', spans: [[[0, 10], [0, 1e3]], [[0.9, 1.1], [0, 1e3]]] },
];

// The table of the section "The mathematical functions" in the README of the package, as a map from the name of a
// function to its bound: how far sqlite3, which takes the library of C, may be from sqlite_functions, in steps from one
// real to the next.
export const parseDistanceTable = (readme) =>
{
  return new Map(
    parseMarkdownTable(readme, ['Steps', 'Functions']).flatMap((row) =>
      Array.from(row.Functions.matchAll(/`([^`]+)`/gu), ([, name]) => [name, Number(row.Steps)]),
    ),
  );
};

const pickFraction = (random) =>
{
  return (random.pickBelow(2 ** 27) * 2 ** 26 + random.pickBelow(2 ** 26)) / 2 ** 53;
};

// Where a function turns, or where its value lies next to 0 or 1, so that a small error weighs the most.
const hostileNumbers = [
  ...[1, 2, 3, 4, 5, 6, 22, 1000, 6381956970095103].map((count) => (count * Math.PI) / 2),
  ...[1, 2, 3, 100].flatMap((steps) => [1 + steps * 2 ** -52, 1 - steps * 2 ** -53]),
  ...[1e-300, 1e-20, 1e-8, 2 ** -28, 2 ** -27, 2 ** -26, 0.3, 0.7, 10, 100, 1e22, 1e300],
  // The last arguments before exp, sinh, and cosh are infinite, and before exp is 0 or subnormal.
  ...[709.782712893384, 710.4758600739439, 708.3964185322641, 745.1332191019411, 745.13321910194122],
].flatMap((number) => [number, -number]);

const pickArgument = (random, [low, high]) =>
{
  const picks = [
    ...Array.from({ length: 6 }, () => () => encodeReal(low + (high - low) * pickFraction(random))),
    () => encodeReal(random.pickFrom(hostileNumbers)),
    () => `i:${BigInt.asIntN(64, BigInt(Math.trunc(low + (high - low) * pickFraction(random))))}`,
    () => pickOperand(random, 'UTF-8'),
  ];

  return random.pickFrom(picks)();
};

const buildRandomCalls = (random, { name, spans }) =>
{
  return Array.from({ length: RANDOM_CALLS }, () => ({
    name: name,
    words: random.pickFrom(spans).map((range) => pickArgument(random, range)),
  }));
};

// Each edge at each place of the arguments, beside other edges.
const buildEdgeCalls = (random, { name, spans }, encoding) =>
{
  const edges = buildEdgeValues(encoding);
  const places = spans[0].map((_, i) => i);

  return places.flatMap((place) =>
    edges.map((word) =>
    {
      const words = places.map((other) => (other === place ? word : random.pickFrom(edges)));

      return { name: name, words: words };
    }),
  );
};

const readReal = (answer) =>
{
  return answer.startsWith('ok r:') ? BigInt(`0x${answer.slice('ok r:'.length)}`) : null;
};

const INFINITY_BITS = 0x7ffn << 52n;
const SIGN_BIT = 1n << 63n;

// The steps between two reals of one sign, or null where the answers differ in more than the last digits.
const measureDistance = (expected, actual) =>
{
  if (expected === actual)
  {
    return 0;
  }

  const [left, right] = [readReal(expected), readReal(actual)];

  if (left === null || right === null || (left & SIGN_BIT) !== (right & SIGN_BIT))
  {
    return null;
  }

  if ([left, right].some((bits) => (bits & INFINITY_BITS) === INFINITY_BITS))
  {
    return null;
  }

  return Number(left > right ? left - right : right - left);
};

// The seed of a function is its place in the table.
const createCase = (definition, seed) =>
{
  const { name, spans } = definition;

  return {
    name: `functions: ${name}/${spans[0].length}`,
    run: async (bench) =>
    {
      bench.steps.push(`seed ${seed}`);
      const bound = parseDistanceTable(await readFile(readmePath, 'utf8')).get(name);
      assert.notEqual(bound, undefined, `the README of sqlite_functions states no distance for ${name}`);
      const random = createRandom(seed);
      const differences = [];
      let largestDistance = 0;
      const isWithinBound = (expected, actual) =>
      {
        const distance = measureDistance(expected, actual);
        largestDistance = Math.max(largestDistance, distance ?? 0);

        return distance !== null && distance <= bound;
      };

      for (const encoding of encodings)
      {
        const programs = await openFunctions(bench, { encoding: encoding });
        const calls = [
          ...(spans[0].length === 0 ? [{ name: name, words: [] }] : buildEdgeCalls(random, definition, encoding)),
          ...(encoding === 'UTF-8' ? buildRandomCalls(random, definition) : []),
        ];
        differences.push(...(await findAnswerDifferences(programs, calls.map(buildCall), isWithinBound)));
      }

      bench.steps.push(`the largest distance is ${largestDistance}`);
      expectNoDifferences(differences);
    },
  };
};

export const mathCases = functions.map((definition, i) => createCase(definition, 200 + i));
