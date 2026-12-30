import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// files holds the text of each file by its path from folder. Each may be run, so that one can stand in for a program.
export const writeTestFiles = async (folder, files) =>
{
  for (const [path, text] of Object.entries(files))
  {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), text, { mode: 0o755 });
  }
};

// Gives what work gives for a new folder that holds files, and removes the folder, also where work fails.
export const withTestFolder = async (files, work) =>
{
  const folder = await mkdtemp(join(tmpdir(), 'sqlite-test-'));

  try
  {
    await writeTestFiles(folder, files);

    return await work(folder);
  }
  finally
  {
    await rm(folder, { recursive: true, force: true });
  }
};
