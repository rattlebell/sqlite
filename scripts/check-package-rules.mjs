import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { parseOptionalJson } from './release/checkout.mjs';
import { findRuleBreaches } from './rules/package-rules.mjs';

const rootFolder = join(import.meta.dirname, '..');

// Empty for a folder that does not exist.
const loadFolderEntries = async (folderPath) =>
{
  try
  {
    return await readdir(join(rootFolder, folderPath), { withFileTypes: true });
  }
  catch (e)
  {
    if (e.code === 'ENOENT')
    {
      return [];
    }

    throw e;
  }
};

// bell leaves copies of the sources in .rattlebell.
const loadFiles = async (folderPath) =>
{
  const entries = (await loadFolderEntries(folderPath)).filter((entry) => entry.name !== '.rattlebell');
  const files = await Promise.all(
    entries.map(async (entry) =>
    {
      const path = `${folderPath}/${entry.name}`;

      return entry.isDirectory()
        ? await loadFiles(path)
        : [{ path: path, text: await readFile(join(rootFolder, path), 'utf8') }];
    }),
  );

  return files.flat();
};

const findManifest = (files, packageName) =>
{
  const manifestFile = files.find((file) => file.path === `packages/${packageName}/rattlebell.json`);
  const manifest = manifestFile === undefined ? null : parseOptionalJson(manifestFile.text);

  return typeof manifest === 'object' && !Array.isArray(manifest) ? manifest : null;
};

const checkPackageRules = async () =>
{
  const files = await loadFiles('packages');
  const packageFolders = (await loadFolderEntries('packages')).filter((entry) => entry.isDirectory());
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
