/**
 * What the chat of a session says that the files of its agent do not, or only later: from when to when each turn went on, and
 * the words that the agent is writing just now. The Orca of its owner tells of it for as long as somebody else has the session on
 * their screen. Nothing of it is written down. What a block is made of, `../blocks.mjs` says.
 */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { listFrom } from '../shares.mjs'

/** Whoever looks says so again every 30 seconds. */
const WATCHED = 75_000
/** For how long an Orca goes on telling after it was asked, and how long before the end of that it is asked again; one that had nothing to tell, after a moment. */
const [FOLLOWED, ASK_AGAIN, A_MOMENT] = [75_000, 40_000, 3_000]
/** An Orca that has not looked for this session before has to find its chat first. */
const ANSWERS = 20_000
const [MOST_TURNS, MOST_WORDS] = [500, 200_000]
/** How a turn ended, in Orca's own word for it. */
const IS_NAME = /^[a-zA-Z]{1,40}$/
const NOTHING = { turns: [], saying: null }

const timeIn = (value) => (Number.isFinite(value) && value > 0 ? value : undefined)
const turnFrom = ({ from, to, how }) => ({ from: timeIn(from), ...(timeIn(to) && { to }), ...(IS_NAME.test(how ?? '') && { how }) })
const sayingFrom = (saying) => (typeof saying?.text === 'string' && timeIn(saying.at) ? { at: saying.at, text: saying.text.slice(0, MOST_WORDS) } : null)

/** @type {import('../blocks.mjs').Block} */
export const chatNow = {
  name: 'chat-now',
  create({ store, live, access, tell, isOn, log }) {
    const app = { kind: 'app' }
    /** Session id -> what its owner's Orca told last, and until when it goes on telling. */
    const told = new Map()
    /** Session id -> the question to its owner's Orca that is not answered yet. */
    const asking = new Map()
    /** Session id -> person -> until when they look. */
    const watchers = new Map()
    const forget = (sessionId) => [told, watchers].forEach((all) => all.delete(sessionId))

    function look(user, session) {
      const people = watchers.get(session.id) ?? new Map()
      watchers.set(session.id, people.set(user.id, now() + WATCHED))
      const known = told.get(session.id)
      if (!known || known.hostId !== session.hostId || known.until - now() < ASK_AGAIN || (known.isNone && now() - known.at > A_MOMENT)) void follow(session)
      return known && known.until > now() ? { turns: known.turns, saying: known.saying } : NOTHING
    }

    function follow(session) {
      if (!isOn()) return
      if (!asking.has(session.id)) asking.set(session.id, askFor(session).catch((error) => log(error.stack)).finally(() => asking.delete(session.id)))
    }
    async function askFor({ id, ownerId, hostId, sourceId }) {
      // One that is not there, or whose plugin is from before this, has nothing to tell.
      const said = await live.call(`user:${ownerId}`, 'chat-now.follow', { hostId, sessionId: sourceId, sharedId: id, lasts: FOLLOWED }, { timeout: ANSWERS }).catch(() => ({ kind: 'none' }))
      const session = store.getSession(id)
      if (!session || session.hostId !== hostId || session.sourceId !== sourceId) return
      if (said?.kind === 'chat') takes(session, { ...said, hostId })
      else told.set(id, { ...NOTHING, hostId, isNone: true, at: now(), until: now() + FOLLOWED })
    }

    /** `turns` is there only where one is another one than before. */
    function takes(session, { hostId, turns, saying }) {
      if (hostId !== session.hostId) throw new Refusal(409, 'elsewhere', '这个会话已经换到另一台电脑上接着用了')
      const all = turns && listFrom(turns).slice(-MOST_TURNS).map(turnFrom).filter(({ from }) => from)
      const known = { turns: all ?? told.get(session.id)?.turns ?? [], saying: sayingFrom(saying), hostId, at: now(), until: now() + FOLLOWED }
      told.set(session.id, known)
      const people = watchers.get(session.id) ?? new Map()
      for (const [userId, until] of people) if (until < now()) people.delete(userId)
      tell([...people.keys()].filter((userId) => store.roleOf(userId, session)), 'chat-now.said', { sessionId: session.id, ...(all && { turns: all }), saying: known.saying })
      return { isWatched: people.size > 0 }
    }

    return {
      routes: [
        ['GET', '/api/chat-now/:id', app, ({ user, params }) => look(user, access.allowed(user, params.id, 'view'))],
        ['PUT', '/api/chat-now/:id', app, ({ user, params, body }) => takes(access.allowed(user, params.id, 'owner'), body)]
      ],
      deleted: ({ id }) => forget(id)
    }
  }
}
