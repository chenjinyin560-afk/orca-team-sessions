/** Who is told of an iteration: one of somebody's sessions, a group, an address. Everybody reads and changes only what they have set up themselves, administrators as well: of anybody else's it is as if there were none. */
import { randomUUID } from 'node:crypto'
import { now } from '../../clock.mjs'
import { oneOf, Refusal, text } from '../../http.mjs'
import { isNumber } from './reading.mjs'
import { addressFrom, forFeishu, inShort, isFeishu, newKey, NotSent, send } from './webhook.mjs'
import { SEEN_FOR } from './tables.mjs'
import { EVERY, headOf, USUAL } from './who-hears.mjs'

const [MINUTE, DAY] = [60_000, 86_400_000]
const KINDS = ['session', 'group', 'webhook']
const WHAT = ['new', 'reopen', 'state', 'comment', 'note', 'made']
const MODES = ['tell', 'fix']
/** Somebody's computer looks every five minutes: when none did for longer, nobody is there who could. */
export const AWAKE = 12 * MINUTE
/** One person does not make the server keep and look after more than that. */
const MOST = 60

export const linkFrom = (link) => (/^https:\/\/project\.feishu\.cn\//.test(link) ? text(link, 'link') : '')

/** Of a defect of anybody's, where it was only of whoever set it up; or of a kind of change that was left out. */
const hearsMore = (before, options) => (options.everyones && !before.everyones) || options.what.some((one) => !before.what.includes(one))

/** @param {{ known: import('./tables.mjs').ProjectTables, telling: ReturnType<typeof import('./telling.mjs').createTelling>, groups: (userId: string) => { chat: string, name: string, people: number, bot: { id: string, name: string } }[] | null, whyNot: (target: object) => string, requireStillIn: (user: object) => void }} parts `groups`: of the bots of that member; null while there is none that could say anything there. `whyNot`: see tell.mjs */
export function createSubs({ known, telling, groups, whyNot, forMember, requireStillIn }) {
  return { toldIn, setSub, addHook, removeSub, ownSub, keyOf, changeFor }

  /** What somebody reads of one of their own; of an address no more than its host. `who`, `isMine`: for a plugin of before, which was given those of others as well. */
  function subFor(sub) {
    const isSession = sub.kind === 'session'
    const told = isSession ? known.lastTold(sub.id) : { at: sub.lastAt, count: sub.lastCount }
    return {
      id: sub.id, kind: sub.kind, who: { id: sub.userId, name: sub.userName }, isMine: true, on: sub.isOn,
      what: sub.what, everyones: sub.everyones, merged: sub.merged, mode: sub.mode, every: sub.every ?? EVERY[0], ...(isSession && { place: sub.place }),
      ...(sub.kind === 'group' && { chat: sub.chat }), ...(sub.bot && { bot: sub.bot }), ...(sub.address && { address: inShort(sub.address), isFeishu: isFeishu(sub.address) }),
      last: told?.at ? { at: told.at, count: told.count, ...(!isSession && sub.isUnsure && { isUnsure: true }) } : null,
      failed: sub.failedSince === null ? silentSince(sub) ?? blindSince(sub) : { since: sub.failedSince, why: sub.failedWhy, missed: telling.untoldTo(sub).length }
    }
  }

  /** A group and an address hear what whoever set them up may hear: when that is nothing, they fall silent, and nobody would know why. */
  function blindSince(sub) {
    if (sub.kind === 'session' || !sub.isOn || known.iteration(sub.iteration)?.isDone || now() - sub.onAt < AWAKE) return null
    const list = known.listOf(sub.userId, sub.iteration)
    if (list && now() - list.listedAt < SEEN_FOR) return null
    return { since: list?.listedAt ?? sub.onAt, why: `${sub.userName} 的电脑读不到这个迭代了：退出了飞书项目、没有权限了，或者一星期没开 Orca`, missed: 0 }
  }

  /** The bot that was chosen for a group is not theirs, or none of theirs is there: it is known before something is to be said. */
  function silentSince(sub) {
    if (sub.kind !== 'group' || !sub.isOn || known.iteration(sub.iteration)?.isDone) return null
    const why = whyNot({ ...(sub.chat ? { chat: sub.chat } : { person: sub.userId }), ...(sub.bot && { bot: sub.bot }), by: sub.userId })
    return why ? { since: sub.onAt, why, missed: 0 } : null
  }

  /** `waits`: whose turn it was after it; where it was given to somebody, to whom. */
  function changeFor(user, change) {
    const me = known.person(user.id)
    const to = change.what === 'new' && change.whom.length > 0 ? change.whom : change.waits
    return {
      id: change.id, number: change.number, title: change.title, what: change.what, at: change.at, by: change.who, from: change.fromState, to: change.toState, waits: to,
      isDone: change.isDone, isMine: !change.isDone && change.waits.some(({ key }) => key === me?.key), link: change.link
    }
  }

  function toldIn(user, where) {
    const { iteration } = iterationFrom(where)
    const subs = known.subsOf(iteration).filter(({ userId }) => userId === user.id)
    const readAt = known.listOf(user.id, iteration)?.listedAt ?? null
    // Without one of theirs that is on, all stands still for them: what went on would show that somebody else has subscribed.
    const isOn = subs.some((sub) => sub.isOn)
    const until = isOn ? Infinity : readAt ?? 0
    return {
      subs: subs.filter((sub) => sub.address || sub.kind !== 'webhook').map(subFor), readAt, isAwake: readAt !== null && now() - readAt < AWAKE, isOver: isOn && known.iteration(iteration)?.isDone === 1, groups: groups(user.id), bots: forMember(user.id),
      changes: known.changesOf(iteration, now() - DAY).filter(({ number, at }) => at <= until && known.sees(user.id, number)).slice(0, 50).map((change) => changeFor(user, change))
    }
  }

  function iterationFrom({ iteration, space }) {
    if (!isNumber(iteration)) throw new Refusal(400, 'bad_input', 'iteration 不对')
    return { iteration, space: text(space, 'space', 60) }
  }

  function ownSub(user, id) {
    const sub = known.sub(id)
    if (sub?.userId !== user.id) throw new Refusal(404, 'not_found', '没有找到，可能已经关掉了')
    return sub
  }

  /** `place`: a name that this person's computer gave the session it chose last. Only the computer that knows it by that may bring anything there. */
  function optionsFrom(before, edit) {
    const { what, everyones, merged, mode, place = '', every = EVERY[0], bot = '' } = { ...before, ...edit }
    if (!Array.isArray(what)) throw new Refusal(400, 'bad_input', 'what 不对')
    return { what: WHAT.filter((one) => what.includes(one)), everyones: Boolean(everyones), merged: Boolean(merged), mode: oneOf(mode, MODES, 'mode'), place: String(place).slice(0, 60), every: oneOf(every, EVERY, 'every'), ...(bot && { bot: text(bot, 'bot', 100) }) }
  }

  /**
   * Which bot says it in which group is one choice: another group is spoken to by whichever bot is there, until one is
   * chosen for it, and another bot does not speak to a group that it is not in. Without a group (`chat` is null), a bot that
   * knows whoever set it up says it to them alone: then it is only what is about them.
   */
  function placeFrom(user, sub, edit) {
    const chat = edit.chat === undefined ? sub?.chat : edit.chat === null ? null : text(edit.chat, 'chat', 100)
    if (chat === null && (edit.chat === null || edit.bot)) {
      const bot = forMember(user.id).find(({ id }) => id === (edit.bot ?? sub?.bot))
      if (!bot) throw new Refusal(400, 'bad_input', '先选一个机器人')
      if (!bot.isKnown) throw new Refusal(409, 'not_known', `「${bot.name}」还认不出你，没法私聊。在“飞书 → 机器人”里点开它，用你自己的飞书扫一次`)
      return { chat, edit: { ...edit, bot: bot.id, what: USUAL.session.what, everyones: false } }
    }
    // What is said to all of them is about all, until something else is chosen.
    if (chat && sub?.chat === null) edit = { ...USUAL.group, ...edit }
    const isNew = edit.bot !== sub?.bot || chat !== sub?.chat
    if (edit.bot && isNew && !groups(user.id)?.some((one) => one.chat === chat && one.bot.id === edit.bot)) throw new Refusal(409, 'not_in_group', '这个机器人不在这个群里，重新选一个群')
    return { chat, edit: edit.chat !== undefined && edit.chat !== sub?.chat && edit.bot === undefined ? { ...edit, bot: '' } : edit }
  }

  /** By which whoever gets our messages at an address knows that they are from us. Feishu's own bots have one that Feishu gave. */
  function keyOf(user, id) {
    const { address, signKey } = ownSub(user, id)
    return { key: address && !isFeishu(address) ? signKey : null }
  }

  /** Turns something on, off, or changes it. What happened while it was off is not told afterwards. */
  function setSub(user, { id: given, kind, edit: asked = {}, ...where }) {
    const { iteration, space } = iterationFrom(where)
    // One person has one session on an iteration, and one bot: another one takes its place.
    const id = given ?? (kind === 'webhook' ? undefined : known.subsOf(iteration).find((sub) => sub.kind === kind && sub.userId === user.id)?.id)
    const before = id ? ownSub(user, id) : null
    const { chat, edit } = placeFrom(user, before, asked)
    if (id) {
      const sub = before
      // Whoever presses reads the name of an iteration above it: what they change has to be of that one.
      if (sub.iteration !== iteration) throw new Refusal(409, 'other_iteration', '这一行是另一个迭代的，没有改。关上这个迭代再打开')
      const isOn = edit.on === undefined ? sub.isOn : Boolean(edit.on)
      const options = optionsFrom(sub, edit)
      // Others read it there: what was before is nothing for them. Where the same ones are told of more, that is so from now on, and what they were still to hear they hear.
      const isElsewhere = chat !== sub.chat
      const waits = !isElsewhere && hearsMore(sub, options) ? telling.untoldTo(sub).map(({ seq }) => seq) : null
      known.editSub(id, { isOn, onAt: (isOn && !sub.isOn) || isElsewhere ? now() : sub.onAt, options, chat })
      if (waits) known.passOver(id, waits)
      // What is on its way goes by what was chosen before.
      if (options.place !== (sub.place ?? '') || options.mode !== sub.mode) known.endTellingOf(id)
      // Whatever was wrong at the old place says nothing of the new one.
      if (isElsewhere || (options.bot ?? '') !== (sub.bot ?? '')) known.tryAgain(id)
      return { subId: id, told: toldIn(user, { iteration, space }) }
    }
    if (oneOf(kind, KINDS, 'kind') === 'webhook') throw new Refusal(400, 'bad_input', '网址要先试过才能存')
    if (kind === 'group' && chat === undefined) throw new Refusal(400, 'bad_input', '这个迭代在飞书里没有绑定群，先选一个群')
    requireRoom(user)
    const subId = randomUUID()
    known.addSub({ id: subId, userId: user.id, kind, space, iteration, name: text(where.name, 'name', 200), link: linkFrom(where.link), options: optionsFrom(USUAL[kind], edit), chat, onAt: now() })
    return { subId, told: toldIn(user, { iteration, space }) }
  }

  /** It ends with that at once, on or off: what was on its way goes no further. */
  function removeSub(user, id) {
    const { iteration, space } = ownSub(user, id)
    known.removeSub(id)
    return toldIn(user, { iteration, space })
  }

  /** Only what is on, in iterations that go on, makes the server any work. */
  function requireRoom(user) {
    if (known.subsOfPerson(user.id).filter(({ isOn, iteration }) => isOn && !known.iteration(iteration)?.isDone).length >= MOST) throw new Refusal(409, 'too_many', `你开的已经有 ${MOST} 处了，先关掉不用的`)
  }

  /** An address is kept only once something has arrived there. Nobody hears more of why not than what is needed to put it right. */
  async function addHook(user, { address, key, allow, ...where }) {
    const { iteration, space } = iterationFrom(where)
    requireRoom(user)
    let host = ''
    try {
      const url = addressFrom(address)
      host = url.host
      if (allow && user.isAdmin) known.allowInner(host, user.id, now())
      const inner = known.innerHosts()
      const toFeishu = isFeishu(url.href)
      const signKey = key ? text(key, 'key', 200) : toFeishu ? null : newKey()
      const sub = { id: randomUUID(), userId: user.id, kind: 'webhook', space, iteration, name: text(where.name, 'name', 200), link: linkFrom(where.link), options: USUAL.webhook, address: url.href, signKey, isInner: inner.includes(host), onAt: now() }
      const body = toFeishu ? forFeishu({ title: headOf(sub, now()), lines: [{ text: '以后这个迭代里的缺陷有变化，会发到这里', link: sub.link }] }, signKey) : { type: 'test', timestamp: new Date(now()).toISOString(), iteration: sub.name }
      await send({ address: sub.address, signKey, id: `${sub.id}-try`, body, allowed: inner })
      requireStillIn(user) // they can have been removed from the team meanwhile, and what they had set up with them
      known.addSub(sub)
      known.noteSent(sub.id, { at: now(), count: 0, text: JSON.stringify(body, null, 2) })
      return { taken: true, id: sub.id, ...(!toFeishu && { key: signKey }) }
    } catch (error) {
      if (!(error instanceof NotSent)) throw error
      return { taken: false, why: ['gone', 'unsure'].includes(error.code) ? 'other' : error.code, text: error.message, host }
    }
  }
}
