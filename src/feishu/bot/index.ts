/**
 * The bots at the worker. The team server has them; here is what the panel asks about them, and what only this person's own
 * Orca can do for them: speak with its Orca Bots, begin a session, and say which sessions there are that are not shared yet.
 */
import { wentWrong } from '../../../host/reports/why.mjs'
import { askOrca } from '../../orca-command'
import { changing, reading } from '../../worker/answers'
import type { Telling, WorkerPage } from '../../worker/pages'
import type { Parts } from '../../worker/parts'
import { Beginning } from './begin'
import { BeginWhere } from './begin-where'
import { OrcaBots } from './orca-bots'
import type { Act, AllBots, Asked, Bot, BotTodo, BoundSession, Choice, Done, InGroup, TellGroup } from './protocol'
import { Titles } from './titles'
import { choices, ownSessions, reachOf, withWhom } from './whom'

const AT = '/api/feishu/bot'
/** Longer than the server takes to look at an app in Feishu. */
const FEISHU_LIMIT = 90_000

/** `signedIn`: who is signed in to Feishu on this computer, with the address that Feishu has of them, '' for none; null once they have signed out. */
export type BotsAtWork = { calls: NonNullable<WorkerPage['calls']>; heard(): void; signedIn(me: { email: string; login: string } | null): void }
/** With these still to be done, a bot can look for nobody. */
const NOT_READY = ['confirm', 'refused', 'expired', 'check', 'admin']

export function answerBots(parts: Parts & Telling): BotsAtWork {
  const { orca, team, tell } = parts
  const orcaBots = new OrcaBots(askOrca, orca.log)
  const where = new BeginWhere(parts)
  const beginning = new Beginning(parts, where)
  const titles = new Titles(parts)
  const get = async <T>(path: string): Promise<T> => titles.put(await team.link.call('GET', `${AT}${path}`) as T)

  let [email, login]: [string | null, string] = [null, '']
  /** The server keeps it in no file: it looks each bot's name for this person up by it, and knows it until it is started anew. */
  const report = () => team.link.call('PUT', `${AT}/me/email`, { email, login }, { timeout: FEISHU_LIMIT }).catch((error: Error) => wentWrong(orca.log, '没能让机器人认出这个人', error))

  orca.panels.handle('feishu.bot.all', reading(async () => {
    const all = await get<AllBots>('/all')
    if (email !== null && all.bots.some(({ knowsMe, unknown, step }) => !knowsMe && unknown.why === '' && !NOT_READY.includes(step ?? ''))) void report()
    return all
  }))
  orca.panels.handle('feishu.bot.todo', reading(() => get<BotTodo>('/todo')))
  orca.panels.handle('feishu.bot.one', reading(({ id, opens }) => get<Bot>(`/one/${encodeURIComponent(id)}${opens ? `?opens=${encodeURIComponent(opens)}` : ''}`)))
  orca.panels.handle('feishu.bot.asked', reading(({ place }) => get<Asked[]>(`/places/${encodeURIComponent(place)}/asks`)))
  orca.panels.handle('feishu.bot.people', reading(({ place }) => get<InGroup[]>(`/places/${encodeURIComponent(place)}/people`)))
  orca.panels.handle('feishu.bot.choices', reading(() => choices(parts, orcaBots, () => get<Choice[]>('/choices'))))
  // A server from before it knew of this has none.
  orca.panels.handle('feishu.bot.bound', reading(() => get<BoundSession[]>('/bound').catch((error: { code?: string }) => { if (error.code !== 'no_route') throw error; return [] })))
  orca.panels.handle('feishu.bot.reach', reading((who) => reachOf(parts, who)))
  orca.panels.handle('feishu.bot.beginIn', reading(() => where.all()))
  orca.panels.handle('feishu.bot.act', changing((act) => (act.do === 'beginIn' ? where.keep(act.workspace).then(() => ({})) : carryOut(parts, act))))
  orca.panels.handle('feishu.bot.groups', reading((given) => get<TellGroup[]>(`/groups${given?.chat ? `?chat=${encodeURIComponent(given.chat)}` : ''}`)))
  orca.panels.handle('feishu.bot.tell', changing(({ chat, about, text, link }): Promise<{ isNew: boolean }> => team.link.call('POST', `${AT}/tell`, { chat, about, text, link }, { timeout: FEISHU_LIMIT })))

  return {
    heard: () => tell('bots'),
    signedIn(me) {
      email = me?.email ?? null
      login = me?.login ?? ''
      if (me) void report()
      // Where the server is not reached now, it hears it with the end of the login: see `tellSignedOut` in ../project/project.ts.
      else void team.link.call('DELETE', `${AT}/me`).catch((error: Error) => wentWrong(orca.log, '没能让机器人忘掉这个人', error))
    },
    calls: {
      'feishu.bot.sessions': () => ownSessions(parts),
      'feishu.bot.askOrcaBot': ({ bot, chat, title, text }, _, claim) => orcaBots.ask({ bot: String(bot), chat: chat ? String(chat) : null, title: String(title), text: String(text) }, claim),
      'feishu.bot.begin': ({ title, text }, _, claim) => beginning.begin({ title: String(title), text: String(text) }, claim)
    }
  }
}

// ----- doing something -----

/** All but what only this computer has to know. */
type AtServer = Exclude<Act, { do: 'beginIn' }>
type Request = [method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: object]

/** What the server is asked for each. */
function askedFor(act: Exclude<AtServer, { do: 'tie' | 'bind' | 'again' }>): Request {
  const id = encodeURIComponent
  switch (act.do) {
    case 'new': return ['POST', '/new', { name: act.name, picks: act.picks }]
    case 'existing': return ['POST', '/existing', { appId: act.appId, secret: act.secret }]
    case 'maker': return ['POST', `/one/${id(act.bot)}/maker`, { isMe: act.isMe }]
    case 'notMe': return ['POST', `/one/${id(act.bot)}/not-me`]
    case 'link': return ['POST', `/one/${id(act.bot)}/link`]
    case 'remove': return ['DELETE', `/one/${id(act.bot)}`]
    case 'secret': return ['PUT', `/one/${id(act.bot)}/secret`, { appId: act.appId, secret: act.secret }]
    case 'change': return ['PATCH', `/one/${id(act.bot)}`, { isOn: act.isOn, tellsOff: act.tellsOff }]
    case 'look': return ['PATCH', `/places/${id(act.place)}`, { reply: act.reply, style: act.style, head: act.head, color: act.color, canAct: act.canAct, actAll: act.actAll, actor: act.actor, isUnnamedRead: act.isUnnamedRead, outsideOk: act.outsideOk }]
    case 'likeThis': return ['POST', `/places/${id(act.place)}/like-this`]
    case 'seen': return ['PUT', `/places/${id(act.place)}/seen`, { until: act.until }]
    case 'untie': return ['DELETE', `/places/${id(act.place)}/tie`]
    case 'unbind': return ['DELETE', `/one/${id(act.bot)}/bound`]
    case 'undo': return ['POST', `/undo/${id(act.undo)}`]
    case 'signIn': return ['POST', '/me/sign-in', { bot: act.bot }]
    case 'stopSignIn': return ['DELETE', '/me/sign-in']
    case 'signOut': return ['DELETE', '/me']
  }
}

async function carryOut(parts: Parts & Telling, act: AtServer): Promise<Done> {
  const call = (...[method, path, body]: Request): Promise<Done> => parts.team.link.call(method, `${AT}${path}`, body, { timeout: FEISHU_LIMIT })
  const id = encodeURIComponent
  if (act.do === 'tie') {
    const done = await withWhom(parts, act.who, (who) => call('POST', `/places/${id(act.place)}/tie`, { ...who, hands: act.hands }))
    parts.tell('bots')
    return done
  }
  if (act.do === 'bind') return withWhom(parts, act.who, (who) => call('PUT', `/one/${id(act.bot)}/bound`, who))
  if (act.do === 'again' && act.who) return withWhom(parts, act.who, (who) => call('POST', `/asks/${id(act.ask)}/again`, who))
  if (act.do === 'again') return call('POST', `/asks/${id(act.ask)}/again`, { isTied: act.isTied })
  return call(...askedFor(act))
}
