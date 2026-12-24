/** Who is told of an iteration: one of somebody's sessions, a group, an address. Everybody reads that somebody is; what is changed, only who set it up changes, or an administrator. */
import { randomUUID } from 'node:crypto'
import { now } from '../../clock.mjs'
import { oneOf, Refusal, text } from '../../http.mjs'
import { isNumber } from './reading.mjs'
import { addressFrom, forFeishu, inShort, isFeishu, newKey, NotSent, send } from './webhook.mjs'
import { SEEN_FOR } from './tables.mjs'
import { headOf, USUAL } from './who-hears.mjs'

const [MINUTE, DAY] = [60_000, 86_400_000]
const KINDS = ['session', 'group', 'webhook']
const WHAT = ['new', 'reopen', 'state', 'comment', 'note', 'made']
const MODES = ['tell', 'queue', 'fix']
/** Somebody's computer looks every five minutes: when none did for longer, nobody is there who could. */
export const AWAKE = 12 * MINUTE
/** One person does not make the server keep and look after more than that. */
const MOST = 60

export const linkFrom = (link) => (/^https:\/\/project\.feishu\.cn\//.test(link) ? text(link, 'link') : '')

/** @param {{ known: import('./tables.mjs').ProjectTables, telling: ReturnType<typeof import('./telling.mjs').createTelling>, groups: () => { chat: string, name: string }[] | null }} parts `groups`: null while there is no bot that could say anything there */
export function createSubs({ known, telling, groups }) {
  return { toldIn, setSub, addHook, removeSub, ownSub, changeFor }

  /** What somebody reads of all who are told. Of a colleague's session only that there is one, and of an address no more than its host. */
  function subFor(user, sub) {
    const isSession = sub.kind === 'session'
    const told = isSession ? known.lastTold(sub.id) : { at: sub.lastAt, count: sub.lastCount }
    return {
      id: sub.id, kind: sub.kind, who: { id: sub.userId, name: sub.userName }, isMine: sub.userId === user.id, on: sub.isOn,
      what: sub.what, everyones: sub.everyones, merged: sub.merged, quiet: sub.quiet, mode: sub.mode, ...(isSession && sub.userId === user.id && { place: sub.place }),
      ...(sub.chat && { chat: sub.chat }), ...(sub.address && { address: inShort(sub.address), isFeishu: isFeishu(sub.address) }),
      last: told?.at ? { at: told.at, count: told.count, ...(!isSession && sub.isUnsure && { isUnsure: true }) } : null,
      failed: sub.failedSince === null ? blindSince(sub) : { since: sub.failedSince, why: sub.failedWhy, missed: telling.untoldTo(sub).length }
    }
  }

  /** A group and an address hear what whoever set them up may hear: when that is nothing, they fall silent, and nobody would know why. */
  function blindSince(sub) {
    if (sub.kind === 'session' || !sub.isOn || known.iteration(sub.iteration)?.isDone || now() - sub.onAt < AWAKE) return null
    const list = known.listOf(sub.userId, sub.iteration)
    if (list && now() - list.listedAt < SEEN_FOR) return null
    return { since: list?.listedAt ?? sub.onAt, why: `${sub.userName} 的电脑读不到这个迭代了：退出了飞书项目、没有权限了，或者一星期没开 Orca`, missed: 0 }
  }

  function changeFor(user, change) {
    const me = known.person(user.id)
    return {
      id: change.id, number: change.number, title: change.title, what: change.what, at: change.at, by: change.who, from: change.fromState, to: change.toState, waits: change.waits,
      isDone: change.isDone, isMine: !change.isDone && change.waits.some(({ key }) => key === me?.key), link: change.link
    }
  }

  function toldIn(user, where) {
    const { iteration } = iterationFrom(where)
    const subs = known.subsOf(iteration)
    const { readAt = null, isDone = 0 } = known.iteration(iteration) ?? {}
    return {
      subs: subs.filter((sub) => sub.address || sub.kind !== 'webhook').map((sub) => subFor(user, sub)), readAt, isAwake: readAt !== null && now() - readAt < AWAKE, isOver: isDone === 1, groups: groups()?.map(({ chat, name }) => ({ chat, name })) ?? null,
      changes: known.changesOf(iteration, now() - DAY).filter(({ number }) => known.sees(user.id, number)).slice(0, 50).map((change) => changeFor(user, change))
    }
  }

  function iterationFrom({ iteration, space }) {
    if (!isNumber(iteration)) throw new Refusal(400, 'bad_input', 'iteration 不对')
    return { iteration, space: text(space, 'space', 60) }
  }

  /** Only who set it up changes it, and administrators, as somebody may be on holiday. */
  function ownSub(user, id) {
    const sub = known.sub(id)
    if (!sub) throw new Refusal(404, 'not_found', '没有找到，可能已经关掉了')
    if (sub.userId !== user.id && !(user.isAdmin && sub.kind !== 'session')) throw new Refusal(403, 'forbidden', `这是 ${sub.userName} 开的，只有他和管理员能改`)
    return sub
  }

  /** `place`: a name that this person's computer gave the session it chose last. Only the computer that knows it by that may bring anything there. */
  function optionsFrom(before, edit) {
    const { what, everyones, merged, quiet, mode, place = '' } = { ...before, ...edit }
    if (!Array.isArray(what)) throw new Refusal(400, 'bad_input', 'what 不对')
    return { what: WHAT.filter((one) => what.includes(one)), everyones: Boolean(everyones), merged: Boolean(merged), quiet: Boolean(quiet), mode: oneOf(mode, MODES, 'mode'), place: String(place).slice(0, 60) }
  }

  /** Turns something on, off, or changes it. What happened while it was off is not told afterwards. */
  function setSub(user, { id, kind, edit = {}, ...where }) {
    const { iteration, space } = iterationFrom(where)
    const chat = edit.chat === undefined ? undefined : text(edit.chat, 'chat', 100)
    if (id) {
      const sub = ownSub(user, id)
      const isOn = edit.on === undefined ? sub.isOn : Boolean(edit.on)
      const options = optionsFrom(sub, edit)
      known.editSub(id, { isOn, onAt: isOn && !sub.isOn ? now() : sub.onAt, options, chat: chat ?? sub.chat })
      // What is on its way goes by what was chosen before.
      if (options.place !== (sub.place ?? '') || options.mode !== sub.mode) known.endTellingOf(id)
      return { subId: id, told: toldIn(user, { iteration, space }) }
    }
    if (oneOf(kind, KINDS, 'kind') === 'webhook') throw new Refusal(400, 'bad_input', '网址要先试过才能存')
    if (kind === 'group' && !chat) throw new Refusal(400, 'bad_input', '这个迭代在飞书里没有绑定群，先选一个群')
    requireRoom(user)
    const subId = randomUUID()
    known.addSub({ id: subId, userId: user.id, kind, space, iteration, name: text(where.name, 'name', 200), link: linkFrom(where.link), options: optionsFrom(USUAL[kind], edit), chat, onAt: now() })
    return { subId, told: toldIn(user, { iteration, space }) }
  }

  /** What is off can be taken away altogether, so that there is room for another. */
  function removeSub(user, id) {
    const { iteration, space, isOn } = ownSub(user, id)
    if (isOn) throw new Refusal(409, 'in_use', '还开着，先关掉再删')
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
      known.addSub(sub)
      known.noteSent(sub.id, { at: now(), count: 0, text: JSON.stringify(body, null, 2) })
      return { taken: true, id: sub.id }
    } catch (error) {
      if (!(error instanceof NotSent)) throw error
      return { taken: false, why: ['gone', 'unsure'].includes(error.code) ? 'other' : error.code, text: error.message, host }
    }
  }
}
