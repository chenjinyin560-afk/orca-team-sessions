/**
 * What the panel knows a session of this person's own by, when that changes. On the server a session is one, and that of
 * one of their computers. One that is on no server is that of its computer, and so is a copy of one that the server has from
 * another: the same name does not make them one. So a session goes by another key once it is shared itself, and again once it
 * is so no longer; and none does because of another one. One whose chat was rewound, or that goes on in another folder, has
 * another name in its agent's files from then on, and so another key.
 */
import { unsharedIn } from '../../unshared'
import type { State } from '../store'
import { keyOfOwn, sharedKeyOf, type Rec, type Records } from './records'

/** What a session goes by from now on, as far as the lists have told; null while that is this key. */
export function movedTo(records: Records, key: string): string | null {
  const shared = sharedKeyOf(key)
  const then = records[key]?.goesOnAs
  if (then && records[then]) return then
  if (shared === key) {
    const rec = records[key]
    // An older panel kept which one was open without its computer: then it was the one here.
    if (!rec && key.includes('/')) return Object.values(records).find((one) => (sharedKeyOf(one.key) === key && unsharedIn(one.ownId ?? '')?.hostId === null) || one.was?.some((before) => keyOfOwn(one.ownerId, before) === key))?.key ?? null
    return rec?.own && rec.ownId && !rec.id ? keyOfOwn(rec.ownerId, rec.own.id, rec.own.hostId) : null
  }
  const there = records[shared]
  return there?.id && there.own && keyOfOwn(there.ownerId, there.own.id, there.own.hostId) === key ? shared : null
}

/** What was read of one's own sessions, with each that is known by the name from before pointing to what it is now. One that the server has goes by the name that this has for it. */
export function pointingOn(records: Records, rows: Rec[]): Records {
  const before = rows.flatMap(({ key, ownerId, was = [] }) => was.flatMap((name) => Object.keys(records).filter((one) => sharedKeyOf(one) === keyOfOwn(ownerId, name) && !records[one].id && records[one].goesOnAs !== key).map((one) => [one, { ...records[one], goesOnAs: key }] as const)))
  return before.length === 0 ? records : { ...records, ...Object.fromEntries(before) }
}

/** What is typed under the one and not sent is typed under the other. */
const withDraft = (drafts: State['drafts'], from: Rec, to: Rec): State['drafts'] => {
  const [before, now] = [from.ownId ?? '', to.ownId ?? to.id ?? '']
  return drafts[before] && now && drafts[now] === undefined ? { ...drafts, [now]: drafts[before] } : drafts
}

/** All that is known of it by the one is known by the other. */
export function withKey({ records, mine, own, marks, drafts, dialog, open, opened }: State, from: string, to: string): Partial<State> {
  const { [from]: rec, ...others } = records
  const { [from]: mark, ...otherMarks } = marks
  const now = (keys: string[]) => [...new Set(keys.map((key) => (key === from ? to : key)))]
  return {
    records: { ...others, ...(!records[to]?.id && rec && !(rec.goesOnAs && records[to]) && { [to]: { ...rec, key: to } }) },
    drafts: rec?.goesOnAs && records[to] ? withDraft(drafts, rec, records[to]) : drafts,
    mine: Object.fromEntries(Object.entries(mine).map(([place, read]) => [place, read.value ? { ...read, value: { ...read.value, keys: now(read.value.keys) } } : read])),
    own: { ...own, older: Object.fromEntries(Object.entries(own.older).map(([place, older]) => [place, { ...older, keys: now(older.keys) }])) },
    marks: { ...otherMarks, ...(mark && { [to]: mark }) },
    open: open === from ? to : open, opened: opened?.key === from ? { ...opened, key: to } : opened,
    dialog: dialog && 'key' in dialog && dialog.key === from ? { ...dialog, key: to } : dialog
  }
}
