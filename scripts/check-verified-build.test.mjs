import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { withTestFolder } from './test-folder.mjs';

const scriptPaths = ['scripts/check-verified-build.sh', 'scripts/script-base.sh', 'scripts/test-program.sh'];

const loadScripts = async () =>
{
  const texts = await Promise.all(scriptPaths.map((path) => readFile(join(import.meta.dirname, '..', path), 'utf8')));

  return Object.fromEntries(scriptPaths.map((path, i) => [path, texts[i]]));
};

// Runs the script over a bell that prints the folder it runs in and its arguments, and ends each command with the
// status that statuses gives for it, else with 0.
const runCheck = async (statuses, scriptArguments = []) =>
{
  const answers = Object.entries(statuses).map(([command, status]) => `[ "$1" != ${command} ] || exit ${status}`);
  const files = {
    ...(await loadScripts()),
    'node_modules/.bin/bell': ['#!/bin/sh', 'echo "${PWD##*/}: bell $*"', ...answers, ''].join('\n'),
    'tests/rattlebell.json': '{}',
  };

  return withTestFolder(files, (folder) =>
  {
    const run = spawnSync(join(folder, scriptPaths[0]), scriptArguments, { encoding: 'utf8' });

    return { status: run.status, output: run.stdout };
  });
};

describe('check-verified-build.sh', () =>
{
  it('installs by the lock, then checks the test program, and hands its arguments to the check', async () =>
  {
    assert.deepEqual(await runCheck({}, ['--timeout', '1800']), {
      status: 0,
      output: 'tests: bell install --frozen-lockfile\ntests: bell check --timeout 1800\n',
    });
  });

  // 2 is the status of bell for a goal without a proof, an axiom, and a hole.
  it('ends with the status of a check that refuses a package', async () =>
  {
    assert.equal((await runCheck({ check: 2 })).status, 2);
  });

  it('checks nothing behind an install that failed', async () =>
  {
    assert.deepEqual(await runCheck({ install: 1 }), {
      status: 1,
      output: 'tests: bell install --frozen-lockfile\n',
    });
  });
});
