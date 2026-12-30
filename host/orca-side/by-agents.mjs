/**
 * What an agent of this person's does here with the command `orca`: it finds colleagues' sessions (`agent list`), reads one (`agent read`) and writes into it
 * (`orchestration send --on 团队会话`). It may do what this person may, in the same way as if they had typed it, and in front of what it writes stands that an agent
 * wrote it. Of whoever answers there nothing comes back by itself: the agent there is a colleague's, and knows nothing of a mail.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { agentOf } from '../agents.mjs'
import { Refused } from './quiet.mjs'

/** An Orca asks a machine for these before it sends one of its agents' words there: orchestration/peer-mail in its source. */
export const MAIL_CAPABILITIES = ['orchestration.peer-mail.v1', 'orchestration.peer-mail-types.v1']
const PREFIX = 'orca_session_id:'
/** An Orca waits 15 seconds for whether something arrived, and 35 for whether there is mail. */
const ANSWERS_WITHIN = 10_000
const NO_MAIL = 20_000
/** So much of one message is read at once. */
const LONGEST = 8_000

/**
 * @param {object} about
 * @param {ReturnType<typeof import('./contents.mjs').createContents>} about.contents
 * @param {() => { key: string, name: string, colleague: { name: string }, sessions: object[] }[]} about.projects
 * @param {(id: string) => object} about.need the session of that name, or it is refused @param {(session: object) => Promise<void> | undefined} about.opened @param {(sessionId: string) => void} about.left
 * @param {(session: object) => string} about.lineOf what it is at, in a line @param {(sessionId: string) => string} about.paneOf @param {string} about.machine
 */
export function createForAgents({ contents, projects, need, opened, left, lineOf, paneOf, machine }) {
  const refuse = (why) => { throw new Refused('invalid_argument', why) }
  const sessionOf = (id) => need(String(id ?? '').trim().replace(PREFIX, ''))
  const isAtWork = ({ state, isLost }) => state === 'working' && !isLost
  const stateOf = (session) => (isAtWork(session) ? 'working' : session.state === 'waiting' ? 'waiting' : 'done')
  const rowOf = (session, { key, name, colleague }) => ({
    orcaSessionId: session.id, kind: 'chat', agent: session.agent, state: stateOf(session), worktreeId: key, workspace: name, repo: colleague.name, paneKey: paneOf(session.id),
    title: session.title, lastAssistantMessage: lineOf(session), updatedAt: session.at
  })
  const rows = () => projects().flatMap((project) => project.sessions.filter(({ isGone }) => !isGone).map((session) => rowOf(session, project)))

  return {
    'agent.list': ({ worktreeId, state }) => ({ agents: rows().filter((one) => (!worktreeId || one.worktreeId === worktreeId) && (!state || one.state === state)), truncated: false, hostScope: { hostIds: [machine], omittedHostIds: [] } }),
    'agent.show'({ id }) {
      const session = sessionOf(id)
      return { orcaSessionId: session.id, kind: 'chat', places: rows().filter(({ orcaSessionId }) => orcaSessionId === session.id) }
    },
    async 'agent.read'({ id, limit = 20 }) {
      const session = sessionOf(id)
      await opened(session)
      const all = session.items.flatMap(entryOf)
      const state = !session.isLost && ['working', 'idle'].includes(session.state) && stateOf(session)
      left(session.id)
      return { orcaSessionId: session.id, kind: 'chat', agent: session.agent, source: 'chat', entries: all.slice(-limit), limited: all.length > limit || Boolean(session.hasOlder), ...(state && { state }) }
    },
    'orchestration.peerMailDeliver': deliver,
    /** Nothing ever comes back from here: the Orca that asks is kept waiting for as long as it said, or it would ask again at once. */
    async 'orchestration.peerMailPull'({ waitMs = 0 }) {
      await sleep(Math.min(Math.max(Number(waitMs) || 0, 0), NO_MAIL), null, { ref: false })
      return { items: [] }
    },
    'orchestration.peerMailAck': ({ acknowledgments = [] }) => ({ acknowledged: acknowledgments.length })
  }

  /** What an agent sent, as a message of this person's. It has one name from there to the server, so that it goes in once, however often it is brought. */
  async function deliver({ messageId, to, type, subject = '', body = '', sender }) {
    if (!String(to).startsWith(PREFIX)) refuse(`这里只能发给同事的会话，--to 要写 ${PREFIX}…，用 orca agent list --environment ${machine} 找。没有发出去。`)
    if (type === 'question') refuse('同事的会话不会自己回信，所以收不了 --type question。改用 --type status 再发一次，过一会儿用 orca agent read 看它怎么答。没有发出去。')
    const session = sessionOf(to)
    const said = [subject, body].map((one) => String(one).trim()).filter((one, nth, all) => one && all.indexOf(one) === nth).join('\n\n')
    if (!said) refuse('没有写要说的话。没有发出去。')
    const goes = (async () => {
      await opened(session)
      await contents.say(session, `（我的 ${sender?.agent ? agentOf(sender.agent).name : 'AI'} 代发）\n${said}`, messageId)
    })().finally(() => left(session.id))
    const isLate = await Promise.race([goes, sleep(ANSWERS_WITHIN, true, { ref: false })]).catch(({ message }) => refuse(message))
    goes.catch(() => {}) // later than that, why it did not get there stands under the conversation
    const own = contents.waiting(session).find(({ clientMessageId }) => clientMessageId === messageId)
    const what = isLate || own?.state === 'unsure' ? '还不知道送到没有，不要重发。' : own?.state === 'waits' ? `${session.owner} 的会话正忙，这句先排着，轮到了就送进去。` : '已经送进去了。'
    const message = `${what}它的回答不会自己传回来，过一会儿用 orca agent read ${PREFIX}${session.id} --environment ${machine} 看。`
    return { message: { id: messageId, to }, warnings: [{ code: 'recipient_delivery_held', recipient: to, message }] }
  }
}

/** A row of a conversation as `orca agent read` has them: what was said, and which steps were taken, without what came out of them. */
function entryOf({ body }) {
  if (body.kind === 'tool-call') return [{ kind: 'tool', name: body.name, state: body.state }]
  if (body.kind === 'status') return [{ kind: 'status', text: body.text }]
  if (body.kind !== 'message') return []
  const text = body.blocks.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n')
  return text ? [{ kind: 'message', role: body.role, text: text.slice(0, LONGEST), ...(text.length > LONGEST && { shortened: true }) }] : []
}
