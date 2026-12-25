/**
 * The bots at the worker. The team server has them; here is what the panel asks about them, and what only this person's own
 * Orca can do for them: speak with its Orca Bots, begin a session, and say which sessions there are that are not shared yet.
 */
import { askOrca } from '../../orca-command'
import { changing, reading } from '../../worker/answers'
import type { Telling, WorkerPage } from '../../worker/pages'
import type { Parts } from '../../worker/parts'
import { Approving } from './approve'
import { Beginning } from './begin'
import { BeginWhere } from './begin-where'
import { OrcaBots } from './orca-bots'
import type { Act, AllBots, Asked, Bot, BotTodo, Choice, Done, TellGroup } from './protocol'
import { Titles } from './titles'
import { choices, reachOf, withWhom } from './whom'

const AT = '/api/feishu/bot'
/** Longer than the server takes to look at an app in Feishu. */
const FEISHU_LIMIT = 90_000

/** `signedIn`: who is signed in to Feishu on this computer, with the address that Feishu has of them, '' for none; null once they have signed out. */
export type BotsAtWork = { calls: NonNullable<WorkerPage['calls']>; heard(): void; signedIn(me: { email: string } | null): void }
/** With these still to be done, a bot can look for nobody. */
const NOT_READY = ['confirm', 'refused', 'expired', 'check', 'admin']

export function answerBots(parts: Parts & Telling): BotsAtWork {
  const { orca, team, tell } = parts
  const orcaBots = new OrcaBots(askOrca, (line) => orca.log(line))
  const where = new BeginWhere(parts)
  const beginning = new Beginning(parts, where)
  const approving = new Approving(orca, (hostId) => hostId === team.hostId)
  const titles = new Titles(parts)
  const get = async <T>(path: string): Promise<T> => titles.put(await team.link.call('GET', `${AT}${path}`) as T)

  let email: string | null = null
  /** The server keeps it in no file: it looks each bot's name for this person up by it, and knows it until it is started anew. */
  const report = () => team.link.call('PUT', `${AT}/me/email`, { email }, { timeout: FEISHU_LIMIT }).catch((error: Error) => orca.log(`没能让机器人认出这个人：${error.message}`))

  orca.panels.handle('feishu.bot.all', reading(async () => {
    const all: AllBots = { orcaBots: [], ...await get<Partial<AllBots> & Omit<AllBots, 'orcaBots'>>('/all') } // a server from before it knew them does not say it
    if (email !== null && all.bots.some(({ knowsMe, unknown, step }) => !knowsMe && unknown.why === '' && !NOT_READY.includes(step ?? ''))) void report()
    return all
  }))
  orca.panels.handle('feishu.bot.todo', reading(() => get<BotTodo>('/todo')))
  orca.panels.handle('feishu.bot.one', reading(({ id }) => get<Bot>(`/one/${encodeURIComponent(id)}`)))
  orca.panels.handle('feishu.bot.asked', reading(({ place }) => get<Asked[]>(`/places/${encodeURIComponent(place)}/asks`)))
  orca.panels.handle('feishu.bot.orcaBots', reading(() => orcaBots.all()))
  orca.panels.handle('feishu.bot.choices', reading(() => choices(parts, orcaBots, () => get<Choice[]>('/choices'))))
  orca.panels.handle('feishu.bot.reach', reading((who) => reachOf(parts, who)))
  orca.panels.handle('feishu.bot.beginIn', reading(() => where.all()))
  orca.panels.handle('feishu.bot.act', changing((act) => (act.do === 'beginIn' ? where.keep(act.workspace).then(() => ({})) : carryOut(parts, act))))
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

// ----- doing something -----

/** All but what only this computer has to know. */
type AtServer = Exclude<Act, { do: 'beginIn' }>
type Request = [method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: object]

/** What the server is asked for each. */
function askedFor(act: Exclude<AtServer, { do: 'tie' | 'decide' | 'again' }>): Request {
  const id = encodeURIComponent
  switch (act.do) {
    case 'new': return ['POST', '/new', { name: act.name, picks: act.picks }]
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

async function carryOut(parts: Parts & Telling, act: AtServer): Promise<Done> {
  const call = (...[method, path, body]: Request): Promise<Done> => parts.team.link.call(method, `${AT}${path}`, body, { timeout: FEISHU_LIMIT })
  const id = encodeURIComponent
  if (act.do === 'tie') {
    const [path, how] = 'place' in act ? [`/places/${id(act.place)}/tie`, { hands: act.hands, asksFirst: act.asksFirst }] : [`/one/${id(act.own)}/own/tie`, {}]
    const done = await withWhom(parts, act.who, (who) => call('POST', path, { ...who, ...how }))
    parts.tell('bots')
    return done
  }
  if (act.do === 'decide' && act.who) return withWhom(parts, act.who, (who) => call('POST', `/asks/${id(act.ask)}/decide`, { how: act.how, ...who }))
  if (act.do === 'decide') return call('POST', `/asks/${id(act.ask)}/decide`, { how: act.how })
  if (act.do === 'again' && act.who) return withWhom(parts, act.who, (who) => call('POST', `/asks/${id(act.ask)}/again`, who))
  if (act.do === 'again') return call('POST', `/asks/${id(act.ask)}/again`, { isTied: act.isTied })
  return call(...askedFor(act))
}
