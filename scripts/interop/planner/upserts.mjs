import { isPicked, maybe } from '../random.mjs';

const MOST_TARGETED_CLAUSES = 3;

// The ON CONFLICT clauses of an INSERT, made from a seed, with the blank before them. targets holds what each unique key
// of the table is named by, such as (a, b). writeAssignments gives what stands behind SET, and writeFilter a WHERE or an
// empty text.
export const writeUpserts = (random, { targets, writeAssignments, writeFilter }) =>
{
  const writeUpsert = (target) =>
  {
    const action = isPicked(random, 4) ? 'NOTHING' : `UPDATE SET ${writeAssignments()}${writeFilter()}`;

    return ` ON CONFLICT${target} DO ${action}`;
  };

  const targetedCount = targets.length === 0 ? 0 : random.pickBelow(MOST_TARGETED_CLAUSES + 1);
  const targeted = Array.from({ length: targetedCount }, () => writeUpsert(` ${random.pickFrom(targets)}`));
  const rest = targetedCount === 0 ? writeUpsert('') : maybe(random, 3, () => writeUpsert(''));

  return `${targeted.join('')}${rest}`;
};
