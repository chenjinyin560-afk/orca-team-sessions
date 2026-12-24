/** The four things that take long, as the worker does them: each says what came of it, or throws why not. */
import { setTimeout as sleep } from 'node:timers/promises'
import { isUnclear, ServerError } from '../../host/link.mjs'
import { settleShare } from '../../host/settle-share.mjs'
import type { Begins, Computers } from '../computers'
import { CLAUDE } from '../agents'
import type { Handing } from '../hand-to-session'
import type { Agent, Delivery, Session } from '../protocol'
import { mayBeDone, type Team } from '../team'
import { unsharedIn } from '../unshared'
import type { Copies } from '../session-circle/copies'
import type { Doers } from './jobs'
import { sayInOwn } from './own-words'
import type { WaitingMessages } from './waiting'
import { addedWords } from './writing'

/** Opening a closed session for a teammate's message takes a while. */
const MESSAGE_TIMEOUT = 110_000
const SHARE_TIMEOUT = 118_000
/** How often it is looked whether Claude has come to rest, for a message that waits. */
const LOOK_EVERY = 1_500
const TAKEN_BACK = '你不等了，这句话没有送出去'
const NOT_LATER = '这句话没有送进去，之后也不会再送'
const LOST = `等 Claude 停下来的时候，那台电脑断开了，${NOT_LATER}`
const NOT_KEPT = '这条排着，但没能在这台电脑上记下来：关掉 Orca 以后，要是它没送进去，不会退回给你'

/** A message that waits in the queue of Orca's chat, by its name there; and how it went to have it go before the others, if its author wanted that. */
type Queued = { id: string; first?: 'next' | 'not'; why?: string }
/** `addedFolder`: see `Computers.open`. */
type Sent = { repeated?: boolean; queued?: Queued; addedFolder?: string }
const added = ({ addedFolder }: Sent) => (addedFolder ? { told: addedWords(addedFolder) } : {})
/** For whoever wanted their message to go in now: why it waits all the same. */
const notFirst = ({ first, why }: Queued) => (first === 'next' ? '智能体这会儿收不了插进来的话。这条排到了最前，它一能收就送' : first === 'not' ? `没能插队，这条在后面排着：${why}` : '')

/** What kept a computer from being asked which program it runs is why nothing was shared. */
function notShared(error: Error): never {
  throw Object.assign(error, { message: `没有共享成功：${error.message}` })
}

/**
 * Why a message did not get in is said where the session is, without knowing who reads it: 主人 and 对方 are its owner. To
 * them that is 你, and to everybody else their name.
 */
export const inWordsFor = ({ mine, owner }: Pick<Session, 'mine' | 'owner'>, why: string) => (
  mine ? why.replace(/它的?主人|主人|对方/g, '你') : why.replace(/它的?主人|主人|对方/g, () => ` ${owner} `).replace(/^ /, '')
)

/** What a session is at, and of one that is on the server, whether a message may still get into it. */
type Resting = Pick<Session, 'state'> & Partial<Pick<Session, 'lastState' | 'disconnected' | 'ownerLeft' | 'owner' | 'mine' | 'canEdit'>>

/** `copies`: work that was given to this person goes on here; `hand`: puts something into the box for a session, see hand-to-session.ts. */
type Around = { copies: Copies; hand: (what: Handing) => Promise<unknown> }

export function workOf(team: Team, computers: Computers, waiting: Pick<WaitingMessages, 'add'>, { copies, hand }: Around): Doers {
  /** Here and not in the panel, which can be closed by the time that there is a copy. @returns why it is not in the box */
  const putInBox = (says: Pick<Handing, 'about' | 'words' | 'along'>, title: string, agent: Agent, place: NonNullable<Parameters<Begins>[0]>): Promise<string[]> => (
    hand({ ...says, title, into: { place: { agent, title, ...place } } }).then(() => [], (error: Error) => [`要对它说的话没能写进框里：${error.message}`])
  )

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
      if (session.ownerLeft) return `${session.owner} 已经离开团队，${NOT_LATER}`
      if (!session.mine && session.canEdit === false) return `${session.owner} 已经改成只能看，${NOT_LATER}`
      if (['idle', 'closed'].includes(session.state)) return ''
    }
  }

  return {
    /**
     * No id: nothing is shared yet, and its owner has to say that they want it all the same. A project's `.env` is gone;
     * or, with `oldProgram`, the computer's program could not tell and would share at once, so it is not asked to.
     */
    async share({ hostId, sessionId, access, confirmed = false }) {
      if (!confirmed && !(await computers.asksFirst(hostId).catch(notShared))) return { id: null, removed: 0, changed: 0, oldProgram: true }
      // When the answer is lost, nobody heard what the computer left out and what it counted in the folder: that is not known then.
      const { sharedId, ...counted } = await team.ask(hostId, 'share', { sessionId, access, askFirst: !confirmed }, SHARE_TIMEOUT)
        .catch(async (error: Error) => ({ sharedId: await settleShare(team.link, hostId, { sessionId, access }, error), removed: null, changed: null }))
      return { id: sharedId, ...counted }
    },
    async takeOver({ id, workspaceId, title, pass, says, left, ...how }) {
      const agent = how.agent ?? CLAUDE
      let [missing, isNoted]: [string[], boolean] = [[], false]
      const taken = await computers.takeOver(id, workspaceId, how, async (place) => {
        if (pass) await copies.begins(pass, agent, place)
        isNoted = place !== null
        // Before it is opened: where that does not work out, it can be opened by hand, and what is to be said is there.
        if (says && place) missing = await putInBox(says, title, agent, place)
      }).catch((error: Error) => {
        if (pass && !isNoted) void copies.ended(pass)
        throw error
      })
      if (pass) void (['no', 'ended'].includes(taken.handedOff?.began ?? '') ? copies.ended(pass) : copies.began(pass, agent, taken.place))
      // Here and not in the panel, as above.
      const notNoted = left ? await copies.took(left) : ''
      return { ...taken, warnings: [...taken.warnings, ...missing], ...(notNoted && { notNoted }) }
    },
    async connect({ place }, { at }) {
      await computers.connect(place, at)
      return null
    },
    /**
     * Never fails: what to do next depends on whether the message may have arrived. Its computer does not type it while
     * Claude is at work there and may ask its owner something. It waits here then, and not there, so that its author can
     * take it back, and that it never comes as a surprise once a broken connection is back.
     */
    async say(work, { waits, signal }): Promise<Delivery> {
      const { id, text, messageId, now } = work
      const own = unsharedIn(id)
      const send = (): Promise<Sent> => (
        own ? sayInOwn(team, computers, own, { text, messageId }, MESSAGE_TIMEOUT) : team.link.call('POST', `/api/sessions/${id}/messages`, { text, messageId, now, addsFolder: true }, { timeout: MESSAGE_TIMEOUT })
      )
      try {
        for (;;) {
          const sent = await send().catch((error: unknown) => {
            if (!(error instanceof ServerError) || error.code !== 'working') throw error
          })
          if (sent?.queued) {
            const isKept = signal.aborted || await waiting.add(work, sent.queued.id)
            return { outcome: 'queued', why: notFirst(sent.queued) || (isKept ? '' : NOT_KEPT), ...added(sent) }
          }
          if (sent) return { outcome: sent.repeated ? 'repeated' : 'sent', why: '', ...added(sent) }
          waits(true)
          const why = await untilAtRest(() => (own ? team.askOwn(own, 'session.state') : team.link.call('GET', `/api/sessions/${id}`)), signal)
          if (why) return { outcome: 'not_sent', why }
          waits(false)
        }
      } catch (error) {
        if (error instanceof ServerError && error.code === 'taken_back') return { outcome: 'taken_back', why: '' }
        const { message } = error as Error
        const session: Pick<Session, 'mine' | 'owner'> | null = own ? { mine: true, owner: '' } : await team.link.call('GET', `/api/sessions/${id}`, undefined, { timeout: 5_000 }).catch(() => null)
        return { outcome: mayBeDone(error) ? 'unsure' : 'not_sent', why: session ? inWordsFor(session, message) : message }
      }
    }
  }
}
