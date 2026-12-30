/**
 * What the Orcas of colleagues say of their chats while somebody here looks at one: from when to when each turn went on, and what the agent
 * is writing just now (server/chat-now/). It is put on the session as `now`, and rows.mjs draws it with what the server has of the conversation.
 */

/** The server takes it that somebody looks for a little more than a minute after they asked last. */
const LOOKS = 30_000
/** One that is in no chat, or was in none a moment ago, is asked for this often while something is said in it: by then it can be in one. */
const SOONER = 5_000

/**
 * @param {object} about
 * @param {import('../link.mjs').ServerLink} about.link @param {(session: object) => void} about.redraw @param {(what: { sessionId: string }) => void} about.changed
 */
export function createChatNow({ link, redraw, changed }) {
  /** Those that somebody has on their screen. @type {Map<string, { session: object, readAt: number, timer?: NodeJS.Timeout }>} */
  const seen = new Map()
  return { looksAt, leaves, takes, again, mayHaveBegun, stop: () => { for (const id of [...seen.keys()]) leaves({ id }) } }

  function looksAt(session) {
    if (seen.has(session.id)) return
    seen.set(session.id, { session, readAt: 0 })
    void read(session)
  }

  function leaves({ id }) {
    const one = seen.get(id)
    if (!one) return
    clearTimeout(one.timer)
    seen.delete(id)
    one.session.now = undefined
  }

  /** Whatever was told meanwhile was missed, or there may be something to tell of one that had nothing before. */
  function again(session) {
    for (const one of session ? [session] : [...seen.values()].map((each) => each.session)) if (seen.has(one.id)) void read(one)
  }

  function mayHaveBegun(session) {
    const one = seen.get(session.id)
    if (one && !session.now && Date.now() - one.readAt > SOONER) void read(session)
  }

  async function read(session) {
    const one = seen.get(session.id)
    one.readAt = Date.now()
    clearTimeout(one.timer)
    const said = await link.call('GET', `/api/chat-now/${encodeURIComponent(session.sharedId)}`).catch(() => null) // a server from before has none
    if (seen.get(session.id) !== one) return
    if (said) takes(session, said)
    clearTimeout(one.timer)
    one.timer = setTimeout(() => void read(session), LOOKS)
    one.timer.unref?.()
  }

  /** `turns` is there only where one is another one than before. */
  function takes(session, { turns, saying = null }) {
    if (!seen.has(session.id) || session.isGone) return
    const before = session.now
    const now = { turns: turns ?? before?.turns ?? [], saying }
    if (JSON.stringify(now) === JSON.stringify(before ?? { turns: [], saying: null })) return
    session.now = now
    redraw(session)
    changed({ sessionId: session.id })
  }
}
