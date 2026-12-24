/**
 * What the panel knows a session of this person's own by, when that changes. On the server a session is one, and that of
 * one of their computers. One that is on no server is that of its computer, and so is a copy of one that the server has from
 * another: the same name does not make them one. So a session goes by another key once it is shared itself, and again once it
 * is so no longer; and none does because of another one.
 */
import { unsharedIn } from '../../unshared'
import type { State } from '../store'
import { isHere } from './own-computers'
import { keyOfOwn, sharedKeyOf, type Rec, type Records } from './records'

/** What a session goes by from now on, as far as the lists have told; null while that is this key. */
export function movedTo(records: Records, key: string): string | null {
  const shared = sharedKeyOf(key)
  if (shared === key) {
    const rec = records[key]
    // An older panel kept which one was open without its computer: then it was the one here.
    if (!rec && key.includes('/')) return Object.values(records).find((one) => sharedKeyOf(one.key) === key && unsharedIn(one.ownId ?? '')?.hostId === null)?.key ?? null
    return rec?.own && rec.ownId && !rec.id ? keyOfOwn(rec.ownerId, rec.own.id, rec.own.hostId) : null
  }
  const there = records[shared]
  return there?.id && there.own && keyOfOwn(there.ownerId, there.own.id, there.own.hostId) === key ? shared : null
}

/** One's own session on this very computer, by what it is called there. */
export function recordHere({ records, computers }: Pick<State, 'records' | 'computers'>, ownerId: string, id: string): Rec | undefined {
  const here = computers.value?.find(isHere)?.hostId
  const all = Object.values(records).filter((rec) => rec.mine && sharedKeyOf(rec.key) === keyOfOwn(ownerId, id))
  return all.find(({ own }) => own !== null && own.hostId === here) ?? all[0]
}

/** All that is known of it by the one is known by the other. */
export function withKey({ records, mine, own, marks, dialog, open, opened }: State, from: string, to: string): Partial<State> {
  const { [from]: rec, ...others } = records
  const { [from]: mark, ...otherMarks } = marks
  const { [from]: about, ...otherAbouts } = own.about
  const now = (keys: string[]) => [...new Set(keys.map((key) => (key === from ? to : key)))]
  return {
    records: { ...others, ...(!records[to]?.id && rec && { [to]: { ...rec, key: to } }) },
    mine: Object.fromEntries(Object.entries(mine).map(([place, read]) => [place, read.value ? { ...read, value: { ...read.value, keys: now(read.value.keys) } } : read])),
    own: {
      ...own, older: Object.fromEntries(Object.entries(own.older).map(([place, older]) => [place, { ...older, keys: now(older.keys) }])),
      unfolded: now(own.unfolded), about: { ...otherAbouts, ...(about && { [to]: about }) }
    },
    marks: { ...otherMarks, ...(mark && { [to]: mark }) },
    open: open === from ? to : open, opened: opened?.key === from ? { ...opened, key: to } : opened,
    dialog: dialog && 'key' in dialog && dialog.key === from ? { ...dialog, key: to } : dialog
  }
}
