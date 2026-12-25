/**
 * For tests of the bots: a team whose people have an Orca and a computer with sessions, a made-up Feishu with the same
 * people in it, and bots there. What is looked at is only what somebody sees: in Feishu, in their panel, or in their session.
 */
import path from 'node:path'
import { afterEach, beforeEach } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { startFeishu } from '../../test/fake-feishu.mjs'
import { now, pass } from '../clock.mjs'
import { FOR_ALL, startSession } from './feishu-session.mjs'
import { startProgram } from './team-server.mjs'

const CODE = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))))
/** These can open it, and nobody else. */
export const onlyFor = (...people) => ({ visibility: 'people', role: 'view', grants: people.map(({ id }) => ({ userId: id, role: 'view' })) })
/** Beside `visibility: 'team'`: these may write there as well. */
export const mayWrite = (...people) => ({ writers: people.map(({ id }) => id) })

/**
 * Call it once in a file, with what `teamServer(…, { started: false })` gave.
 * @param {{ isProgram?: boolean }} [how] `isProgram`: the server is a program of its own, as it is started for real, and can be ended in the
 *   middle of anything (`dies`). Time cannot be let pass there, so such tests take as long as they do
 */
export function botTeam(team, { isProgram = false } = {}) {
  let program = null
  let people = []
  const ends = []
  const play = { feishu: null, colleague, alsoOpen, bot, soon, never, dies, starts, startsAnew }

  beforeEach(async () => {
    people = []
    play.feishu = await startFeishu({ clock: isProgram ? Date.now : now })
    process.env.FEISHU = play.feishu.address
    await starts()
  })
  afterEach(async () => {
    for (const end of ends.splice(0)) end()
    await program?.end()
    program = null
    await play.feishu.end()
    delete process.env.FEISHU
  })
  return play

  async function starts() {
    if (!isProgram) return team.start()
    program = await startProgram(CODE, team.folder, { FEISHU: play.feishu.address })
    team.address = program.address
    for (const { link } of people) link.server = team.address
  }

  /** At once, whatever it is at: what it has not written down is gone. */
  async function dies() {
    await program.end('SIGKILL')
  }

  /** The server is ended as it should be, and begins again on what it wrote down. */
  async function startsAnew() {
    await team.end()
    await team.start()
  }

  /**
   * Once this is so. Time goes by quickly meanwhile: what the server looks at every second and a half, and what has to rest for some seconds, is not waited for.
   * @template T @param {() => T | Promise<T>} check @returns {Promise<NonNullable<T>>}
   */
  async function soon(check, limit = isProgram ? 40_000 : 20_000) {
    for (const end = Date.now() + limit; Date.now() < end; await sleep(isProgram ? 100 : 25)) {
      const found = await check()
      if (found) return found
      if (!isProgram) pass(1_500)
    }
    throw new Error(`Did not happen: ${check}`)
  }

  /** Not within what is more than enough for it. */
  async function never(check, rounds = 40) {
    for (let round = 0; round < rounds; round++) {
      if (await check()) throw new Error(`Happened: ${check}`)
      if (!isProgram) pass(1_500)
      await sleep(isProgram ? 100 : 25)
    }
  }

  // ----- people -----

  /**
   * Somebody in the team, with their Orca open and a computer that is connected, and the same person in Feishu. The first one is the administrator.
   * @param {{ isSignedIn?: boolean }} [how] `isSignedIn`: to Feishu, by which the bots find them
   */
  async function colleague(name, { isSignedIn = true } = {}) {
    const first = people[0]
    const link = first ? await team.join(name, (await first.link.call('POST', '/api/invites')).code) : await team.join(name, 'setup')
    const email = `person-${people.length + 1}@example.com`
    const { id: hostId } = await link.call('POST', '/api/hosts', { name: `${name}的电脑`, place: 'local' })
    const one = {
      name, email, link, id: link.user.id, hostId, person: play.feishu.person(name, { email }), sessions: [],
      /** What their Orca was asked to begin: `{ title, text }`. How it fails: a message, and `isBegun` when the agent was started all the same. */
      begun: [], beginsBadly: null,
      /** What of their sessions their computer has given to the server, as it was asked for it. */
      handedOut: [],
      /** Their Orca Bots: by the id, what was said in each chat. */
      orcaBots: {},
      session: (title, how) => sessionOf(one, title, how), isIn: false, signsIn, signsOut,
      computerGoes: () => {}, computerComes: () => comes(one)
    }
    async function signsIn() {
      one.isIn = true
      await link.call('PUT', '/api/feishu/bot/me/email', { email })
    }
    async function signsOut() {
      one.isIn = false
      await link.call('DELETE', '/api/feishu/bot/me')
    }
    people.push(one)
    await comes(one)
    await listen(link, '/api/events', (method, params, claim) => orcaDoes(one, method, params, claim))
    if (isSignedIn) await one.signsIn()
    return one
  }

  /** The Orca of the same person on another computer of theirs, which has the same sessions. It connected last, so it is asked first. */
  async function alsoOpen(one) {
    const other = { ...one, begun: [], beginsBadly: null }
    await listen(one.link, '/api/events', (method, params, claim) => orcaDoes(other, method, params, claim))
    return other
  }

  async function comes(one) {
    one.computerGoes = await listen(one.link, `/api/hosts/${one.hostId}/events?claims=1`, (method, params, claim) => computerDoes(one, method, params, claim), () => Promise.all(one.sessions.map((session) => session.is())))
  }

  async function sessionOf(one, title, how) {
    const session = await startSession(one, title, how)
    one.sessions.push(session)
    return session
  }

  /** @param {() => unknown} [tells] what it says each time that it is connected @returns {Promise<() => void>} ends the listening */
  async function listen(link, where, does, tells = () => {}) {
    const over = new AbortController()
    ends.push(() => over.abort())
    const answer = async ({ method, params, callId }) => {
      const claim = (said = {}) => link.call('POST', `/api/calls/${callId}/claim`, said)
      const said = await does(method, params, claim).then((value) => ({ value: value ?? null }), ({ code = 'failed', message }) => ({ error: { code, message } }))
      await link.call('POST', `/api/calls/${callId}`, said)
    }
    await new Promise((resolve) => void link.listen(where, ({ type, data }) => {
      // Whatever does not get through: the server ended, or does not wait for it any more.
      if (type === 'connected') void Promise.resolve().then(tells).catch(() => {}).then(resolve)
      if (type === 'call') void answer(data).catch(() => {})
    }, over.signal))
    return () => over.abort()
  }

  // ----- what their computer and their Orca do -----

  async function computerDoes(one, method, params, claim) {
    if (method === 'ping') return null
    const session = one.sessions.find(({ sourceId }) => sourceId === params.sessionId)
    if (!session) throw new Error('没有这个会话')
    if (method === 'own.items') {
      one.handedOut.push(...session.items.filter(({ seq }) => seq > (params.after ?? 0)).slice(-params.limit))
      return session.items.filter(({ seq }) => seq > (params.after ?? 0)).slice(-params.limit)
    }
    if (method === 'session.state') return { state: session.state, ...(params.withLastSeq && { lastSeq: session.items.at(-1)?.seq ?? 0 }), ...(session.failed && { failed: session.failed }) }
    if (method === 'say') {
      if (!session.id && !(params.isUnshared && (params.own || params.isLetIn))) throw new Error('这个会话没有共享')
      if (session.isClosed) throw Object.assign(new Error('这个会话没有打开'), { code: 'closed' })
      if (params.mustClaim) await claim({ into: 'chat' })
      session.ago = params.ago
      return session.takes(params.from ? `【${params.from}】${params.text}` : params.text)
    }
    if (method === 'feishu.reach') return { reads: session.reads }
    if (method === 'feishu.answer') {
      await claim()
      return session.copy(params, claim)
    }
    throw new Error(`这个版本不认识 ${method}，请更新插件`)
  }

  async function orcaDoes(one, method, params, claim) {
    if (method === 'ping') return null
    const session = one.sessions.find(({ sourceId }) => sourceId === params.sessionId)
    if (method === 'queue.follow') return session ? { kind: 'chat', queue: session.told() } : { kind: 'none' }
    if (method === 'queue.act' && params.act === 'delete') return session.isTakenOut(params.id)
    if (method === 'open') return session.opens(params)
    if (method === 'feishu.bot.begin') return begin(one, params, claim)
    if (method === 'feishu.bot.askOrcaBot') return askOrcaBot(one, params, claim)
    if (method === 'feishu.bot.sessions') return one.sessions.map(({ sourceId, title, state }) => ({ hostId: one.hostId, sourceId, title, state })).toReversed()
    throw new Error(`这个版本不认识 ${method}，请更新插件`)
  }

  async function begin(one, { title, text }, claim) {
    await claim()
    if (one.beginsBadly && !one.beginsBadly.isBegun) throw new Error(one.beginsBadly.message)
    one.begun.push({ title, text })
    if (one.beginsBadly) throw Object.assign(new Error(one.beginsBadly.message), { code: 'unsure' })
    const session = await sessionOf(one, title, { isHere: true })
    session.takes(text)
    return { hostId: one.hostId, sourceId: session.sourceId }
  }

  /** A Bot says back what it was told, and how many things were said in that chat before. */
  async function askOrcaBot(one, { bot: id, chat, text }, claim) {
    await claim()
    const chats = one.orcaBots[id]
    const at = chat ?? `chat-${Object.keys(chats).length + 1}`
    const said = chats[at] ??= []
    said.push(text)
    await sleep(20)
    return { chat: at, text: `Bot 答：${text.split('\n')[0]}（第 ${said.length} 句）`, uses: [] }
  }

  // ----- bots -----

  /** A bot that is in use already, of an app that `by` had; it knows all who are signed in by now. */
  async function bot(by, name = '小助手') {
    const app = play.feishu.app(name)
    const { id } = await by.link.call('POST', '/api/feishu/bot/existing', { appId: app.id, secret: app.secret })
    const one = { id, name, app, by, about, knows, page, place, group, connects, binds, ties, privately, asks, answers, answered, says, answerTo, presses }
    await soon(async () => (await page()).state.is === 'online')
    for (const who of people.filter(({ isIn }) => isIn)) await soon(() => knows(who))
    return one

    /** Whether it knows this member in Feishu, as its maker reads it: there is a private chat of theirs then. */
    async function knows(who) {
      return who === by ? (await about(by)).knowsMe : (await page()).people.some((chat) => chat.who.id === who.id)
    }

    /** What stands of it in the list of all, for this person; nothing for anybody but its maker. */
    async function about(who) {
      return (await who.link.call('GET', '/api/feishu/bot/all')).bots.find((other) => other.id === id)
    }

    /** The page of this bot, as somebody sees it. */
    function page(who = by) {
      return who.link.call('GET', `/api/feishu/bot/one/${id}`)
    }

    async function place(chat, who = by) {
      return (await page(who)).groups.find(({ link }) => link?.endsWith(`=${encodeURIComponent(chat.id)}`))
    }

    /**
     * A group that the bot is in. @param {{ name: string, person: object }[]} within
     * @param {{ session?: object, by?: object, hands?: boolean, hasTopics?: boolean, reply?: string, style?: string }} [how] `session`: one that answers there, of `by`; `hands`: everybody in it can have it do something
     */
    async function group(called, within, { session, by: owner = by, hands = false, hasTopics, ...look } = {}) {
      const chat = play.feishu.group(called, within.map(({ person }) => person), { hasTopics })
      await play.feishu.addBot(chat, app)
      await soon(async () => (await place(chat))?.isExternal === false)
      if (session) await connects(chat, session, { by: owner, hands })
      if (Object.keys(look).length > 0) await owner.link.call('PATCH', `/api/feishu/bot/places/${(await place(chat)).id}`, look)
      return chat
    }

    /** As the plugin of its owner says which one it is: the server knows nothing of one that is only on their computer. */
    function whoIs({ hostId }, { id: shared, sourceId }) {
      return shared ? { session: shared } : { local: { host: hostId, session: sourceId } }
    }

    /** From now on, this session answers in that group. */
    async function connects(chat, session, { by: owner = by, hands = false } = {}) {
      const done = await ties(chat, whoIs(owner, session), owner)
      if (hands) await owner.link.call('PATCH', `/api/feishu/bot/places/${(await place(chat, owner)).id}`, { canAct: true, actAll: true })
      return done
    }

    /** From now on, this session answers for the bot. */
    function binds(session, owner = by) {
      return owner.link.call('PUT', `/api/feishu/bot/one/${id}/bound`, whoIs(owner, session))
    }

    async function ties(chat, who, owner = by) {
      return owner.link.call('POST', `/api/feishu/bot/places/${(await place(chat, owner)).id}/tie`, who)
    }

    /** Its maker chooses who answers in one private chat, their own or that of a colleague whom it knows. */
    async function privately(who, session) {
      if (who === by) return by.link.call('POST', `/api/feishu/bot/one/${id}/own/tie`, whoIs(by, session))
      const { id: placeId } = await soon(async () => (await page(by)).people.find((one) => one.who.id === who.id))
      return by.link.call('POST', `/api/feishu/bot/places/${placeId}/tie`, whoIs(by, session))
    }

    /** Somebody asks: in a group with the bot called, or in their private chat with it. */
    function asks(who, where, words, how = {}) {
      return play.feishu.say(who.person ?? who, where ?? app, words, { ...(where && { calls: [app] }), ...how })
    }

    /** All that the bot said under a message. */
    function says(message) {
      return play.feishu.under(message).filter(({ by: other }) => other === app).map(play.feishu.wordsOf)
    }

    /** What an agent said to it, wherever it stands under the question: `「标题」答：…`. */
    function answers(message) {
      return says(message).flatMap((words) => words.match(/「[^」]*」答：.*/g) ?? [])
    }

    /** The message with the answer to a question. */
    function answerTo(message) {
      return play.feishu.under(message).find((other) => other.by === app && play.feishu.wordsOf(other).includes('答：'))
    }

    /** Somebody presses a button that stands somewhere under a message, once it is there. */
    async function presses(who, message, words, fields) {
      const card = await soon(() => play.feishu.under(message).find((other) => play.feishu.buttonsOf(other).some((button) => button.words === words)))
      return play.feishu.press(who.person ?? who, card, words, fields)
    }

    /** Once it is answered. @returns {Promise<string>} */
    async function answered(message) {
      return (await soon(() => answers(message).length > 0 && answers(message)))[0]
    }
  }
}

export { FOR_ALL }
