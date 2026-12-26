import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parseOptionalJson } from './release/checkout.mjs';
import { findRuleBreaches } from './rules/package-rules.mjs';
import { findPackageNames, loadSourcePaths } from './rules/source-paths.mjs';

const rootFolder = join(import.meta.dirname, '..');

const findManifest = (files, packageName) =>
{
  const manifestFile = files.find((file) => file.path === `packages/${packageName}/rattlebell.json`);
  const manifest = manifestFile === undefined ? null : parseOptionalJson(manifestFile.text);

  return typeof manifest === 'object' && !Array.isArray(manifest) ? manifest : null;
};

const checkPackageRules = async () =>
{
  const paths = loadSourcePaths(rootFolder);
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
