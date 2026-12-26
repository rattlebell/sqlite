import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const sourceListArguments = ['ls-files', '-z', '--cached', '--others', '--exclude-standard', 'packages', 'tests'];

// The files below packages/ and tests/ that git tracks and the new ones it does not ignore, so none that bell writes.
// git lists a deleted file until its deletion is staged, and lists nothing in a copy without a repository of its own that
// lies in an ignored folder of another one, which no check may take for a pass.
export const loadSourcePaths = (rootFolder) =>
{
  const paths = execFileSync('git', sourceListArguments, { cwd: rootFolder, encoding: 'utf8' })
    .split('\0')
    .filter((path) => path !== '' && existsSync(join(rootFolder, path)));

  if (!paths.some((path) => path.startsWith('packages/')))
  {
    throw new Error(`git lists no file below packages/ in ${rootFolder}, so run this in a clone of the repository.`);
  }

  return paths;
};

export const findPackageNames = (paths) =>
{
  const packagePaths = paths.filter((path) => /^packages\/[^/]+\//u.test(path));

  return [...new Set(packagePaths.map((path) => path.split('/')[1]))];
};
