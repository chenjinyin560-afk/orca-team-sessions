/** Which session the work of a colleague goes on in: the server is told before anything is opened in it, so that there is one alone, and it can be given back from there. */
import type { OrcaWorkerApi } from 'orca/worker'
import { ServerError } from '../../host/link.mjs'
import { sourceIdOf } from '../agents'
import type { SessionFinder } from '../hands/finder'
import type { Agent, TakenOver, Work } from '../protocol'
import type { Team } from '../team'

/** A hand-over, as the server calls it, and its leave to make the copy. */
type Given = NonNullable<Extract<Work, { kind: 'takeOver' }>['pass']>
/** What is known of the copy before it is opened: which session it is, or null where an agent begins anew. */
type Copy = Extract<TakenOver['place'], { hostId: string }> | null

/** With these the server says that nothing is to be gone on with here. */
const OVER = ['not_found', 'over', 'copied']

export type Copies = ReturnType<typeof noteCopies>

export function noteCopies({ orca, team, finder }: { orca: OrcaWorkerApi; team: Team; finder: SessionFinder }, tell: () => void) {
  const say = async ({ id, permit }: Given, copy: { sourceId?: string; begins?: true }): Promise<void> => {
    await team.link.call('POST', `/api/session-circle/passes/${id}/copy`, { permit, ...copy })
    tell()
  }
  const orLog = (saying: Promise<void>) => saying.catch((error: Error) => orca.log(`没有记下交接过来的事在哪个会话里：${error.message}`))

  async function name(given: Given, agent: Agent, place: Parameters<SessionFinder['find']>[0]): Promise<void> {
    const session = await finder.find(place, agent.kind)
    if (session) await say(given, { sourceId: sourceIdOf(agent, session.sessionId) })
    else orca.log('没能找到交接过来的事在哪个会话里：在“待办”里也能交回')
  }

  return {
    /** @throws when it is not to be opened: another computer goes on with it, or the server cannot be asked whether one does */
    async begins(given: Given, agent: Agent, copy: Copy): Promise<void> {
      await say(given, copy ? { sourceId: sourceIdOf(agent, copy.session.sessionId) } : { begins: true }).catch((error: Error) => {
        // Taken back meanwhile, or at another computer already: then there is nothing to press once more.
        const isOver = error instanceof ServerError && OVER.includes(error.code)
        throw new Error(`还没有打开：${error.message}${isOver ? '' : '。再点一次“接着做”'}`, { cause: error })
      })
    },
    /** An agent began anew with it: which session that is, is found by and by. */
    async began(given: Given, agent: Agent, place: TakenOver['place']): Promise<void> {
      if (place && !('session' in place)) await orLog(name(given, agent, place))
    },
    /** There is none after all. */
    ended: (given: Given) => orLog(say(given, {})),
    /** This person goes on with a session of somebody who left. @returns why the server has not heard that; '' when it has */
    async took(left: string): Promise<string> {
      return team.link.call('POST', `/api/session-circle/left/${left}`, { what: 'taken' }).then(tell).then(() => '', (error: Error) => error.message)
    }
  }
}
