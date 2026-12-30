/**
 * Tells the team server what a chat of this person's own says that the files of its session do not, or only later: from when to when each turn
 * went on, and the words that the agent is writing just now, for as long as a colleague has the session on their screen. Orca tells of a change
 * to nobody but its own windows, so the end of the chat is read again and again meanwhile (`agentSession.history`, as the window does), which
 * takes Orca a few milliseconds. What the agent thinks is not told.
 */
import { ServerError } from '../../host/link.mjs'
import { wentWrong } from '../../host/reports/why.mjs'
import { sourceOf } from '../agents'
import { OrcaChats, ORCA } from '../orca-chats'
import { NotHereError } from '../queue-keeper'
import type { WorkerPage } from '../worker/pages'
import type { Parts } from '../worker/parts'
import { sayingIn, turnsIn, type Page, type Saying, type Turn } from './rows'

/** How often the end of a chat is read while its agent is at work, and while it rests; again after so long, when that did not work, and so many times. */
const [AT_WORK, AT_REST, AFTER_TROUBLE, TRIES] = [400, 1_500, 5_000, 3]
/** So many rows are read the first time, for the turns of before, and then each time. Orca gives 200 at most, and refuses whoever asks for more. */
const [FIRST, NEXT] = [200, 12]
const LIMIT = 10_000
/** What was written whole stands in the files of the session after a moment. If it does not after so long, it is told no longer: it would stand there twice. */
const WRITTEN = 4_000
/** That a chat has the session still is asked for again after so long, where Orca does not say it with the rows. */
const SURE_FOR = 60_000

type Which = { hostId: string; sessionId: string; sharedId: string }
type History = { page: Page; providerSession?: { id: string } | null }
type Followed = Which & { chatId: string; until: number; turns: Map<string, Turn>; told: string; saying: Saying; written: { text: string; at: number } | null; sure: { has: string | null; at: number } | null; failures: number; timer?: ReturnType<typeof setTimeout> }

/** Tests have their own. */
export const TOOLS = { ask: ORCA.askRuntime, askOrca: ORCA.askOrca }
const followed = new Map<string, Followed>()

export const chatNow: WorkerPage = {
  name: 'chat-now',
  answer() {},
  calls: { 'chat-now.follow': (params, parts) => follow(params as unknown as Which & { lasts: number }, parts) },
  stop() {
    for (const one of [...followed.values()]) end(one)
  }
}

async function follow({ lasts, ...which }: Which & { lasts: number }, parts: Parts): Promise<{ kind: 'chat'; turns: Turn[]; saying: Saying } | { kind: 'none' }> {
  const until = Date.now() + lasts
  const known = followed.get(which.sharedId)
  if (known && known.sessionId === which.sessionId && known.hostId === which.hostId) {
    known.until = until
    return { kind: 'chat', turns: [...known.turns.values()], saying: known.saying }
  }
  if (known) end(known)
  if (!(await parts.computers.reached()).has(which.hostId)) throw new NotHereError('这个会话不在这个 Orca 连得到的电脑上')
  const chat = await chatsOf(parts).which(sourceOf(which.sessionId).id)
  if (!chat) return { kind: 'none' }
  const one: Followed = { ...which, chatId: chat.id, until, turns: new Map(), told: '', saying: null, written: null, sure: null, failures: 0 }
  const isAtWork = await look(one, parts, FIRST)
  if (isAtWork === null) return { kind: 'none' }
  one.told = JSON.stringify([...one.turns.values()])
  followed.set(which.sharedId, one)
  lookSoon(one, parts, isAtWork ? AT_WORK : AT_REST)
  return { kind: 'chat', turns: [...one.turns.values()], saying: one.saying }
}

const chatsOf = ({ orca }: Parts) => new OrcaChats({ askOrca: TOOLS.askOrca, askRuntime: TOOLS.ask }, orca.log)
const isStill = (one: Followed) => followed.get(one.sharedId) === one
function end(one: Followed): void {
  clearTimeout(one.timer)
  if (isStill(one)) followed.delete(one.sharedId)
}
function lookSoon(one: Followed, parts: Parts, wait: number): void {
  one.timer = setTimeout(() => void goOn(one, parts), wait)
}

async function goOn(one: Followed, parts: Parts): Promise<void> {
  let wait = AFTER_TROUBLE
  try {
    const before = JSON.stringify(one.saying)
    const isAtWork = await look(one, parts, NEXT)
    if (!isStill(one)) return
    const turns = JSON.stringify([...one.turns.values()])
    if (turns !== one.told || JSON.stringify(one.saying) !== before) {
      await parts.team.link.call('PUT', `/api/chat-now/${one.sharedId}`, { hostId: one.hostId, saying: one.saying, ...(turns !== one.told && { turns: [...one.turns.values()] }) })
      one.told = turns
    }
    if (isAtWork === null) return end(one)
    one.failures = 0
    wait = isAtWork ? AT_WORK : AT_REST
  } catch (error) {
    // It does not have the session any more, or wants to hear nothing of it.
    if (error instanceof ServerError && error.status >= 400 && error.status < 500) return end(one)
    if (one.failures++ === 0) wentWrong(parts.orca.log, `没能报上会话 ${one.sessionId} 正在说的话`, error)
    if (one.failures === TRIES) return end(one)
  }
  if (!isStill(one)) return
  if (one.until > Date.now()) lookSoon(one, parts, wait)
  else end(one)
}

/** Reads the end of the chat. @returns whether its agent is at work; null once the chat has another session, of which nothing is told */
async function look(one: Followed, parts: Parts, limit: number): Promise<boolean | null> {
  const { page, providerSession } = await TOOLS.ask<History>('agentSession.history', { sessionId: one.chatId, direction: 'tail', limit }, LIMIT)
  if (!await hasStill(one, parts, providerSession?.id ?? null)) {
    one.saying = null
    return null
  }
  for (const [id, turn] of turnsIn(page)) one.turns.set(id, turn)
  const saying = sayingIn(page)
  if (saying && one.written?.text !== saying.text) one.written = { text: saying.text, at: one.written || saying.isOpen ? Date.now() : saying.at }
  const isOver = !saying || (!saying.isOpen && Date.now() - one.written!.at > WRITTEN)
  const text = isOver ? null : parts.team.wordsForOthers(one.hostId, one.sessionId, saying.text)
  one.saying = saying && text ? { at: saying.at, text } : null
  return page.latestTurn?.turn.state === 'running'
}

/** After /clear a chat goes on with another session, which nobody shared: nothing that is said there may get to anybody. Orca names the session with the rows; where that is another name, or none, it is asked which chat has this one. */
async function hasStill(one: Followed, parts: Parts, has: string | null): Promise<boolean> {
  const { id } = sourceOf(one.sessionId)
  if (has === id) return true
  if (one.sure && one.sure.has === has && Date.now() - one.sure.at < SURE_FOR) return true
  if ((await chatsOf(parts).which(id))?.id !== one.chatId) return false
  one.sure = { has, at: Date.now() }
  return true
}
