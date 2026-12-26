import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { describe, it } from 'node:test';

import { startLiveProgram } from './live-program.mjs';

// A program of one line of JavaScript for each line it reads.
const startEcho = (onLine, steps, timeoutMs) =>
{
  const lines = "require('node:readline').createInterface({ input: process.stdin })";
  const script = `${lines}.on('line', (line) => { ${onLine} })`;

  return startLiveProgram({
    name: 'echo',
    file: process.execPath,
    arguments: ['-e', script],
    folder: tmpdir(),
    formatCommand: (command) => `say ${command}`,
    readAnswer: async (readLine) => `${await readLine()} ${await readLine()}`,
    note: (step) => steps.push(step),
    timeoutMs: timeoutMs,
  });
};

describe('startLiveProgram', () =>
{
  it('gives each command its answer, with both streams in order, and notes the steps', async () =>
  {
    const steps = [];
    const echo = startEcho('console.error(line); console.log("end")', steps);

    assert.equal(await echo.ask('one'), 'say one end');
    assert.equal(await echo.ask('two'), 'say two end');
    await echo.finish();

    assert.deepEqual(steps, ['echo> one', '  say one end', 'echo> two', '  say two end', 'echo finishes']);
  });

  it('writes each character of a command as one byte', async () =>
  {
    const echo = startLiveProgram({
      name: 'od',
      file: 'od',
      arguments: ['-An', '-tx1', '-N3'],
      folder: tmpdir(),
      formatCommand: (command) => command,
      readAnswer: (readLine) => readLine(),
      note: () =>
      {},
    });

    assert.equal(await echo.ask('\u00e9\u00ff'), ' e9 ff 0a');
    await echo.finish();
  });

  it('yields the lines of a program that runs through its input, also up to a kill', async () =>
  {
    const whole = [];
    const echo = startEcho('console.log(line)', []);

    for await (const line of echo.runThrough('one\ntwo\n'))
    {
      whole.push(line);
    }

    assert.deepEqual(whole, ['one', 'two']);

    const cut = [];
    const endless = startEcho('console.log(line); setInterval(() => {}, 1000)', []);

    for await (const line of endless.runThrough('one\n'))
    {
      cut.push(line);
      endless.kill();
    }

    assert.deepEqual(cut, ['one']);
  });

  it('fails when no line comes in time', async () =>
  {
    const echo = startEcho('setInterval(() => {}, 1000)', [], 300);

    await assert.rejects(echo.runThrough('one\n').next(), { message: 'echo gave no line in 0.3 seconds' });
    await echo.kill();
  });

  it('fails when no whole answer comes in time', async () =>
  {
    const echo = startEcho('console.log("half of an answer")', [], 300);

    await assert.rejects(echo.ask('one'), { message: 'echo gave no answer in 0.3 seconds' });
    await echo.kill();
  });

  it('fails when the program does not end in time', async () =>
  {
    const echo = startEcho('console.log("one\\ntwo"); setInterval(() => {}, 1000)', [], 1000);
    await echo.ask('one');

    await assert.rejects(echo.finish(), { message: 'echo gave no end in 1 seconds' });
    await echo.kill();
  });

  it('fails at once when the program ends instead of an answer, also for the next command', async () =>
  {
    const echo = startEcho('process.exit(0)', []);

    await assert.rejects(echo.ask('one'), { message: 'echo ended before its answer' });
    await assert.rejects(echo.ask('two'), { message: 'echo ended before its answer' });
  });
});
