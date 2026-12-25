/**
 * The bots themselves: how one is made, from the first press to the first answer in a group; that each is connected with
 * Feishu, once and only from here; and what is said when something of that is missing or was taken away.
 *
 * With one press on Feishu's own page somebody makes the app, and allows it what it needs. Some companies have an administrator allow it after that. Each step goes on by itself to the next one, and
 * where somebody stopped, they find it again.
 */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { cleanName } from '../../names.mjs'
import { NEEDED, SCOPES } from '../api.mjs'
import { note } from './cards.mjs'
import { createConnections } from './connections.mjs'

const APP_ID = /^cli_[0-9a-zA-Z]{8,40}$/
/** How often it is looked at again as long as something is missing, as an administrator's yes, and whether everything is still allowed. Nobody has to ask for it. */
const [ASK_SOON, ASK_AGAIN] = [60_000, 30 * 60_000]
const MAX_NAME = 24
const AWAY = '团队服务器连不上飞书，过一会儿再试'

/**
 * @param {{ nameOf: (userId: string) => string | undefined, api: ReturnType<typeof import('../api.mjs').createFeishuApi>, lock: ReturnType<typeof import('./secrets.mjs').createLock>, records: ReturnType<typeof import('./records.mjs').createRecords>,
 *   hear: (bot: object, type: string, event: object) => unknown, onOnline: (bot: object) => void, onMade: (bot: object) => void, notes: { leave: (userId: string, note: { key: string, kind: string, text: string, quote?: string, isNews?: boolean }) => void, done: (key: string) => void }, changed: () => void, log: (line: string) => void }} server
 *   `hear`: what happened to a bot in Feishu. `onMade`: it can be used from now on. `changed`: panels have something new to show
 */
export function createBots({ api, lock, records, nameOf, hear, onOnline, onMade, notes, changed, log }) {
  const { clientOf, stateOf, connect, setState, disconnect, lookedAt, looksAt, stop } = createConnections({ api, lock, records, hear, onOnline, changed })
  /** Bot -> the link that somebody is to press now, and what for: to make it, or to allow it more. */
  const links = new Map()
  for (const bot of records.bots()) if (bot.setup === 'confirm') records.changeBot(bot.id, { setup: 'expired' }) // nobody can ask any more what became of its link
  return { clientOf, stateOf, linkOf, begin, pick, linkAgain, existing, changeSecret, turn, remove, heardOne, keep, stop }

  function linkOf(botId) {
    const link = links.get(botId)
    return link && { link: link.link, until: link.until, isForMore: link.isForMore }
  }

  // ----- making one -----

  /** Nothing is asked before: the name is one that somebody can change on Feishu's page. @param {{ id: string, name: string }} user @param {string} [wanted] what it is to be called, as whoever is to answer by it */
  async function begin(user, wanted = '') {
    const names = new Set(records.bots().map(({ name }) => name))
    const plain = (cleanName(wanted) || `${user.name}的机器人`).slice(0, MAX_NAME)
    let name = plain
    for (let nth = 2; names.has(name); nth++) name = `${plain} ${nth}`
    const link = await newLink({ name })
    const bot = records.addBot({ name, madeBy: user.id, setup: 'confirm' })
    links.set(bot.id, { ...link, isForMore: false })
    changed()
    return bot
  }

  /** An app that somebody has is to be a bot here: they choose it on Feishu's page, and it is called what it is called there. */
  async function pick(user) {
    const link = await newLink({ picks: true })
    const bot = records.addBot({ name: '已有的应用', madeBy: user.id, setup: 'confirm', isOwnApp: true })
    links.set(bot.id, { ...link, isForMore: false })
    changed()
    return bot
  }

  /** The link was refused, is too old, or is to allow the app more than it may now: then Feishu's page shows only what is new. */
  async function linkAgain(bot) {
    const isForMore = Boolean(bot.appId)
    const known = links.get(bot.id)
    if (known && known.until - now() > 60_000) return
    links.set(bot.id, { ...await newLink(bot.isOwnApp && !bot.appId ? { picks: true } : { name: bot.name, appId: bot.appId }), isForMore })
    if (!isForMore) records.changeBot(bot.id, { setup: 'confirm' })
    changed()
  }

  async function newLink(about) {
    const { link, code, every, lasts } = await api.register(about).catch(({ message }) => {
      log(`没能向飞书要到创建机器人的链接：${message}`)
      throw new Refusal(502, 'feishu_away', AWAY)
    })
    return { link, code, every, until: now() + lasts, next: now() + every }
  }

  async function askWhetherMade(id, link) {
    link.next = now() + link.every
    const said = await api.registered(link.code).catch(({ message }) => log(`没能问到机器人建好了没有：${message}`))
    const bot = records.bot(id)
    if (!said || !bot || links.get(id) !== link) return // it was called off meanwhile
    if (said.state === 'waits' && link.until > now()) return
    if (said.state === 'slower') return void (link.every += 5_000)
    links.delete(id)
    if (said.state === 'made') return takeApp(bot, said, link.isForMore)
    if (!link.isForMore) records.changeBot(id, { setup: said.state === 'refused' ? 'refused' : 'expired' })
    changed()
  }

  /** Somebody has pressed it. Feishu says who that was: whether it is whoever asked for the link here is for people.mjs to find out, see `knowMaker` there. */
  async function takeApp(bot, { appId, secret, openId }, isForMore) {
    if (isForMore && appId !== bot.appId) return log(`补授权的时候飞书给了另一个应用 ${appId}，没有用它`)
    const taken = records.botOfApp(appId)
    if (taken && taken.id !== bot.id) {
      records.dropBot(bot.id)
      notes.leave(bot.madeBy, { key: `feishu bot ${bot.id}`, kind: 'bot.ready', text: isTaken(taken, bot.madeBy), isNews: true })
      return changed()
    }
    records.changeBot(bot.id, { appId, secret: lock.lock(secret), ...(!isForMore && { setup: 'check', pressedBy: openId }) })
    disconnect(bot.id)
    await check(records.bot(bot.id))
    changed()
  }

  /** One app is one bot. Whoever gets here has the app itself: so they hear with whom it is, though that bot is not in their list. */
  function isTaken({ name, madeBy }, userId) {
    return madeBy === userId ? `你选的应用已经接上了，就是机器人「${name}」` : `这个应用已经由 ${nameOf(madeBy) ?? '一位离开的同事'} 接进来了，一个应用只能接一次。要换成你的，请他先在“飞书 → 机器人”里删掉`
  }

  /** An app that somebody has made and set up by hand. */
  async function existing(user, login) {
    const about = await tried(login)
    const taken = records.botOfApp(login.appId)
    if (taken) throw new Refusal(409, 'taken', isTaken(taken, user.id))
    const bot = records.addBot({ name: about.name || '老应用', appId: login.appId, secret: lock.lock(login.secret), madeBy: user.id, setup: 'check', isOwnApp: true })
    await check(bot)
    changed()
    return bot
  }

  async function changeSecret(bot, login) {
    if (bot.appId && login.appId !== bot.appId) throw new Refusal(400, 'other_app', '这是另一个应用的 App ID。换应用的话，另外建一个机器人')
    await tried(login)
    records.changeBot(bot.id, { appId: login.appId, secret: lock.lock(login.secret) })
    disconnect(bot.id)
    await check(records.bot(bot.id))
    changed()
  }

  /** What somebody typed is looked at before anything of it is kept. */
  async function tried({ appId, secret }) {
    if (!APP_ID.test(appId)) throw new Refusal(400, 'bad_input', 'App ID 不对，它以 cli_ 开头')
    return api.app({ appId, secret }).whoAmI().catch(({ kind, message }) => {
      if (kind === 'secret' || kind === 'token') throw new Refusal(400, 'bad_secret', '飞书不认这个密钥。重新复制一遍再试。')
      if (kind === 'network' || kind === 'busy') throw new Refusal(502, 'feishu_away', AWAY)
      if (kind === 'notAllowed') return { openId: '', name: '', isOn: false } // the app has no bot yet: what is missing is said on its page
      throw new Refusal(400, 'feishu_refused', message)
    })
  }

  // ----- whether it can do what it is to do -----

  /** Goes on to the next step by itself once nothing is missing any more. */
  async function check({ id }) {
    const bot = records.bot(id)
    const client = connect(bot)
    if (!client) return
    looksAt(id)
    const about = await client.whoAmI().catch((error) => ({ error }))
    if (about.error && about.error.kind !== 'notAllowed') return noteTrouble(id, about.error)
    const granted = await client.scopes()
    const lacks = granted ? SCOPES.map(([scope]) => scope).filter((scope) => !granted.includes(scope)) : []
    const isReady = about.isOn === true && !NEEDED.some((scope) => lacks.includes(scope))
    const before = records.bot(id)
    if (!before) return // removed meanwhile
    const step = !isReady ? 'admin' : ['check', 'admin'].includes(before.setup) ? 'hello' : before.setup
    const after = records.changeBot(id, {
      ...(about.openId && { openId: about.openId }), ...(about.name && { name: about.name }), lacks: JSON.stringify(lacks), ...(before.setup !== null && { setup: step })
    })
    if (after.setup === 'hello' && before.setup !== 'hello') {
      if (before.setup === 'admin') notes.leave(before.madeBy, { key: `feishu bot ${id}`, kind: 'bot.ready', text: `机器人「${after.name}」批下来了，可以用了`, isNews: true })
      onMade(after)
    }
    void lookLike(id, client, about.picture ?? '').catch(({ message }) => log(`没能取到机器人的头像：${message}`))
    if (JSON.stringify([before.setup, before.lacks, before.name]) !== JSON.stringify([after.setup, after.lacks, after.name])) changed()
  }

  /** Its picture is the one that it has in Feishu, where people change it. */
  async function lookLike(id, client, address) {
    if (!address || records.pictureOf(id)?.from === address) return
    const picture = await client.picture(address)
    if (records.bot(id)) records.keepPicture(id, picture, address)
  }

  function noteTrouble(id, { kind, message }) {
    log(`机器人 ${id} 查不了：${message}`)
    if (kind === 'secret') setState(id, 'refused', '飞书不认它的密钥了')
  }

  /** Somebody has said something to it: so it hears. @param {object} bot @param {{ isGroup: boolean, chatId: string, messageId: string }} heard */
  function heardOne(bot, heard) {
    const { setup, name } = records.bot(bot.id) ?? {}
    if (setup !== 'hello') return
    records.changeBot(bot.id, { setup: 'group' })
    if (!heard.isGroup) void clientOf(bot.id)?.reply(heard.messageId, note(`收到了，我是${name}。`), { once: `hello ${bot.id}` }).catch(({ message }) => log(`机器人没能回第一句话：${message}`))
    changed()
  }

  /** The last two steps are seen from what is there: a group that it is in, and an answer that was given in one. */
  function goOn(bot) {
    const groups = records.placesOf(bot.id).filter(({ kind }) => kind === 'group')
    if (bot.setup === 'group' && groups.length > 0) return next(bot, 'answer')
    if (bot.setup === 'answer' && groups.length === 0) return next(bot, 'group')
    const isIn = (placeId) => groups.some(({ id }) => id === placeId)
    if (bot.setup === 'answer' && records.asksOf(bot.id, 20).some(({ how, placeId }) => ['ok', 'ticket'].includes(how) && isIn(placeId))) next(bot, null)
  }

  function next(bot, setup) {
    records.changeBot(bot.id, { setup })
    changed()
  }

  /** One that is stopped stays connected: it says that it is stopped to whoever speaks to it. */
  function turn(bot, isOn) {
    records.changeBot(bot.id, { isOn })
    changed()
  }

  /** Here it is gone at once. The app in Feishu is still there, and is for its maker to delete. */
  function remove(bot) {
    links.delete(bot.id)
    disconnect(bot.id)
    records.dropBot(bot.id)
    changed()
  }

  /** From time to time. @param {boolean} mayBe whether the bots are turned on at this server */
  function keep(mayBe) {
    if (!mayBe) return stop()
    for (const [id, link] of links) if (link.next <= now()) void askWhetherMade(id, link).catch(({ message }) => log(`机器人没能建好：${message}`))
    for (const bot of records.bots()) {
      connect(bot)
      const last = lookedAt(bot.id)
      const isWaiting = ['check', 'admin'].includes(bot.setup) || JSON.parse(bot.lacks ?? '[]').length > 0
      if (last !== null && now() - last > (isWaiting ? ASK_SOON : ASK_AGAIN)) void check(bot).catch(({ message }) => log(`机器人没能查一遍：${message}`))
      goOn(bot)
    }
  }
}

export const introduction = (bot, answerer) => `我是${bot.name}，@我 就能问，由 ${answerer.owner} 的${answerer.title ? `「${answerer.title}」` : ' AI '}来答。`
