import { join } from 'node:path';

import { findPackageNames, loadSourcePaths } from './rules/source-paths.mjs';

const rootFolder = join(import.meta.dirname, '..');

for (const packageName of findPackageNames(loadSourcePaths(rootFolder)))
{
  console.log(packageName);
}
