import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createRandom } from '../../random.mjs';
import { buildJsonTopic, over } from './random-calls.mjs';

describe('buildJsonTopic', () =>
{
  const { name, buildQuestions } = buildJsonTopic('texts', 500, () => ({ name: 'json', words: ['i:1'] }));
  const commands = buildQuestions(createRandom(1), 'UTF-8').map(({ command }) => command);

  it('asks over as many calls as it is told', () =>
  {
    assert.equal(name, 'JSON, texts');
    assert.equal(commands.length, 500);
  });

  it('asks for the value, for the subtype, and for another function of JSON on the call', () =>
  {
    const call = 'call binary json/1 i:1';

    assert.ok(commands.every((command) => command.endsWith(call)));
    assert.ok(commands.filter((command) => command === call).length > 200);
    assert.ok(commands.filter((command) => command === `on subtype ${call}`).length > 50);
    assert.ok(commands.filter((command) => /^on json/u.test(command)).length > 50);
  });
});

describe('over', () =>
{
  it('gives the pick of a call the word that was picked for it', () =>
  {
    const pickCall = over(
      (_, encoding) => `a word in ${encoding}`,
      (_, encoding, word) => ({ name: 'json', words: [word] }),
    );

    assert.deepEqual(pickCall(createRandom(1), 'UTF-8'), { name: 'json', words: ['a word in UTF-8'] });
  });
});
