import { createSessionCases } from '../../planner/random-sessions.mjs';
import { rowProgramSessionKind } from '../../planner/row-program-sessions.mjs';

export const plannerRowProgramSessionCases = createSessionCases({
  commandSet: 'planner',
  firstSeed: 0,
  kinds: [rowProgramSessionKind],
});
