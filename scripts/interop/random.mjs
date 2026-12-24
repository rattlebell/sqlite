// Numbers a seed repeats, by mulberry32.
export const createRandom = (seed) =>
{
  let state = seed;

  const pickBelow = (limit) =>
  {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;

    return ((mixed ^ (mixed >>> 14)) >>> 0) % limit;
  };

  return {
    pickBelow: pickBelow,
    pickFrom: (choices) => choices[pickBelow(choices.length)],
  };
};

// What build makes one after the other of the numbers of one seed.
export const buildSeries = (seed, count, build) =>
{
  const random = createRandom(seed);

  return Array.from({ length: count }, () => build(random));
};
