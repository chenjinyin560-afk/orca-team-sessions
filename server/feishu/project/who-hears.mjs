/**
 * Of which change somebody is told. One rule stands over all: nobody hears of a defect that is not on their own list in
 * Feishu Project, and what goes to a group or an address counts as heard by whoever set that up. A defect that they have
 * not listed yet waits until they have.
 */

/** What is told where nothing else was chosen. */
export const USUAL = {
  session: { what: ['new', 'reopen', 'state', 'comment'], everyones: false, merged: true, quiet: true, mode: 'tell' },
  group: { what: ['new', 'reopen', 'state'], everyones: true, merged: true, quiet: true, mode: 'tell' },
  webhook: { what: ['new', 'reopen', 'state', 'comment'], everyones: true, merged: true, quiet: true, mode: 'tell' }
}

const has = (people, key) => people.some((one) => one.key === key)
/** Whose turn it is, or who repairs it, or whom it was given to by this very change. */
export const isAbout = (change, key) => Boolean(key) && (has(change.waits, key) || has(change.fixers, key) || has(change.whom, key))

/** A new defect that waits for somebody was given to them: nobody has to choose both. */
const isWanted = ({ what }, change) => what.includes(change.what) || (change.what === 'made' && what.includes('new') && change.waits.length > 0)

/**
 * @param sub see `subFrom` in tables.mjs
 * @param change see `changeFrom` there
 * @param {(userId: string, number: string) => boolean} sees
 */
export function isFor(sub, change, sees) {
  if (!isWanted(sub, change) || !sees(sub.userId, change.number)) return false
  if (sub.kind !== 'session') return sub.everyones || isAbout(change, sub.userKey)
  // What somebody did themselves is no news to them.
  return isAbout(change, sub.userKey) && change.who?.key !== sub.userKey
}

/** By the clock of Beijing, whatever the server's own is set to: from ten in the evening until nine. */
export function isNight(now) {
  const hour = new Date(now + 8 * 3_600_000).getUTCHours()
  return hour >= 22 || hour < 9
}

const HAPPENED = {
  made: () => '新的', new: ({ whom, waits }) => `指给 ${namesOf(whom.length > 0 ? whom : waits)}`, reopen: () => '退回', state: ({ toState }) => `改成 ${toState}`, comment: () => '有新评论', note: () => '改了备注'
}
const namesOf = (people) => people.map(({ name }) => name).join('、') || '还没指给谁'
export const shortNumber = (number) => (number.length > 6 ? `…${number.slice(-4)}` : `#${number}`)

/** One change as a line for people: 退回 …0001 第三方登录报 500（小周 → 小李）. */
export function lineOf(change) {
  const by = change.who?.name
  const to = ['reopen', 'state', 'made'].includes(change.what) && change.waits.length > 0 ? namesOf(change.waits) : ''
  const people = by && to && by !== to ? `${by} → ${to}` : by ?? to
  return { text: `${HAPPENED[change.what](change)}：${shortNumber(change.number)} ${change.title}${people ? `（${people}）` : ''}`, link: change.link }
}

const TYPES = { made: 'defect.created', new: 'defect.assigned', reopen: 'defect.reopened', state: 'defect.status_changed', comment: 'defect.commented', note: 'defect.note_changed' }
/** The same for a program. It says what happened and no more: what the defect says, whoever may see it reads in Feishu. */
export const bodyOf = (sub, change) => ({
  type: TYPES[change.what], timestamp: new Date(change.at).toISOString(),
  iteration: sub.name, defect: { number: change.number, title: change.title, url: change.link },
  by: change.who?.name ?? null, ...(change.fromState && { from: change.fromState }), ...(change.toState && { to: change.toState }), waits_for: change.waits.map(({ name }) => name)
})

const atTime = (now) => new Date(now + 8 * 3_600_000).toISOString().slice(11, 16)
/** 缺陷 stands first in all of them: a group's bot in Feishu can ask for a certain word. */
export const headOf = (sub, now) => `缺陷 · ${sub.name} · ${atTime(now)}`
