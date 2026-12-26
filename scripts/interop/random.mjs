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

// True once in outOf times.
export const isPicked = (random, outOf) =>
{
  return random.pickBelow(outOf) === 0;
};

// What write gives once in outOf times, and an empty text otherwise. write draws its numbers only where it is called.
export const maybe = (random, outOf, write) =>
{
  return isPicked(random, outOf) ? write() : '';
};

// Each value of the entries [weight, value] as often as its weight says, to pick from.
export const repeatByWeight = (entries) =>
{
  return entries.flatMap(([weight, value]) => Array.from({ length: weight }, () => value));
};

const changeText = (random, text, pieces) =>
{
  const characters = [...text];
  const place = random.pickBelow(characters.length + 1);
  const added = isPicked(random, 3) ? '' : random.pickFrom(pieces);

  return characters.toSpliced(place, random.pickBelow(2), added).join('');
};

// The text with up to three changes, each of which takes a character out, puts one of the pieces in, or does both.
export const damageText = (random, text, pieces) =>
{
  const changes = Array.from({ length: random.pickFrom([1, 1, 2, 3]) });

  return changes.reduce((damaged) => changeText(random, damaged, pieces), text);
};

// What build makes one after the other of the numbers of one seed.
export const buildSeries = (seed, count, build) =>
{
  const random = createRandom(seed);

  return Array.from({ length: count }, () => build(random));
};
