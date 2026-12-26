import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parseOptionalJson } from './release/checkout.mjs';
import { findRuleBreaches } from './rules/package-rules.mjs';

const rootFolder = join(import.meta.dirname, '..');

const listArguments = ['ls-files', '-z', '--cached', '--others', '--exclude-standard', 'packages', 'tests'];

// The files git tracks and the new ones it does not ignore, so none that bell writes. git lists a deleted file until
// its deletion is staged.
const findSourcePaths = () =>
{
  return execFileSync('git', listArguments, { cwd: rootFolder, encoding: 'utf8' })
    .split('\0')
    .filter((path) => path !== '' && existsSync(join(rootFolder, path)));
};

const findPackageNames = (paths) =>
{
  const packagePaths = paths.filter((path) => /^packages\/[^/]+\//u.test(path));

  return [...new Set(packagePaths.map((path) => path.split('/')[1]))];
};

const findManifest = (files, packageName) =>
{
  const manifestFile = files.find((file) => file.path === `packages/${packageName}/rattlebell.json`);
  const manifest = manifestFile === undefined ? null : parseOptionalJson(manifestFile.text);

  return typeof manifest === 'object' && !Array.isArray(manifest) ? manifest : null;
};

const checkPackageRules = async () =>
{
  const paths = findSourcePaths();
  const files = await Promise.all(
    paths.map(async (path) => ({ path: path, text: await readFile(join(rootFolder, path), 'utf8') })),
  );
  const breaches = findRuleBreaches({
    files: files,
    manifests: findPackageNames(paths).map((packageName) => ({
      packageName: packageName,
      manifest: findManifest(files, packageName),
    })),
    readme: await readFile(join(rootFolder, 'README.md'), 'utf8'),
  });

  for (const breach of breaches)
  {
    console.error(`check-package-rules.mjs: ${breach}`);
    process.exitCode = 1;
  }
};

await checkPackageRules();
