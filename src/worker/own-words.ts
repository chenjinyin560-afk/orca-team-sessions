/**
 * What this person writes into a session of their own that is on no server. On this very computer it goes straight in, and
 * the server hears nothing of it; to another computer of theirs the server passes it on, and keeps none of it. One that has
 * to wait in a chat there is asked after in the same way: whichever Orca has the chat knows what became of it. Whether the
 * session was shared meanwhile is asked right before the words go in, as they were for nobody else: here, and by the server.
 */
import { ServerError } from '../../host/link.mjs'
import type { Computers } from '../computers'
import type { Work } from '../protocol'
import type { Asked, Done } from '../queue-keeper'
import type { Team } from '../team'
import { unsharedId, type Unshared } from '../unshared'
import type { FateSaid } from './waiting'

type Words = Pick<Extract<Work, { kind: 'say' }>, 'text' | 'messageId' | 'ago'>
/** `queued`: it waits in a chat of Orca's, under that name. `addedFolder`: see `Computers.open`. `joined`: it is one message there with what this person was typing. */
type Said = { repeated: boolean; queued?: { id: string }; addedFolder?: string; goesOnIn?: string; joined?: boolean }

export async function sayInOwn(team: Pick<Team, 'link' | 'hostId' | 'sayHere'>, computers: Pick<Computers, 'open' | 'whyNotPrivately'>, { hostId, sourceId }: Unshared, words: Words, how: { timeout: number; signal?: AbortSignal }): Promise<Said> {
  if (hostId !== null) return team.link.call('POST', '/api/own/messages', { hostId, sourceId, addsFolder: true, ...words }, how)
  const say = async (into: string) => {
    const why = await computers.whyNotPrivately(into)
    if (why) throw new ServerError(409, 'shared_meanwhile', why)
    const { repeated = false, queued = null, joined } = await team.sayHere(into, words) ?? {}
    return { repeated, ...(queued && { queued: { id: queued } }), ...(joined && { joined }) }
  }
  try {
    return await say(sourceId)
  } catch (error) {
    if (!OPENS.includes(codeOf(error) ?? '')) throw asFromServer(error)
  }
  const opened = await computers.open(team.hostId!, sourceId, { isOwners: true }) // else as for a colleague's words: in what this person has sessions opened in
  return { ...await say(opened.goesOnIn ?? sourceId).catch((error) => { throw asFromServer(error) }), ...opened }
}

/** With these it is opened, and said once more: it is closed, or its folder is gone. */
const OPENS = ['closed', 'folder_gone']

/** Whether one of them got in, of which nobody could say that: see `hasArrived` in server/messenger.mjs. */
export async function hasArrivedInOwn(team: { link: Pick<Team['link'], 'call'> } & Pick<Team, 'arrivedHere'>, { hostId, sourceId }: Unshared, messageId: string): Promise<{ hasArrived?: boolean; lost?: string }> {
  if (hostId !== null) return team.link.call('POST', '/api/own/messages/arrived', { hostId, sourceId, messageId })
  const said = await team.arrivedHere(sourceId, messageId)
  return typeof said === 'object' ? { lost: said.lost.toOwner } : { hasArrived: said }
}

type Keeper = { act(asked: Asked): Promise<Done> }

/**
 * What became of those that wait in one of these sessions, by their names there; nothing of one that cannot be said now.
 * Only this person takes one out there, and what they wrote in the panel comes back to it all the same: they may want it in
 * another way, and it stands nowhere else.
 */
export async function fatesInOwn(team: Pick<Team, 'link' | 'hostId'>, queues: Keeper, own: Unshared, ids: string[]): Promise<Record<string, FateSaid>> {
  const { hostId, sourceId } = own
  const { fates = {} } = hostId === null
    ? await queues.act({ hostId: team.hostId!, sessionId: sourceId, sharedId: unsharedId(own), act: 'fates', ids }).catch((error): Done => {
      if (codeOf(error) !== 'no_chat') throw error
      return { fates: Object.fromEntries(ids.map((id) => [id, 'missing'])) } // no other Orca has a chat of this computer's
    })
    : await team.link.call('POST', '/api/own/fates', { hostId, sourceId, ids }) as Done
  return Object.fromEntries(Object.entries(fates).map(([id, fate]): [string, FateSaid] => [id, fate === 'withdrawn' ? { fate, why: '在 Orca 里被删掉了' } : { fate: fate === 'in' || fate === 'waits' ? fate : 'unknown', why: '' }]))
}

const codeOf = (error: unknown) => (error as { code?: string }).code

/** Whoever asked goes by the code: whether it may be in the session all the same, or was typed and did not get in, and whether Claude is at work there and takes nothing. The program here says them as it says them to the server. */
const asFromServer = (error: unknown): unknown => (['unsure', 'lost', 'working'].includes(codeOf(error) ?? '') ? new ServerError(422, codeOf(error)!, (error as Error).message) : error)
