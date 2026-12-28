import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

// The longest answer of the cases takes 9 seconds on a processor of its own, and a runner of CI with a case on each of
// its processors can be a good deal slower. So this ends only a program that hangs.
const ANSWER_TIMEOUT_MS = 60_000;

// Starts a program that answers each command on its input before it reads the next. Besides what a spawn takes, params
// holds formatCommand, which gives the text of a command with one character for each byte, as latin1 reads them,
// readAnswer, which takes a function for the next line and returns the answer, and note, which is told each step. Its
// environment, which can be left out, holds the variables the program gets beside those of this process.
export const startLiveProgram = (params) =>
{
  const timeoutMs = params.timeoutMs ?? ANSWER_TIMEOUT_MS;
  // One pipe for both streams of the program, so that an error stands before the end of its answer.
  const child = spawn('sh', ['-c', 'exec "$0" "$@" 2>&1', params.file, ...params.arguments], {
    cwd: params.folder,
    env: { ...process.env, ...params.environment },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const closed = new Promise((resolve) => child.once('close', resolve));
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();

  // A write to a program that has ended fails here; the answer that never comes reports it.
  child.stdin.on('error', () =>
  {});

  const waitFor = async (result, resultName) =>
  {
    let timer = null;
    const timeout = new Promise((_, reject) =>
    {
      const error = new Error(`${params.name} gave no ${resultName} in ${timeoutMs / 1000} seconds`);
      timer = setTimeout(() => reject(error), timeoutMs);
    });

    try
    {
      return await Promise.race([result, timeout]);
    }
    finally
    {
      clearTimeout(timer);
    }
  };

  const readLine = async () =>
  {
    const line = await lines.next();

    if (line.done)
    {
      throw new Error(`${params.name} ended before its answer`);
    }

    return line.value;
  };

  return {
    name: params.name,

    ask: async (command) =>
    {
      params.note(`${params.name}> ${command}`);
      child.stdin.write(`${params.formatCommand(command)}\n`, 'latin1');
      const answer = await waitFor(params.readAnswer(readLine), 'answer');
      params.note(`  ${answer}`);

      return answer;
    },

    // Gives the program all of its input at once, and yields each line it writes until it ends, also by a kill. Each has
    // to come in the time of an answer.
    runThrough: async function* (input)
    {
      params.note(`${params.name} runs through its input`);
      child.stdin.end(input, 'latin1');

      for (let line = await waitFor(lines.next(), 'line'); !line.done; line = await waitFor(lines.next(), 'line'))
      {
        yield line.value;
      }

      await waitFor(closed, 'end');
    },

    // Ends its input, so it leaves as a program does that has finished.
    finish: async () =>
    {
      params.note(`${params.name} finishes`);
      child.stdin.end();
      await waitFor(closed, 'end');
    },

    // SIGKILL, so the program gets no chance to clean up.
    kill: async () =>
    {
      params.note(`${params.name} is killed`);
      child.kill('SIGKILL');
      await closed;
    },
  };
};
