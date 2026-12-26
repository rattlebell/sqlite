import { openVacuumingSession } from '../../connection/sessions.mjs';
import { createSessionCases } from '../../planner/random-sessions.mjs';
import { rowProgramSessionKind } from '../../planner/row-program-sessions.mjs';
import { schemaChangeSessionKind } from '../../planner/schema-change-sessions.mjs';
import { statementSessionKinds } from '../../planner/statement-sessions.mjs';

// The random sessions of the planner through the connection, over fewer databases and from seeds of their own. Whatever
// the two do in another way stands between a statement and its program: which schema counts, what is kept of it, and
// when it is read anew.

const FIRST_SEED = 1000;

// The connection refuses PRAGMA analysis_limit, so here each ANALYZE counts without a limit, on both sides.
const analyzeWithoutLimit = (kind) => ({
  ...kind,
  buildDatabase: (random, encoding) =>
  {
    const database = kind.buildDatabase(random, encoding);
    const analysis = database.analysis.filter((statement) => !statement.startsWith('PRAGMA analysis_limit'));

    return { ...database, analysis: analysis };
  },
});

// How many times fewer databases than the planner has. A schema that changes shows most of what a connection does.
const kinds = [
  ...statementSessionKinds
    .map(analyzeWithoutLimit)
    .map((kind) => ({ ...kind, databaseCount: Math.ceil(kind.databaseCount / 15) })),
  { ...rowProgramSessionKind, databaseCount: Math.ceil(rowProgramSessionKind.databaseCount / 6) },
  {
    ...schemaChangeSessionKind,
    databaseCount: Math.ceil(schemaChangeSessionKind.databaseCount / 3),
    openKindSession: openVacuumingSession,
  },
];

export const connectionRandomSessionCases = createSessionCases({
  commandSet: 'connection',
  firstSeed: FIRST_SEED,
  kinds: kinds,
});
