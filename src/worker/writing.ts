/**
 * Whether this person may write into a session, and why not: decided here, for every session the panel is told of, so
 * that the panel only puts it into words. A server from before says less about a session; what it does not say is not so.
 */
import type { Composer, NoBox, Session } from '../protocol'

type Asked = Pick<Session, 'mine' | 'canEdit' | 'state' | 'ownerLeft' | 'disconnected'>

const none = (why: NoBox): Composer => ({ kind: 'none', why })

/**
 * No message reaches the session of someone who has left, or a computer that was disconnected, whatever was allowed
 * before. An agent that waits for its owner to allow a step takes nothing meanwhile, from its owner neither.
 */
export function composerOf({ mine, canEdit, state, ownerLeft, disconnected }: Asked): Composer {
  if (ownerLeft) return none('left')
  if (disconnected) return none('disconnected')
  if (!mine && !canEdit) return none('view')
  if (state === 'waiting') return none('waiting')
  return { kind: mine ? 'own' : 'direct' }
}

export const withComposer = <S extends Asked>(session: S): S & { composer: Composer } => ({ ...session, composer: composerOf(session) })

/**
 * What a worker adds for the new panel to what the server says of a session: what may be written into it and, of one's
 * own, whether Orca can open it from here. `reached`: see `Computers.reached`.
 */
export const forPanel = <S extends Asked & Pick<Session, 'hostId'>>(session: S, reached: Set<string>): S & { composer: Composer; here?: boolean } => (
  { ...withComposer(session), ...(session.mine && { here: Boolean(session.hostId && reached.has(session.hostId)) }) }
)
