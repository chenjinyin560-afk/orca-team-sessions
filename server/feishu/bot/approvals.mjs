/**
 * An agent waits for its owner to allow a step, or to answer something, and they are not at their computer: after a minute a
 * card is in their own private chat with the bot, with all of what the agent wants to do. Nobody else gets one. Once it is
 * not waited for any more, wherever that was settled, the card says so.
 *
 * Such a card brings the title of a session, and a command out of it, to Feishu. So it is only sent of sessions that their
 * owner has answer there; of all others only once they have turned that on, where it says what is sent.
 *
 * Whether 批准 can stand on that card is for Orca to say. For what runs in one of its chats it takes that from a person at its
 * own window or phone alone, and refuses plugins on purpose: there the card says where to go. In a terminal the plugin could
 * type it, after a look at whether the screen shows this very question.
 */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'
import { unwaited } from '../../unasked.mjs'
import { approvalCard } from './cards.mjs'
import { NotAnyMore } from './outbox.mjs'
import { nameOf } from './words.mjs'

/**
 * Whether somebody can allow a step from Feishu at all, in a terminal. Turned off until the owner of this project has
 * decided it: it runs a command on somebody's computer.
 */
const MAY_APPROVE = false
/** Whoever sits at their computer has answered by then. */
const WAITS = 60_000
/** What is longer than this cannot be read on a phone before somebody says yes to it. */
const MOST_CODE = 6_000
const NEWEST = 40
/** The step with which Claude Code asks its owner something, and the one with which it shows a plan. */
const [ASKS, PLANS] = ['AskUserQuestion', 'ExitPlanMode']

/** The step that is waited for: the first of the last message's that has no result. @param {object[]} items oldest first */
function openStep(items) {
  const last = items.findLast(({ kind }) => kind === 'assistant')
  const answered = new Set(items.flatMap(({ blocks }) => blocks.filter(({ t }) => t === 'result').map(({ id }) => id)))
  const same = items.filter((item) => item === last || (last?.mid && item.mid === last.mid))
  return same.flatMap(({ blocks }) => blocks).find(({ t, id }) => t === 'use' && !answered.has(id)) ?? null
}

/** The whole of what it wants to do. `isWhole`: false where something was left out of it, or it is too long: then nobody can say yes to it from here. */
function asked({ name, input = {} }) {
  if (name === ASKS) {
    const [first, ...others] = Array.isArray(input.questions) ? input.questions : []
    return { isQuestion: true, what: `${first?.question ?? ''}${others.length > 0 ? `\n（一共 ${others.length + 1} 个问题）` : ''}`, code: null, options: (first?.options ?? []).map(({ label }) => String(label)), isWhole: others.length === 0 }
  }
  const code = typeof input.command === 'string' ? input.command : name === PLANS ? String(input.plan ?? '') : JSON.stringify(input, null, 1)
  const what = typeof input.command === 'string' ? String(input.description ?? '') : name === PLANS ? '请你看一眼它的计划' : `要用 ${name}`
  return { isQuestion: false, what, code: code.slice(0, MOST_CODE), options: [], isWhole: code.length <= MOST_CODE && !code.includes('[REDACTED') }
}

/**
 * @param {{ store: import('../../store.mjs').Store, live: import('../../live.mjs').Live, records: ReturnType<typeof import('./records.mjs').createRecords>,
 *   outbox: ReturnType<typeof import('./outbox.mjs').createOutbox>, clientOf: (botId: string) => any, log: (line: string) => void }} server
 */
export function createApprovals({ store, live, records, outbox, clientOf, log }) {
  /** Session and step -> since when it is waited for, as far as this server saw. */
  const waiting = new Map()
  return { look, answer }

  function isTold({ id, ownerId }) {
    return records.answersInFeishu(id, ownerId) || records.tellsAll(ownerId)
  }

  /** From time to time. */
  function look() {
    const open = new Map()
    for (const userId of records.linkedMembers()) {
      for (const session of store.listSessions({ me: userId, ownerId: userId, running: true, limit: 50 })) {
        const step = session.state === 'waiting' && openStep(records.newestItems(session.id, NEWEST))
        if (step) open.set(`${session.id} ${step.id}`, { session, step })
      }
    }
    for (const key of waiting.keys()) if (!open.has(key)) waiting.delete(key)
    for (const card of records.cardsOut()) if (!open.has(card.key)) void unwaited(log, () => isOver(card))
    for (const [key, { session, step }] of open) {
      const since = waiting.get(key) ?? now()
      waiting.set(key, since)
      if (now() - since >= WAITS && isTold(session) && !records.cardOut(key)) void unwaited(log, () => show(key, session, step))
    }
  }

  async function show(key, session, step) {
    const link = linkFor(session)
    if (!link) return
    const wait = asked(step)
    const canAnswer = MAY_APPROVE && !wait.isQuestion && wait.isWhole && await canType(session)
    const title = `「${nameOf(session.title)}」${wait.isQuestion ? '在等你回答' : '等你批准'}`
    const left = wait.isWhole || wait.isQuestion ? wait.what : `${wait.what}\n（这里看不全，或者里面有去掉的密码，到 Orca 里看。）`
    records.keepCard({ key, sessionId: session.id, botId: link.botId, openId: link.openId, title, what: left, code: wait.code }) // before it is sent, or it would be sent twice
    const card = approvalCard({ title, what: left, code: wait.code, options: wait.options }, canAnswer ? { yes: { do: 'approve', key, yes: true }, no: { do: 'approve', key, yes: false } } : null)
    const sent = await outbox.quietly(() => outbox.say({ botId: link.botId, openId: link.openId }, card, { once: `${key} waits`, still: () => requireTold(session, link), sessionId: session.id, text: title }))
    if (sent) records.keepCard({ key, messageId: sent.messageId, chatId: sent.chatId })
    else records.dropCard(key)
  }

  /** Right before it goes out: they can have changed their mind, or signed out. */
  function requireTold(session, { botId, openId }) {
    if (!isTold(session) || records.person(botId, openId)?.userId !== session.ownerId) throw new NotAnyMore('changed')
  }

  /** With the bot that this session answers through, if its owner has shown themselves to that one; else with one that they have made: a colleague’s has nothing to do with their other sessions. */
  function linkFor(session) {
    const links = records.linksOf(session.ownerId).filter(({ botId }) => clientOf(botId) && records.bot(botId)?.isOn)
    const own = new Set(records.placesWith(session.id).map(({ botId }) => botId))
    return links.find(({ botId }) => own.has(botId)) ?? links.find(({ botId }) => records.bot(botId).madeBy === session.ownerId)
  }

  async function isOver({ key, botId, chatId, messageId, title, what, code }, words = '已经处理过了。') {
    records.dropCard(key)
    if (messageId) await outbox.quietly(() => outbox.change(botId, chatId, messageId, approvalCard({ title, what, code, isOver: words }, null)))
  }

  // ----- saying yes from there -----

  function ask({ ownerId, hostId, sourceId }, method, params = {}) {
    return live.call(`user:${ownerId}`, method, { hostId, sessionId: sourceId, ...params }, { timeout: 30_000, words: { unsure: '不确定按上了没有，到 Orca 里看一眼' } })
  }

  async function canType(session) {
    return ask(session, 'feishu.bot.canApprove').then((said) => said === true, ({ message }) => {
      log(`没能问到能不能在飞书里批准：${message}`)
      return false
    })
  }

  /** Only its owner themselves, only of what the card said, and only while it is still waited for. @returns {Promise<string>} what became of it */
  async function answer(user, key, yes) {
    const card = records.cardOut(key)
    const session = card && store.getSession(card.sessionId)
    if (!MAY_APPROVE) throw new Refusal(403, 'forbidden', '现在只能在 Orca 里点')
    if (session?.ownerId !== user.id) throw new Refusal(403, 'forbidden', '只有会话的主人能批准')
    const step = session.state === 'waiting' ? openStep(records.newestItems(session.id, NEWEST)) : null
    if (!step || `${session.id} ${step.id}` !== key) throw new Refusal(409, 'settled', '已经不等这一步了')
    await ask(session, 'feishu.bot.approve', { code: card.code, yes })
    const words = yes ? '你在飞书里批准了。' : '你在飞书里没有同意。'
    void unwaited(log, () => isOver(card, words))
    return words
  }
}
