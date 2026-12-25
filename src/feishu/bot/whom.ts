/** Whom a person can have answer in Feishu, and how the server is told of the one that they chose. */
import { wentWrong } from '../../../host/reports/why.mjs'
import { isClaude } from '../../agents'
import type { Parts } from '../../worker/parts'
import type { OrcaBots } from './orca-bots'
import type { Choice, Choices, Done, Who } from './protocol'

/** So many of the sessions that are not shared are told, the last used first. */
const MOST_LOCAL = 200
/** And so many are there to choose from in Feishu, a few at a time. */
const MOST_TOLD = 50
const REACH_LIMIT = 50_000
/** What a server from before it could do without a session says of one that is not shared. */
const WANTS_IT = ['share_first', 'bad_input']

/** Those at the server that this person may have answer somewhere; their own on this computer that are not shared; and their Orca Bots. */
export async function choices({ orca, team, computers }: Pick<Parts, 'orca' | 'team' | 'computers'>, orcaBots: Pick<OrcaBots, 'list'>, shared: () => Promise<Choice[]>): Promise<Choices> {
  const { hostId, status: { me } } = team
  const [sessions, own, { bots, why }] = await Promise.all([
    shared(),
    hostId ? computers.allSessions(hostId).then((list) => list.sessions, (error: Error) => {
      wentWrong(orca.log, '没能列出这台电脑上没共享的会话', error)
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

/** This person's own sessions on this computer, for them to choose from in their private chat in Feishu, the last used first. */
export async function ownSessions({ team, computers }: Pick<Parts, 'team' | 'computers'>): Promise<{ hostId: string; sourceId: string; title: string; state: string }[]> {
  const { sessions } = team.hostId ? await computers.allSessions(team.hostId) : { sessions: [] }
  return sessions.filter(({ hostId, byProgram, byBot }) => hostId && !byProgram && !byBot).toSorted((one, other) => (other.updatedAt ?? 0) - (one.updatedAt ?? 0)).slice(0, MOST_TOLD)
    .map(({ hostId, id, title, state }) => ({ hostId: hostId!, sourceId: id, title, state: state ?? '' }))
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
 * Asks the server with whom somebody chose. Of a session that is only on this computer it is told which one that is, and
 * nothing in it goes there: only its owner shares it, by pressing 共享.
 */
export async function withWhom({ team }: Pick<Parts, 'team'>, who: Who, ask: (who: object) => Promise<Done>): Promise<Done> {
  if (!('local' in who)) return ask(who)
  if (!team.hostId) throw new Error('这台电脑还没有连上团队服务器，这个会话接不了')
  try {
    return await ask(nameOf(who, team.hostId))
  } catch (error) {
    throw WANTS_IT.includes((error as { code?: string }).code ?? '') ? new Error('团队服务器还是旧版，没共享的会话接不上。请管理员更新服务器') : error
  }
}
