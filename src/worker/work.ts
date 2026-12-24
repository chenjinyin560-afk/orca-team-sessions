/** The four things that take long, as the worker does them: each says what came of it, or throws why not. */
import { settleShare } from '../../host/settle-share.mjs'
import type { Computers } from '../computers'
import type { Delivery, Session } from '../protocol'
import { mayBeDone, type Team } from '../team'
import type { Doers } from './jobs'

/** Opening a closed session for a teammate's message takes a while. */
const MESSAGE_TIMEOUT = 110_000
const SHARE_TIMEOUT = 118_000

/** What kept a computer from being asked which program it runs is why nothing was shared. */
function notShared(error: Error): never {
  throw Object.assign(error, { message: `没有共享成功：${error.message}` })
}

/**
 * Why a message did not get in is said where the session is, without knowing who reads it: 主人 and 对方 are its owner. To
 * them that is 你, and to everybody else their name.
 */
export const inWordsFor = ({ mine, owner }: Pick<Session, 'mine' | 'owner'>, why: string) => (
  mine ? why.replace(/它的主人|主人|对方/g, '你') : why.replace(/它的主人|主人|对方/g, () => ` ${owner} `).replace(/^ /, '')
)

export function workOf(team: Team, computers: Computers): Doers {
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
    takeOver: ({ id, workspaceId, agent, gets }) => computers.takeOver(id, workspaceId, agent, gets),
    async connect({ place }) {
      await computers.connect(place)
      return null
    },
    /** Never fails: what to do next depends on whether the message may have arrived. */
    async say({ id, text, messageId }): Promise<Delivery> {
      try {
        const { repeated } = await team.link.call('POST', `/api/sessions/${id}/messages`, { text, messageId }, { timeout: MESSAGE_TIMEOUT })
        return { outcome: repeated ? 'repeated' : 'sent', why: '' }
      } catch (error) {
        const { message } = error as Error
        const session: Session | null = await team.link.call('GET', `/api/sessions/${id}`, undefined, { timeout: 5_000 }).catch(() => null)
        return { outcome: mayBeDone(error) ? 'unsure' : 'not_sent', why: session ? inWordsFor(session, message) : message }
      }
    }
  }
}
