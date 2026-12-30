/**
 * What waits for its turn in the sessions that somebody has on their screen, for Orca's own list 排队的消息: everybody's words, whose each is, in the order in
 * which they go in. The queue is that of the Orca of the session's owner; the team server knows it for as long as somebody looks, and says when it is another
 * one (server/queues.mjs). What this person wrote here themselves stands in the conversation already, with how many go in before it.
 */
import { wordsOf } from './acts.mjs'

/** The server takes it that somebody looks for a little more than a minute after they asked last (server/told-queues.mjs). */
const LOOKS = 30_000
const NOTHING = { cards: [], pause: null }
/** Why Orca holds all of them back, in the words that it has for that. */
const PAUSES = ['stopped', 'failed', 'restarted']
const DOES = { delete: '删掉这条', now: '马上送这条' }

/**
 * @param {object} about
 * @param {import('../link.mjs').ServerLink} about.link @param {{ id: string }} about.me
 * @param {Pick<ReturnType<typeof import('./contents.mjs').createContents>, 'waiting' | 'isBehind' | 'remark'>} about.contents
 * @param {(what: { sessionId: string }) => void} about.changed
 */
export function createQueues({ link, me, contents, changed }) {
  /** Session -> what is known of its queue while somebody looks at it. @type {Map<string, { session: object, entries: object[], isReading: boolean, isStale: boolean, timer?: NodeJS.Timeout }>} */
  const seen = new Map()
  const path = ({ sharedId }, rest = '') => `/api/sessions/${encodeURIComponent(sharedId)}/queue${rest}`
  /** Whose it is, in front of it as in the conversation; nothing in front of what this person wrote. */
  const textOf = ({ by, from, text }) => `${by?.id === me.id ? '' : `${by?.name ?? (from === 'automation' ? '自动化' : '别的智能体')}：`}${text ?? '（这里看不到写的是什么）'}`
  return { looksAt, leaves, heard, heardAll, act, of: ({ queue, isGone }) => (isGone || !queue ? NOTHING : queue), stop: () => { for (const id of [...seen.keys()]) leaves({ id }) } }

  /** It is on a screen from now on. */
  function looksAt(session) {
    if (!seen.has(session.id)) seen.set(session.id, { session, entries: [], isReading: false, isStale: false })
    void read(session)
  }

  /** And on none any more. */
  function leaves({ id }) {
    const one = seen.get(id)
    if (!one) return
    clearTimeout(one.timer)
    seen.delete(id)
    one.session.queue = undefined
  }

  /** The server says that it is another one; or whether it was meanwhile, nobody has heard. */
  function heard(session) {
    if (seen.has(session.id)) void read(session)
  }
  function heardAll() {
    for (const { session } of seen.values()) void read(session)
  }

  async function read(session) {
    const one = seen.get(session.id)
    if (!one) return
    if (one.isReading) return void (one.isStale = true)
    clearTimeout(one.timer)
    Object.assign(one, { isReading: true, isStale: false })
    const said = await link.call('GET', path(session)).catch((error) => (['no_route', 'not_found'].includes(error.code) ? { kind: 'none' } : null)) // else what was known stands there until it can be read
    one.isReading = false
    if (seen.get(session.id) !== one) return
    if (said && said.kind !== 'reading') takes(one, said)
    if (one.isStale) return void read(session)
    one.timer = setTimeout(() => void read(session), LOOKS)
    one.timer.unref?.()
  }

  function takes(one, { entries = [], paused = null }) {
    const { session } = one
    const own = contents.waiting(session)
    const isInChat = ({ id, sentAs }) => own.some(({ waitsAs, clientMessageId }) => (waitsAs !== undefined && waitsAs === id) || clientMessageId === sentAs)
    one.entries = entries
    entries.forEach((entry, nth) => { if (isInChat(entry)) contents.isBehind(session, entry, nth) })
    const cards = entries.map((entry, position) => ({ entry, position })).filter(({ entry }) => !isInChat(entry))
      .map(({ entry, position }) => ({ messageId: entry.id, position, state: 'waiting', body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: textOf(entry) }] } }))
    const queue = { cards, pause: entries.length > 0 && PAUSES.includes(paused) ? { reason: paused } : null }
    if (JSON.stringify(queue) === JSON.stringify(session.queue ?? NOTHING)) return
    session.queue = queue
    changed({ sessionId: session.id })
  }

  function whyNot({ owner }, { by }, what) {
    if (by?.id === me.id) return `现在不能${DOES[what]}。`
    return by && by.name !== owner ? `这条是 ${by.name} 写的，只有写的人和 ${owner} 能动。` : `这条是 ${owner} 的，只有 ${owner} 本人能动。`
  }

  /**
   * Somebody pressed on one of them: `delete`, or `now` to have it go in before the others. The server decides who may: everybody with their own, and the session's owner.
   * @returns {Promise<{ value: object } | { why: string }>} `why`: also a line under the conversation, as Orca does not show why something was refused
   */
  async function act(session, id, what) {
    const entry = seen.get(session.id)?.entries.find((one) => one.id === id)
    const refuses = (why) => {
      contents.remark(session, why)
      return { why }
    }
    if (!entry) return refuses('这条已经不在排队里了。')
    if (!entry.may?.includes(what)) return refuses(whyNot(session, entry, what))
    try {
      await link.call('POST', path(session, '/acts'), { act: what, id, version: entry.version })
      void read(session)
      return { value: what === 'delete' ? { deleted: true } : {} }
    } catch (error) {
      void read(session)
      return refuses(`没能${DOES[what]}：${wordsOf(error, session)}`)
    }
  }
}
