/**
 * 我的 over all of this person's computers: which are looked at, how far back the sessions of each are known, and of
 * which one older ones are to be asked for next. Each has a list of its own, which comes when it is there.
 */
import type { Computer } from '../../protocol'
import { NONE_OLDER, type Older } from '../own'
import type { State } from '../store'
import { keysOf, type Rec } from './records'

type Known = Pick<State, 'computers' | 'mine' | 'own' | 'ownView'>

export const isHere = ({ place }: Pick<Computer, 'place'>) => place === 'local'
/** It has an Orca of its own, and only that one gets there. */
export const hasOwnOrca = ({ place }: Pick<Computer, 'place'>) => place.startsWith('other:')

/** Its sessions can be asked for: the server reaches it, or it is this very one. */
export const isThere = ({ hostId, online, reads }: Computer): boolean => hostId !== null && (online || reads === true)

/** The one that was chosen, or else all; all as well once the chosen one is not there any more. */
export function lookedAt({ computers, ownView }: Pick<State, 'computers' | 'ownView'>): Computer[] {
  const all = computers.value ?? []
  const chosen = all.filter(({ place }) => place === ownView.place)
  return chosen.length > 0 ? chosen : all
}

/** Those among them whose sessions are known. */
export const listedOf = (state: Known): Computer[] => lookedAt(state).filter(({ place }) => state.mine[place]?.value)

export const olderOn = ({ own }: Pick<State, 'own'>, place: string): Older => own.older[place] ?? NONE_OLDER

/** All that is known of one computer. */
export const keysOn = (state: Pick<State, 'mine' | 'own'>, place: string): string[] => [...state.mine[place]?.value?.keys ?? [], ...olderOn(state, place).keys]

/** Since when every session of one is known; null: there are no others. */
export function sinceOn(state: Pick<State, 'mine' | 'own'>, place: string): number | null {
  const { since } = olderOn(state, place)
  return since === undefined ? state.mine[place]?.value?.allSince ?? null : since
}

/** It did not say what is older, or takes long over it. */
export const isPassedOver = (state: Known, { place }: Pick<Computer, 'place'>): boolean => {
  const { failure, asked } = olderOn(state, place)
  return failure !== null || asked === 'late'
}

/**
 * Since when every session is known, on whichever of them it is; null: there are no others. One that did not say what is
 * older, or takes long over it, holds up none of the others: that is said beside the list. Nor does it take away what the
 * list has by then, once it says some of it: its own come in between, see `isBehind`.
 */
export function knownSince(state: Known): number | null {
  const listed = listedOf(state)
  const saying = listed.filter((one) => !isPassedOver(state, one))
  const ends = (saying.length > 0 ? saying : listed).map(({ place }) => sinceOn(state, place)).filter((since) => since !== null)
  const { end } = state.own
  if (ends.length === 0 || end === null) return null
  return Math.min(Math.max(...ends), end ?? Infinity)
}

/** One of them that answers again is not known as far back as the list goes. One that is still slow to say it is not: it goes on once it has, and the others need not be read further for that. */
export function isBehind(state: Known): boolean {
  const end = knownSince(state)
  return listedOf(state).some((one) => {
    const since = sinceOn(state, one.place)
    return !isPassedOver(state, one) && since !== null && (end === null || since > end)
  })
}

/** Whom to ask for the sessions before which moment: the one of which the least is known, as the list goes by time. null: all of them were asked for all, are being asked, or did not answer. */
export function nextOlder(state: Known): { place: string; before: number } | null {
  const open = listedOf(state).flatMap(({ place }) => {
    const [before, { failure, asked }] = [sinceOn(state, place), olderOn(state, place)]
    return before === null || failure || asked ? [] : [{ place, before }]
  })
  return open.toSorted((a, b) => b.before - a.before)[0] ?? null
}

/** Where a session is: on the computer that its record goes by. One that no program gives to anybody is where it was listed. */
export function computerOf(state: Known, { key, own }: Pick<Rec, 'key' | 'own'>): Computer | undefined {
  if (own) return state.computers.value?.find(({ hostId }) => hostId === own.hostId)
  return listedOf(state).find(({ place }) => keysOn(state, place).includes(key))
}

/**
 * Of what was read of one computer, that which counts for the records, whichever list came last. A session can be in the
 * lists of several: with its folder it was copied to another one, or Orca lists here what is in WSL. What a program has
 * read counts then, before what only Orca lists; and of two that were read, the one on this computer, as it opens here.
 */
export function counting(state: Pick<State, 'computers' | 'mine' | 'own' | 'records'>, place: string, read: Rec[]): Rec[] {
  const all = state.computers.value ?? []
  const elsewhere = new Set(all.filter((one) => one.place !== place).flatMap((one) => keysOn(state, one.place)))
  const here = all.find(isHere)?.hostId
  return read.filter(({ key, own }) => {
    const before = elsewhere.has(key) ? state.records[key]?.own : null
    return !before || (own !== null && (isHere({ place }) || before.hostId !== here))
  })
}

/**
 * The older ones of a computer, once its list was read anew. What newer ones have pushed off its end belongs to them now,
 * so that no row goes away for it. A list that has nothing in common with the one before is another list, and nothing
 * older is known of that.
 */
export function olderBeside(state: Pick<State, 'mine' | 'own' | 'records'>, place: string, listed: Rec[], allSince = 0): Older {
  const isListed = new Set(keysOf(listed))
  const before = state.mine[place]?.value?.keys ?? []
  if (!before.some((key) => isListed.has(key))) return NONE_OLDER
  const older = olderOn(state, place)
  return { ...older, keys: [...older.keys, ...before.filter((key) => !isListed.has(key) && state.records[key].updatedAt < allSince)] }
}
