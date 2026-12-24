/**
 * What the panel knows a session of this person's own by, when that changes. On the server a session is one, whichever of
 * their computers has its files. One that is on no server is that of its computer: the same name on another one is a copy
 * that went on by itself. So it goes by another key once it is shared, and again once it is so no longer.
 */
import { unsharedIn } from '../../unshared'
import type { State } from '../store'
import { keyOfOwn, sharedKeyOf, type Records } from './records'

/** What a session goes by from now on, as far as the lists have told; null while that is this key. */
export function movedTo(records: Records, key: string): string | null {
  const shared = sharedKeyOf(key)
  if (shared !== key) return records[shared]?.id ? shared : null
  const rec = records[key]
  const own = rec?.ownId && !rec.id ? unsharedIn(rec.ownId) : null
  return rec && own?.hostId ? keyOfOwn(rec.ownerId, own.sourceId, own.hostId) : null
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
