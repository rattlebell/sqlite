// The records that fail and are known to, in a file for each package, which is named after the folder of the package
// below packages/. A line is the place of a record and what is wrong in a few words, such as
// `evidence/in1.test:12 gives other rows`. No text of a test stands here.

const FAULT_MAX_LENGTH = 100;

const linePattern = /^(?<place>\S+:\d+) (?<fault>.+)$/u;

const parseLine = (packageName, line) =>
{
  const entry = linePattern.exec(line)?.groups;

  if (entry === undefined)
  {
    throw new Error(`the known failures of ${packageName} have a line without a place and a fault: ${line}`);
  }

  return { place: entry.place, packageName: packageName, fault: entry.fault };
};

export const parseKnownFailures = (packageName, text) =>
{
  return text.split('\n').filter((line) => line !== '').map((line) => parseLine(packageName, line));
};

const splitPlace = (place) =>
{
  const end = place.lastIndexOf(':');

  return { file: place.slice(0, end), line: Number(place.slice(end + 1)) };
};

const comparePlaces = (left, right) =>
{
  const [leftPlace, rightPlace] = [left, right].map((entry) => splitPlace(entry.place));

  if (leftPlace.file !== rightPlace.file)
  {
    return leftPlace.file < rightPlace.file ? -1 : 1;
  }

  return leftPlace.line - rightPlace.line;
};

export const formatKnownFailures = (entries) =>
{
  return entries.toSorted(comparePlaces).map(({ place, fault }) => `${place} ${fault}\n`).join('');
};

const findFailures = (outcomes) => outcomes.flatMap((outcome) => outcome.failures);

const toPlaces = (entries) => new Set(entries.map((entry) => entry.place));

// The entries of which the outcomes of a run say nothing: those of a file that did not run, and those whose record
// stands behind a gap. An entry whose record is not in its file any more is none of them, so it does not stay for ever.
const findUnjudgedEntries = (known, outcomes) =>
{
  const files = new Set(outcomes.map((outcome) => outcome.name));
  const passedOverPlaces = new Set(outcomes.flatMap((outcome) => outcome.passedOverPlaces));

  return known.filter(({ place }) => !files.has(splitPlace(place).file) || passedOverPlaces.has(place));
};

// What the outcomes of a run say against the list: the failures that are not on it, and its entries that did not fail.
export const compareWithKnown = (known, outcomes) =>
{
  const failures = findFailures(outcomes);
  const knownPlaces = toPlaces(known);
  const stayingPlaces = toPlaces([...findUnjudgedEntries(known, outcomes), ...failures]);

  return {
    unknown: failures.filter(({ place }) => !knownPlaces.has(place)),
    mended: known.filter(({ place }) => !stayingPlaces.has(place)),
  };
};

const shortenFault = (fault) =>
{
  const line = fault.replaceAll(/\s+/gu, ' ').trim();

  return line.length > FAULT_MAX_LENGTH ? `${line.slice(0, FAULT_MAX_LENGTH)}...` : line;
};

// The list after a run. An entry that stays keeps its package, which a person may have changed, and a new one belongs
// to the package that findPackage names for its failure.
export const renewKnownFailures = (known, outcomes, findPackage) =>
{
  const packageNames = new Map(known.map(({ place, packageName }) => [place, packageName]));
  const failed = findFailures(outcomes).map((failure) =>
  {
    return {
      place: failure.place,
      packageName: packageNames.get(failure.place) ?? findPackage(failure),
      fault: shortenFault(failure.fault),
    };
  });
  // Several records can stand on one line, of which one can fail and one be passed over.
  const byPlace = new Map([...findUnjudgedEntries(known, outcomes), ...failed].map((entry) => [entry.place, entry]));

  return Array.from(byPlace.values());
};
