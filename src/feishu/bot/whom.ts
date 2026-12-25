/** Whom a person can have answer in Feishu, and how the server is told of the one that they chose. */
import { isClaude } from '../../agents'
import type { Access } from '../../protocol'
import type { Parts } from '../../worker/parts'
import type { OrcaBots } from './orca-bots'
import type { Choice, Choices, Done, Who } from './protocol'

/** So many of the sessions that are not shared are told, the last used first. */
const MOST_LOCAL = 200
/** A long session takes a while to be shared. */
const SHARE_LIMIT = 118_000
const REACH_LIMIT = 50_000
/** The server has to have the session. One from before it could do without says that nothing was chosen. */
const WANTS_IT = ['share_first', 'bad_input']
/** One that has to be on the server comes there for nobody but its owner. Who else is to see it, the server says once it is connected, and takes that back with it (`tie` in server/feishu/bot/places.mjs): when nothing comes of it, nobody has seen it. */
const NOBODY: Access = { visibility: 'people', role: 'view', grants: [] }

/** Those at the server that this person may have answer somewhere; their own on this computer that are not shared; and their Orca Bots. */
export async function choices({ orca, team, computers }: Pick<Parts, 'orca' | 'team' | 'computers'>, orcaBots: Pick<OrcaBots, 'list'>, shared: () => Promise<Choice[]>): Promise<Choices> {
  const { hostId, status: { me } } = team
  const [sessions, own, { bots, why }] = await Promise.all([
    shared(),
    hostId ? computers.allSessions(hostId).then((list) => list.sessions, (error: Error) => {
      orca.log(`没能列出这台电脑上没共享的会话：${error.message}`)
      return []
    }) : [],
    orcaBots.list()
  ])
  // Of one that answers in a group, the server knows where.
  const known = new Map(sessions.filter(({ here }) => here).map((one) => [one.here!, one]))
  const local = own.filter((one) => one.hostId && !one.sharedId && !one.byProgram && !one.byBot).slice(0, MOST_LOCAL).map((one): Choice => ({
    key: known.get(one.id)?.key ?? one.id, here: one.id, kind: 'session', title: one.title, owner: me?.name ?? '', ownerId: me?.id ?? '', project: one.project ?? '', isMine: true, agent: one.agent, state: one.state, isAway: false,
    onlyAnswers: isClaude(one.agent) ? 'tools' : one.agent.kind === 'codex' ? 'sandbox' : 'asked', isForTeam: false, at: one.updatedAt, answersIn: known.get(one.id)?.answersIn ?? null, isLocal: true
  }))
  const listed = new Set(local.map(({ key }) => key))
  return { sessions: [...sessions.filter(({ key }) => !listed.has(key)), ...local].toSorted((one, other) => (other.at ?? 0) - (one.at ?? 0)), bots, whyNoBots: why }
}

/** @returns it as the server is told of it: of one that is only here, which one it is, and not what it is called */
const nameOf = (who: Who, hostId: string): object => ('local' in who ? { local: { host: hostId, session: who.local } } : who)

/** Whether a copy of it could look things up in its folder; null where nobody says so, as an older server or program. Of one that is only here this computer says it itself: nobody else is to hear of it before it is connected. */
export async function reachOf({ team }: Pick<Parts, 'team'>, who: Who): Promise<{ reads: boolean | null }> {
  if (!team.hostId) return { reads: null }
  const said = 'local' in who ? team.ask(team.hostId, 'feishu.reach', { sessionId: who.local }, REACH_LIMIT) : team.link.call('POST', '/api/feishu/bot/reach', who, { timeout: REACH_LIMIT })
  return said.catch(() => ({ reads: null })) as Promise<{ reads: boolean | null }>
}

/**
 * Asks the server with whom somebody chose. A session that is only on this computer it need not have, as long as a copy
 * answers: it is told which one that is, and nothing in it goes there. Where people write into the session itself it
 * says so; then it comes there first, and the server is asked once more.
 */
export async function withWhom({ team }: Pick<Parts, 'team'>, who: Who, ask: (who: object) => Promise<Done>): Promise<Done> {
  if (!('local' in who)) return ask(who)
  if (!team.hostId) throw new Error('这台电脑还没有连上团队服务器，这个会话接不了')
  try {
    return await ask(nameOf(who, team.hostId))
  } catch (error) {
    if (!WANTS_IT.includes((error as { code?: string }).code ?? '')) throw error
  }
  const { sharedId } = await team.ask(team.hostId, 'share', { sessionId: who.local, access: NOBODY, askFirst: true }, SHARE_LIMIT) as { sharedId: string | null }
  if (!sharedId) throw new Error('这个会话里的密码可能去不干净。先到“会话 → 我的”里自己看一眼、共享它，再来接')
  return ask({ session: sharedId })
}
