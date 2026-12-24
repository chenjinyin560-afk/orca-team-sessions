/** Two people change the same entry at once. What only one of them has changed goes in; where both have written into the same field, whoever is asked last chooses. */
import type { Fields } from '../../knowledge/protocol'

/** Something that is being changed: what is typed, as it stood when that began (`was`), and what somebody else has written meanwhile into a field that was changed here as well (`theirs`). */
export type Changing = { fields: Fields; was: Fields | null; theirs?: Partial<Fields> }

export const fieldsIn = ({ when, do: act, good, repository, kind }: Fields): Fields => ({ when, do: act, good, repository, kind })

/** @param now what the entry says by now */
export function withTheirs({ fields, was }: Changing, now: Fields): Required<Changing> {
  const [joined, theirs]: [Fields, Partial<Fields>] = [{ ...fields }, {}]
  for (const name of Object.keys(fields) as (keyof Fields)[]) {
    if (now[name] === fields[name] || (was && now[name] === was[name])) continue
    if (was && fields[name].trim() === was[name]) joined[name] = now[name]
    else theirs[name] = now[name]
  }
  return { fields: joined, was: fieldsIn(now), theirs }
}
