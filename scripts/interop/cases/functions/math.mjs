import { expectNoDifferences } from '../../differences.mjs';
import { buildCall, findAnswerDifferences, openFunctions } from '../../functions.mjs';
import { encodings } from '../../layouts.mjs';
import { createRandom } from '../../random.mjs';
import { buildEdgeValues, encodeReal, pickOperand } from '../../values.mjs';

const RANDOM_CALLS = 4000;

// The bound of a function is how far sqlite3, which takes the library of C, may be from sqlite_functions, which gives
// the nearest real, in steps of the last digit: the largest distance that 100000 random calls and the edges had. Each
// of the spans has the ranges its random arguments come from.
const functions = [
  { name: 'pi', bound: 0, spans: [[]] },
  { name: 'ceil', bound: 0, spans: [[[-1e3, 1e3]]] },
  { name: 'ceiling', bound: 0, spans: [[[-1e3, 1e3]]] },
  { name: 'floor', bound: 0, spans: [[[-1e3, 1e3]]] },
  { name: 'trunc', bound: 0, spans: [[[-1e3, 1e3]]] },
  { name: 'sqrt', bound: 0, spans: [[[0, 1e3]]] },
  { name: 'radians', bound: 0, spans: [[[-720, 720]]] },
  { name: 'degrees', bound: 0, spans: [[[-7, 7]]] },
  { name: 'ln', bound: 1, spans: [[[0, 2]], [[0, 1e3]]] },
  { name: 'log', bound: 2, spans: [[[0, 2]], [[0, 1e3]]] },
  { name: 'log10', bound: 2, spans: [[[0, 2]], [[0, 1e3]]] },
  { name: 'log2', bound: 1, spans: [[[0, 2]], [[0, 1e3]]] },
  { name: 'exp', bound: 1, spans: [[[-1, 1]], [[-746, 711]]] },
  { name: 'acos', bound: 1, spans: [[[-1, 1]]] },
  { name: 'asin', bound: 1, spans: [[[-1, 1]]] },
  { name: 'atan', bound: 1, spans: [[[-1, 1]], [[-50, 50]]] },
  { name: 'cos', bound: 1, spans: [[[-7, 7]], [[-1e6, 1e6]]] },
  { name: 'sin', bound: 1, spans: [[[-7, 7]], [[-1e6, 1e6]]] },
  { name: 'tan', bound: 1, spans: [[[-7, 7]], [[-1e6, 1e6]]] },
  { name: 'cosh', bound: 1, spans: [[[-2, 2]], [[-712, 712]]] },
  { name: 'sinh', bound: 2, spans: [[[-2, 2]], [[-712, 712]]] },
  { name: 'tanh', bound: 2, spans: [[[-2, 2]], [[-23, 23]]] },
  { name: 'acosh', bound: 2, spans: [[[1, 3]], [[1, 1e6]]] },
  { name: 'asinh', bound: 1, spans: [[[-3, 3]], [[-1e6, 1e6]]] },
  { name: 'atanh', bound: 2, spans: [[[-1, 1]]] },
  { name: 'mod', bound: 0, spans: [[[-1e3, 1e3], [-10, 10]], [[-1e300, 1e300], [-1, 1]]] },
  { name: 'atan2', bound: 1, spans: [[[-10, 10], [-10, 10]], [[-1e6, 1e6], [-1, 1]]] },
  { name: 'pow', bound: 1, spans: [[[0, 10], [-10, 10]], [[0.9, 1.1], [-7000, 7000]], [[0, 1e6], [-50, 50]]] },
  { name: 'power', bound: 1, spans: [[[0, 10], [-10, 10]], [[0.9, 1.1], [-7000, 7000]], [[0, 1e6], [-50, 50]]] },
  { name: 'log', bound: 2, spans: [[[0, 10], [0, 1e3]], [[0.9, 1.1], [0, 1e3]]] },
];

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
  const { name, bound, spans } = definition;

  return {
    name: `mathematical functions: ${name} of ${spans[0].length}`,
    run: async (bench) =>
    {
      bench.steps.push(`seed ${seed}`);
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
