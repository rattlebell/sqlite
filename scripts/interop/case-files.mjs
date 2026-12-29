import { readdir } from 'node:fs/promises';

const loadFileCases = async (casesFolder, path) =>
{
  const exported = await import(new URL(path, casesFolder));
  const names = Object.keys(exported).filter((name) => name.endsWith('Cases'));

  if (names.length === 0)
  {
    throw new Error(`${path} has no export that ends in Cases, so none of its cases would run`);
  }

  return names.flatMap((name) => exported[name]);
};

// The cases of every file at and below casesFolder, a URL that ends in a slash. They come in the order of the paths,
// so those of one folder stand together.
export const loadCases = async (casesFolder) =>
{
  const paths = await readdir(casesFolder, { recursive: true });
  const casePaths = paths.filter((path) => path.endsWith('.mjs') && !path.endsWith('.test.mjs')).toSorted();
  const groups = await Promise.all(casePaths.map((path) => loadFileCases(casesFolder, path)));

  return groups.flat();
};

// The cases of one of the processes that divide them among each other, where share is `2/4` for the second of four. It
// takes every fourth then, so that long cases that stand together, one for each encoding, go to different processes.
export const takeShare = (cases, share) =>
{
  const [place, processCount] = share.split('/').map(Number);

  return cases.filter((_, i) => i % processCount === place - 1);
};
