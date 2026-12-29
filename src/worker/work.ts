/** The four things that take long, as the worker does them: each says what came of it, or throws why not. */
import { setTimeout as sleep } from 'node:timers/promises'
import { isUnclear, ServerError } from '../../host/link.mjs'
import { settleShare } from '../../host/settle-share.mjs'
import type { Computers } from '../computers'
import type { Delivery, Session } from '../protocol'
import { mayBeDone, type Team } from '../team'
import { unsharedIn } from '../unshared'
import { bring } from './bringing'
import type { Doers, Waiting } from './jobs'
import { sayInOwn } from './own-words'
import type { WaitingMessages } from './waiting'
import { addedWords } from './writing'

/** Opening a closed session for a teammate's message takes a while. */
const MESSAGE_TIMEOUT = 110_000
const SHARE_TIMEOUT = 118_000
/** How often it is looked whether Claude has come to rest, for a message that waits. */
const LOOK_EVERY = 1_500
/** So long nothing more of a session came: its computer does not bring any now. */
const NOTHING_COMES = 2 * 60_000
const JOINED = '这句话已经送进去了，不过当时主人正在打字，两边的字连成了一句。看一眼对话，意思不对的话再说一句'
const TAKEN_BACK = '你不等了，这句话没有送出去'
const NOT_LATER = '这句话没有送进去，之后也不会再送'
const LOST = `等 Claude 停下来的时候，那台电脑断开了，${NOT_LATER}`
const NOT_KEPT = '这条排着，但没能在这台电脑上记下来：关掉 Orca 以后，要是它没送进去，不会退回给你'

/** A message that waits in the queue of Orca's chat, by its name there; and how it went to have it go before the others, if its author wanted that. */
type Queued = { id: string; first?: 'next' | 'not'; why?: string }
/** `addedFolder`: see `Computers.open`. `joined`: it is one message there with what the session's owner was typing. */
type Sent = { repeated?: boolean; queued?: Queued; addedFolder?: string; joined?: boolean }
const added = ({ addedFolder }: Sent) => (addedFolder ? { told: addedWords(addedFolder) } : {})
/** For whoever wanted their message to go in now: why it waits all the same. */
const notFirst = ({ first, why }: Queued) => (first === 'next' ? '智能体这会儿收不了插进来的话。这条排到了最前，它一能收就送' : first === 'not' ? `没能插队，这条在后面排着：${why}` : '')

/**
 * Why a message did not get in is said where the session is, without knowing who reads it: 主人 and 对方 are its owner. To
 * them that is 你, and to everybody else their name.
 */
export const inWordsFor = ({ mine, owner }: Pick<Session, 'mine' | 'owner'>, why: string) => (
  mine ? why.replace(/它的?主人|主人|对方/g, '你') : why.replace(/它的?主人|主人|对方/g, () => ` ${owner} `).replace(/^ | $/g, '')
)

/** The same where only the session is known. While that cannot be asked for, it is said as it came. */
export async function inTheirWords(team: { link: Pick<Team['link'], 'call'> }, id: string, why: string): Promise<string> {
  const session: Pick<Session, 'mine' | 'owner'> | null = unsharedIn(id) ? { mine: true, owner: '' } : await team.link.call('GET', `/api/sessions/${id}`, undefined, { timeout: 5_000 }).catch(() => null)
  return session ? inWordsFor(session, why) : why
}

/** What a session is at, and of one that is on the server, whether a message may still get into it. */
type Resting = Pick<Session, 'state'> & Partial<Pick<Session, 'lastState' | 'disconnected' | 'owner' | 'mine' | 'canEdit'>>

export function workOf(team: Team, computers: Computers, waiting: Pick<WaitingMessages, 'add'>): Doers {
  /** @returns why the message is not sent any more, or '' once Claude rests, or has ended */
  async function untilAtRest(look: () => Promise<Resting>, signal: AbortSignal): Promise<string> {
    for (;;) {
      await sleep(LOOK_EVERY, undefined, { signal }).catch(() => {})
      if (signal.aborted) return TAKEN_BACK
      // While this computer cannot reach the server, nobody knows; it goes on waiting then.
      const session = await look().catch((error: ServerError) => {
        if (!isUnclear(error)) throw error
      })
      if (signal.aborted) return TAKEN_BACK // meanwhile
      if (!session) continue
      // One that was disconnected is said to be closed. Its words are not to turn up there later, nor on the computer where the session goes on.
      if (session.lastState || session.disconnected) return LOST
      if (!session.mine && session.canEdit === false) return `${session.owner} 已经改成只能看，${NOT_LATER}`
      if (['idle', 'closed'].includes(session.state)) return ''
    }
  }

  /** All of a session is gone on with: where its computer still brings what was said before, this waits for that, as long as more of it comes. */
  async function untilAllIsThere(id: string, { stands, signal }: Pick<Waiting, 'stands' | 'signal'>): Promise<void> {
    if (unsharedIn(id)) return
    let [messages, since] = [-1, Date.now()]
    for (;;) {
      const session: Session = await team.link.call('GET', `/api/sessions/${id}`)
      if (session.earlier !== 'coming') return stands({})
      if (session.messages !== messages) [messages, since] = [session.messages ?? 0, Date.now()]
      else if (Date.now() - since > NOTHING_COMES) throw new Error(`更早的对话还没传完，${session.mine ? '它那台电脑' : `${session.owner} 的电脑`}这会儿没有在传，可能没连着。等它传完再接管`)
      stands({ waits: true })
      await sleep(LOOK_EVERY, undefined, { signal }).catch(() => {})
      if (signal.aborted) throw new Error('你不等了，没有接管')
    }
  }

  return {
    async share({ hostId, sessionId, access }) {
      // When the answer is lost, nobody heard what the computer counted in the folder: that is not known then.
      const { sharedId, changed, unpushed, pushed } = await team.ask(hostId, 'share', { sessionId, access }, SHARE_TIMEOUT)
        .catch(async (error: Error) => ({ sharedId: await settleShare(team.link, hostId, { sessionId, access }, error), changed: null }))
      return { id: sharedId, changed, ...(pushed !== undefined && { unpushed, pushed }) }
    },
    async takeOver({ id, workspaceId, title: _, ...how }, waiting) {
      await untilAllIsThere(id, waiting)
      return computers.takeOver(id, workspaceId, how)
    },
    async connect({ place }, { at }) {
      await computers.connect(place, at)
      return null
    },
    /**
     * Never fails: what to do next depends on whether the message may have arrived. Its computer does not type it while
     * Claude is at work there and may ask its owner something. It waits here then, and not there, so that its author can
     * take it back, and that it never comes as a surprise once a broken connection is back. While this computer cannot
     * reach the server, it waits here as well: see `bring`.
     */
    async say(work, { stands, signal }): Promise<Delivery> {
      if (signal.aborted) return { outcome: 'not_sent', why: TAKEN_BACK } // while another one went first
      const { id, text, messageId, now, ago } = work
      const own = unsharedIn(id)
      const send = (cut: AbortSignal): Promise<Sent> => {
        const how = { timeout: MESSAGE_TIMEOUT, signal: cut }
        return own ? sayInOwn(team, computers, own, { text, messageId, ...(ago !== undefined && { ago }) }, how) : team.link.call('POST', `/api/sessions/${id}/messages`, { text, messageId, now, ago, addsFolder: true }, how)
      }
      try {
        for (;;) {
          // Into a session of this very computer that is on no server they go without one.
          const sent = await (own?.hostId === null ? send(signal) : bring(team.link, send, { messageId, to: own ? `${own.hostId} ${own.sourceId}` : id, stands, signal })).catch((error: unknown) => {
            if (!(error instanceof ServerError) || error.code !== 'working') throw error
          })
          if (sent?.queued) {
            const isKept = signal.aborted || await waiting.add(work, sent.queued.id)
            return { outcome: 'queued', why: notFirst(sent.queued) || (isKept ? '' : NOT_KEPT), ...added(sent) }
          }
          if (sent) return { outcome: sent.repeated ? 'repeated' : 'sent', why: sent.joined ? await inTheirWords(team, id, JOINED) : '', ...added(sent) }
          stands({ waits: true })
          const why = await untilAtRest(() => (own ? team.askOwn(own, 'session.state') : team.link.call('GET', `/api/sessions/${id}`)), signal)
          if (why) return { outcome: 'not_sent', why, ...(why === LOST && { isAway: true }) }
          stands({})
        }
      } catch (error) {
        if (error instanceof ServerError && error.code === 'taken_back') return { outcome: 'taken_back', why: '' }
        if (signal.aborted && !mayBeDone(error)) return { outcome: 'not_sent', why: TAKEN_BACK }
        const { message, code } = error as Error & { code?: string }
        return { outcome: mayBeDone(error) ? 'unsure' : 'not_sent', why: await inTheirWords(team, id, message), ...(code === 'withdrawn' && { isTakenOut: true }), ...(code === 'offline' && { isAway: true }), ...(code === 'lost' && { isLost: true }) }
      }
    }
  }
}
