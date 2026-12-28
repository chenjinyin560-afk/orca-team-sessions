/**
 * Brings what happened to whoever is to be told. A session is told by its owner's own Orca, which only hears that there
 * is something. A group is told by its bot, and an address by the server itself. Each change is told once: it counts as
 * told when it got there, and what did not is tried again, later each time, until somebody has to look at it.
 */
import { every, now } from '../../clock.mjs'
import { unasked } from '../../unasked.mjs'
import { NotTold } from '../tell.mjs'
import { forFeishu, isFeishu, NotSent, send } from './webhook.mjs'
import { bodyOf, EVERY, headOf, isFor, lineOf } from './who-hears.mjs'

const MINUTE = 60_000
/** After each failure, so long until the next try; then no more by itself. */
const AGAIN_AFTER = [5_000, 5 * MINUTE, 30 * MINUTE, 120 * MINUTE, 300 * MINUTE]
/** The computers read one defect after the other: what belongs together is there after so long. */
const SETTLED = 40_000
/** What is older is no news any more. */
export const NEWS_FOR = 3 * 24 * 60 * MINUTE
/** What was to be sent and did not get there is no fault of this server's: its words say why. */
export const isNotOurs = (error) => error instanceof NotSent || error instanceof NotTold
/** Of so many lines, a message in a group is still read. What is more comes in the next one. */
const LINES = 20

/**
 * @param {{ known: import('./tables.mjs').ProjectTables, needs: import('../../blocks.mjs').Needs, toGroup?: (target: object, lines: () => object[], how?: { alone?: boolean }) => Promise<void> }} parts
 *   `toGroup`: the bot's `tell`, see server/feishu/tell.mjs; without it, there is no bot
 */
export function createTelling({ known, needs, toGroup }) {
  const { tell, log, isOn } = needs
  /** Those that something is on its way to, and that being done: the bot takes minutes, as it puts together what is said to one group. */
  const going = new Map()
  const stop = every(MINUTE, () => unasked(log, look))
  return { changed, look, tryIt, again, untoldTo, stop }

  /** Something happened to these defects: the Orcas of whoever has them on their list look whether it is for them. */
  function changed(numbers) {
    tell([...new Set(numbers.flatMap(known.whoSees))], 'feishu.project', {})
    look()
  }

  /** What this one is still to be told of, the oldest first. */
  function untoldTo(sub) {
    return known.untold(sub, Math.max(sub.onAt, now() - NEWS_FOR)).filter((change) => isFor(sub, change, known.sees))
  }

  /** As it is right before something goes out: while what was before it was on its way, somebody may have turned it off, chosen another group or bot, left the team, or lost the defect. */
  function stillTo(sub, change) {
    const current = isOn() ? known.sub(sub.id) : undefined
    return current?.isOn && current.address === sub.address && current.chat === sub.chat && current.bot === sub.bot && isFor(current, change, known.sees) ? current : null
  }

  /** Tells every group and address what it was not told of, as far as it is time for that. */
  function look() {
    if (!isOn()) return
    for (const sub of known.subsOn()) if (sub.kind !== 'session' && !going.has(sub.id) && isDue(sub)) void bring(sub)
  }

  function isDue(sub) {
    const at = now()
    if (sub.tries > 0) return sub.nextAt !== null && at >= sub.nextAt
    // What happened in that time is said together. It is counted from what was told last, not from what was sent there only to try it.
    const { at: toldAt } = known.lastTold(sub.id)
    return !sub.merged || toldAt === null || at - toldAt >= (sub.every ?? EVERY[0]) * MINUTE
  }

  /** One thing at a time to each: the same is not sent twice, whoever wants it sent. */
  function bring(sub) {
    if (!going.has(sub.id)) going.set(sub.id, bringAll(sub).finally(() => going.delete(sub.id)))
    return going.get(sub.id)
  }

  async function bringAll(sub) {
    const changes = untoldTo(sub)
    if (changes.length === 0) return
    if (sub.merged && sub.tries === 0 && now() - changes.at(-1).foundAt < SETTLED) return
    try {
      // People get many in one message; any other address gets one for each, so that a program has one thing at a time.
      if (sub.kind !== 'group' && !isFeishu(sub.address)) return await sendEach(sub, changes)
      const say = sub.kind === 'group' ? sayInGroup : sayToFeishu
      for (let first = 0; first < changes.length; first += LINES) if (await say(sub, changes.slice(first, first + LINES)) === 'unsure') return
    } catch (error) {
      failed(sub, error)
    }
  }

  /** The bot has other things to say there first, and Feishu may want it to wait: what this is, it asks when it is about to say it. @returns as `sayToFeishu` */
  async function sayInGroup(sub, changes) {
    let said = []
    const isUnsure = await toItsGroup(sub, () => {
      said = changes.filter((change) => stillTo(sub, change))
      return said.map(lineOf)
    }).then(() => false, unsure)
    noteTold(sub, said, said.map((change) => lineOf(change).text).join('\n'), isUnsure)
    return isUnsure ? 'unsure' : undefined
  }

  /** A group would read it twice, as nobody there knows one that it had. So it is not said again, and the line says that nobody knows. */
  function unsure(error) {
    if (error.code === 'unsure') return true
    throw error
  }

  async function toItsGroup(sub, lines, how) {
    if (!toGroup) throw new NotSent('no_bot', '还没有机器人')
    await toGroup({ ...(sub.chat ? { chat: sub.chat } : { person: sub.userId }), ...(sub.bot && { bot: sub.bot }), by: sub.userId, about: headOf(sub, now()), link: sub.link }, lines, how)
  }

  /** @returns {Promise<'unsure' | undefined>} `unsure`: nobody knows whether it got there. What comes after it waits, or nobody would read that */
  async function sayToFeishu(sub, changes) {
    const still = changes.filter((change) => stillTo(sub, change))
    if (still.length === 0) return undefined
    const said = { title: headOf(sub, now()), lines: still.map(lineOf) }
    const isUnsure = await post(sub, `${sub.id}-${still.at(-1).seq}`, forFeishu(said, sub.signKey)).then(() => false, unsure)
    noteTold(sub, still, [said.title, ...said.lines.map(({ text }) => text)].join('\n'), isUnsure)
    return isUnsure ? 'unsure' : undefined
  }

  async function sendEach(sub, changes) {
    let count = 0
    for (const change of changes) {
      const current = stillTo(sub, change)
      if (!current) continue
      const body = bodyOf(sub, change)
      await post(current, `${sub.id}-${change.seq}`, body)
      count++
      known.together(() => {
        known.noteTold(sub.id, change.seq, now())
        known.noteSent(sub.id, { at: now(), count, text: JSON.stringify(body, null, 2) })
      })
    }
  }

  function post(sub, id, body) {
    return send({ address: sub.address, signKey: sub.signKey, id, body, allowed: sub.isInner ? known.innerHosts() : [] })
  }

  function noteTold(sub, changes, text, isUnsure = false) {
    if (changes.length === 0) return
    known.together(() => {
      for (const { seq } of changes) known.noteTold(sub.id, seq, now())
      known.noteSent(sub.id, { at: now(), count: changes.length, text, isUnsure })
    })
  }

  /** Nothing of the address goes into the log: whoever has it can write into the group. */
  function failed(sub, error) {
    const isOurs = !isNotOurs(error)
    if (isOurs) log(`${sub.kind} ${sub.id}: ${error.stack}`)
    const after = error.code === 'gone' ? undefined : AGAIN_AFTER[sub.tries]
    unasked(log, () => known.noteFailed(sub.id, { at: now(), why: isOurs ? '服务器内部出错了' : error.message, nextAt: after === undefined ? null : now() + after }))
    if (after !== undefined && after < MINUTE) setTimeout(() => unasked(log, look), after).unref()
    // Whoever set it up sees it in 要做的 once it is not tried any more by itself, or for longer than a moment.
    if (sub.tries >= 1) tell([sub.userId], 'feishu.project', {})
  }

  /** What it looks like, said with no change to speak of. @throws {Error} why it did not get there */
  async function tryIt(sub) {
    const text = '以后这个迭代里有人退回、新指派、关掉时，会在这里说一声'
    if (sub.kind === 'group') await toItsGroup(sub, () => [{ text }], { alone: true })
    else await post(sub, `${sub.id}-try-${now()}`, isFeishu(sub.address) ? forFeishu({ title: headOf(sub, now()), lines: [{ text, link: sub.link }] }, sub.signKey) : { type: 'test', timestamp: new Date(now()).toISOString(), iteration: sub.name, text })
    known.noteSent(sub.id, { at: now(), count: 0, text })
  }

  /** All that did not get there, now. What is on its way already is waited for, and not sent beside it. */
  async function again(sub) {
    await going.get(sub.id)
    const current = known.sub(sub.id)
    if (!current?.isOn) return
    known.tryAgain(sub.id)
    await bring({ ...current, tries: 1 })
    const after = known.sub(sub.id)
    if (after?.failedSince) throw new NotSent('other', after.failedWhy)
    if (after?.isUnsure && after.lastAt !== current.lastAt) throw new NotSent('unsure', '发出去了，对方没有回话，不知道收到没有')
  }
}
