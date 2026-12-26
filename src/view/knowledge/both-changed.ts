/** Two people change the same entry at once. What only one of them has changed goes in; where both have written into the same field, whoever is asked last chooses. */
import type { Texts } from '../../knowledge/protocol'

/** Something that is being changed: what is typed, as it stood when that began (`was`), and what somebody else has written meanwhile into a field that was changed here as well (`theirs`). */
export type Changing = { fields: Texts; was: Texts | null; theirs?: Partial<Texts> }

export const textsIn = ({ when, do: act, good }: Texts): Texts => ({ when, do: act, good })

/** What was typed on while something was being saved, beside what the entry says by then; null where nothing was. @param saved as it was sent off */
export function typedSince({ fields }: Changing, saved: Texts, now: Texts): Required<Changing> | null {
  const names = Object.keys(fields) as (keyof Texts)[]
  if (names.every((name) => fields[name] === saved[name])) return null
  // The server keeps a text without the empty space around it.
  const as = (name: keyof Texts) => (now[name] === saved[name].trim() ? now : saved)[name]
  return withTheirs({ fields, was: { when: as('when'), do: as('do'), good: as('good') } }, now)
}

/** @param now what the entry says by now */
export function withTheirs({ fields, was }: Changing, now: Texts): Required<Changing> {
  const [joined, theirs]: [Texts, Partial<Texts>] = [{ ...fields }, {}]
  for (const name of Object.keys(fields) as (keyof Texts)[]) {
    if (now[name] === fields[name] || (was && now[name] === was[name])) continue
    if (was && fields[name].trim() === was[name]) joined[name] = now[name]
    else theirs[name] = now[name]
  }
  return { fields: joined, was: textsIn(now), theirs }
}
