import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { parseOptionalJson } from './release/checkout.mjs';
import { findRuleBreaches, isWrittenByBell } from './rules/package-rules.mjs';

const rootFolder = join(import.meta.dirname, '..');

const packagesFolder = join(rootFolder, 'packages');

const findManifest = (files, packageName) =>
{
  const manifestFile = files.find((file) => file.path === `packages/${packageName}/rattlebell.json`);
  const manifest = manifestFile === undefined ? null : parseOptionalJson(manifestFile.text);

  return typeof manifest === 'object' && !Array.isArray(manifest) ? manifest : null;
};

const checkPackageRules = async () =>
{
  const packageEntries = await readdir(packagesFolder, { recursive: true, withFileTypes: true });
  const testEntries = await readdir(join(rootFolder, 'tests'), { recursive: true, withFileTypes: true });
  const paths = [...packageEntries, ...testEntries]
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(rootFolder, join(entry.parentPath, entry.name)))
    .filter((path) => !isWrittenByBell(path));
  const files = await Promise.all(
    paths.map(async (path) => ({ path: path, text: await readFile(join(rootFolder, path), 'utf8') })),
  );
  const packageFolders = packageEntries.filter(
    (entry) => entry.isDirectory() && entry.parentPath === packagesFolder,
  );
  const breaches = findRuleBreaches({
    files: files,
    manifests: packageFolders.map((folder) => ({
      packageName: folder.name,
      manifest: findManifest(files, folder.name),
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
