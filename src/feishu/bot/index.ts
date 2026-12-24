/**
 * The bots at the worker. The team server has them; here is what the panel asks about them, and what only this person's own
 * Orca can do for them: speak with its Orca Bots, begin a session, and say which sessions there are that are not shared yet.
 */
import { isClaude } from '../../agents'
import { askOrca } from '../../orca-command'
import type { Access } from '../../protocol'
import { changing, reading } from '../../worker/answers'
import type { Telling, WorkerPage } from '../../worker/pages'
import type { Parts } from '../../worker/parts'
import { Approving } from './approve'
import { Beginning } from './begin'
import { OrcaBots } from './orca-bots'
import type { Act, AllBots, Asked, Bot, BotTodo, Choice, Choices, Done, TellGroup, Who } from './protocol'

const AT = '/api/feishu/bot'
/** So many of the sessions that are not shared are told, the last used first. */
const MOST_LOCAL = 200
/** A long session takes a while to be shared. */
const SHARE_LIMIT = 118_000
/** Longer than the server takes to look at an app in Feishu. */
const FEISHU_LIMIT = 90_000

/** `signedIn`: who is signed in to Feishu on this computer, with the address that Feishu has of them, '' for none; null once they have signed out. */
export type BotsAtWork = { calls: NonNullable<WorkerPage['calls']>; heard(): void; signedIn(me: { email: string } | null): void }
/** With these still to be done, a bot can look for nobody. */
const NOT_READY = ['confirm', 'refused', 'expired', 'check', 'admin']

export function answerBots(parts: Parts & Telling): BotsAtWork {
  const { orca, team, tell } = parts
  const orcaBots = new OrcaBots(askOrca, (line) => orca.log(line))
  const beginning = new Beginning(parts)
  const approving = new Approving(orca, (hostId) => hostId === team.hostId)
  const get = <T>(path: string): Promise<T> => team.link.call('GET', `${AT}${path}`)

  let email: string | null = null
  /** The server keeps it in no file: it looks each bot's name for this person up by it, and knows it until it is started anew. */
  const report = () => team.link.call('PUT', `${AT}/me/email`, { email }, { timeout: FEISHU_LIMIT }).catch((error: Error) => orca.log(`没能让机器人认出这个人：${error.message}`))

  orca.panels.handle('feishu.bot.all', reading(async () => {
    const all = await get<AllBots>('/all')
    if (email !== null && all.bots.some(({ knowsMe, unknown, step }) => !knowsMe && unknown.why === '' && !NOT_READY.includes(step ?? ''))) void report()
    return all
  }))
  orca.panels.handle('feishu.bot.todo', reading(() => get<BotTodo>('/todo')))
  orca.panels.handle('feishu.bot.one', reading(({ id }) => get<Bot>(`/one/${encodeURIComponent(id)}`)))
  orca.panels.handle('feishu.bot.asked', reading(({ place }) => get<Asked[]>(`/places/${encodeURIComponent(place)}/asks`)))
  orca.panels.handle('feishu.bot.orcaBots', reading(() => orcaBots.all()))
  orca.panels.handle('feishu.bot.choices', reading(() => choices(parts, orcaBots, () => get<Choice[]>('/choices'))))
  orca.panels.handle('feishu.bot.act', changing((act) => carryOut(parts, act)))
  orca.panels.handle('feishu.bot.groups', reading((given) => get<TellGroup[]>(`/groups${given?.chat ? `?chat=${encodeURIComponent(given.chat)}` : ''}`)))
  orca.panels.handle('feishu.bot.tell', changing(({ chat, about, text, link }): Promise<{ isNew: boolean }> => team.link.call('POST', `${AT}/tell`, { chat, about, text, link }, { timeout: FEISHU_LIMIT })))

  return {
    heard: () => tell('bots'),
    signedIn(me) {
      email = me?.email ?? null
      if (me) void report()
      else void team.link.call('DELETE', `${AT}/me`).catch((error: Error) => orca.log(`没能让机器人忘掉这个人：${error.message}`))
    },
    calls: {
      'feishu.bot.askOrcaBot': ({ bot, chat, title, text }, _, claim) => orcaBots.ask({ bot: String(bot), chat: chat ? String(chat) : null, title: String(title), text: String(text) }, claim),
      'feishu.bot.begin': ({ title, text }, _, claim) => beginning.begin({ title: String(title), text: String(text) }, claim),
      'feishu.bot.canApprove': ({ hostId, sessionId }) => approving.canApprove(String(hostId), String(sessionId)),
      'feishu.bot.approve': ({ hostId, sessionId, code, yes }) => approving.approve({ hostId: String(hostId), sessionId: String(sessionId), code: String(code ?? ''), yes: yes === true })
    }
  }
}

/** Those at the server that this person may have answer somewhere; their own on this computer that are not shared; and their Orca Bots. */
async function choices({ orca, team, computers }: Parts, orcaBots: OrcaBots, shared: () => Promise<Choice[]>): Promise<Choices> {
  const { hostId, status: { me } } = team
  const [sessions, own, { bots, why }] = await Promise.all([
    shared(),
    hostId ? computers.allSessions(hostId).then((list) => list.sessions, (error: Error) => {
      orca.log(`没能列出这台电脑上没共享的会话：${error.message}`)
      return []
    }) : [],
    orcaBots.list()
  ])
  const local = own.filter((one) => one.hostId && !one.sharedId && !one.byProgram && !one.byBot).slice(0, MOST_LOCAL).map((one): Choice => ({
    key: one.id, kind: 'session', title: one.title, owner: me?.name ?? '', ownerId: me?.id ?? '', project: one.project ?? '', isMine: true, agent: one.agent, state: one.state, isAway: false,
    onlyAnswers: isClaude(one.agent) ? 'tools' : one.agent.kind === 'codex' ? 'sandbox' : 'asked', isForTeam: false, at: one.updatedAt, answersIn: null, isLocal: true
  }))
  return { sessions: [...sessions, ...local], bots, whyNoBots: why }
}

// ----- doing something -----

type Request = [method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: object]

/** What the server is asked for each. */
function askedFor(act: Exclude<Act, { do: 'tie' | 'decide' | 'again' }>): Request {
  const id = encodeURIComponent
  switch (act.do) {
    case 'new': return ['POST', '/new', { name: act.name }]
    case 'existing': return ['POST', '/existing', { appId: act.appId, secret: act.secret }]
    case 'maker': return ['POST', `/one/${id(act.bot)}/maker`, { isMe: act.isMe }]
    case 'link': return ['POST', `/one/${id(act.bot)}/link`]
    case 'remove': return ['DELETE', `/one/${id(act.bot)}`]
    case 'secret': return ['PUT', `/one/${id(act.bot)}/secret`, { appId: act.appId, secret: act.secret }]
    case 'change': return ['PATCH', `/one/${id(act.bot)}`, { isOn: act.isOn, tellsOff: act.tellsOff, others: act.others }]
    case 'look': return ['PATCH', `/places/${id(act.place)}`, { reply: act.reply, style: act.style, head: act.head, color: act.color, hands: act.hands, asksFirst: act.asksFirst, strangers: act.strangers }]
    case 'likeThis': return ['POST', `/places/${id(act.place)}/like-this`]
    case 'untie': return ['DELETE', `/places/${id(act.place)}/tie`]
    case 'undo': return ['POST', `/undo/${id(act.undo)}`]
    case 'later': return ['POST', `/asks/${id(act.ask)}/later`]
    case 'leave': return ['POST', `/asks/${id(act.ask)}/leave`]
    case 'wrongDone': return ['POST', `/asks/${id(act.ask)}/wrong-done`]
    case 'answerBack': return ['POST', `/asks/${id(act.ask)}/answer-back`, { text: act.text }]
    case 'tellsAll': return ['PUT', '/me/tells-all', { isOn: act.isOn }]
    case 'signIn': return ['POST', '/me/sign-in', { bot: act.bot }]
    case 'stopSignIn': return ['DELETE', '/me/sign-in']
    case 'signOut': return ['DELETE', '/me']
  }
}

async function carryOut(parts: Parts & Telling, act: Act): Promise<Done> {
  const call = (...[method, path, body]: Request): Promise<Done> => parts.team.link.call(method, `${AT}${path}`, body, { timeout: FEISHU_LIMIT })
  const id = encodeURIComponent
  if (act.do === 'tie') {
    const isGroup = 'place' in act
    const who = await chosen(parts, act.who, isGroup)
    const done = await call('POST', 'place' in act ? `/places/${id(act.place)}/tie` : `/one/${id(act.own)}/own/tie`, { ...who, ...('place' in act && { hands: act.hands, asksFirst: act.asksFirst }) })
    parts.tell('bots')
    return done
  }
  if (act.do === 'decide') return call('POST', `/asks/${id(act.ask)}/decide`, { how: act.how, ...(act.who && await chosen(parts, act.who, false)) })
  if (act.do === 'again') return call('POST', `/asks/${id(act.ask)}/again`, act.who ? await chosen(parts, act.who, false) : { isTied: act.isTied })
  return call(...askedFor(act))
}

/** A session that is only on this computer is shared first: with all of the team where a group reads its answers, else with nobody else. */
async function chosen({ team }: Parts, who: Who, isGroup: boolean): Promise<Exclude<Who, { local: string }>> {
  if (!('local' in who)) return who
  if (!team.hostId) throw new Error('这台电脑还没有连上团队服务器，这个会话共享不了')
  const access: Access = isGroup ? { visibility: 'team', role: 'view', grants: [] } : { visibility: 'people', role: 'view', grants: [] }
  const { sharedId } = await team.ask(team.hostId, 'share', { sessionId: who.local, access, askFirst: true }, SHARE_LIMIT) as { sharedId: string | null }
  if (!sharedId) throw new Error('这个会话里的密码可能去不干净。先到“会话 → 我的”里自己看一眼、共享它，再来接')
  return { session: sharedId }
}
