import { createSessionCases } from '../../planner/random-sessions.mjs';
import { statementSessionKinds } from '../../planner/statement-sessions.mjs';

export const plannerStatementCases = createSessionCases({
  commandSet: 'planner',
  firstSeed: 0,
  kinds: statementSessionKinds,
});
