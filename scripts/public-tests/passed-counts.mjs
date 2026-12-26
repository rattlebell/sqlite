// How many records of each file pass, by the name of the file. A line of the list is `sqlite/alter.test 123`, and a
// file of which none passes has none. A record that passes no more, since it fails, is unsupported, or is left out,
// makes the number of its file fall.

const linePattern = /^(?<name>\S+) (?<passed>[1-9]\d*)$/u;

const parseLine = (line) =>
{
  const entry = linePattern.exec(line)?.groups;

  if (entry === undefined)
  {
    throw new Error(`the list of what passes has a line without a file and a number: ${line}`);
  }

  return [entry.name, Number(entry.passed)];
};

export const parsePassedCounts = (text) => new Map(text.split('\n').filter((line) => line !== '').map(parseLine));

export const formatPassedCounts = (passedCounts) =>
{
  return Array.from(passedCounts.keys()).toSorted().map((name) => `${name} ${passedCounts.get(name)}\n`).join('');
};

// What the outcomes of a run say against the list: the files that pass fewer records than their number, each
// { name, passed, expected }, the names of those that pass more, and missing, a list of the same form for those that
// pass records and have no number. A file that did not run says nothing.
export const comparePassedCounts = (passedCounts, outcomes) =>
{
  const compared = outcomes.map(({ name, passed }) =>
  {
    return { name: name, passed: passed, expected: passedCounts.get(name) ?? 0 };
  });
  const higher = compared.filter(({ passed, expected }) => passed > expected);

  return {
    fallen: compared.filter(({ passed, expected }) => passed < expected),
    risen: higher.filter(({ expected }) => expected > 0).map(({ name }) => name),
    missing: new Map(higher.filter(({ expected }) => expected === 0).map(({ name, passed }) => [name, passed])),
  };
};

// The list after a run, in which a file that did not run keeps its number.
export const renewPassedCounts = (passedCounts, outcomes) =>
{
  const renewed = [...passedCounts, ...outcomes.map(({ name, passed }) => [name, passed])];

  return new Map(Array.from(new Map(renewed)).filter(([, passed]) => passed > 0));
};
