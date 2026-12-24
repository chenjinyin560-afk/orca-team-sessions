/**
 * Questions that a ticket can answer: how far it is, whether it can be tested, where. They are answered from the ticket at
 * once, without anybody's agent and without anybody's yes. What a ticket says, `../tickets.mjs` gives.
 */
import { clockWords, short } from './words.mjs'

/** How a number is written: `#0001`, `#1`, or four digits by themselves. */
const NUMBERED = /#\s*(\d{1,8})\b/g
const BARE = /(?<![\d.:-])\d{4}(?![\d.:-])/g
const ASKS_HOW_FAR = /能测|可以测|测了吗|好了吗|好了没|修好|改好|到哪|进度|谁在|等谁|状态|地址|怎么样了|关了吗/
/** Without a number, only this is about tickets for sure: “地址是什么” may be for the agent. */
const ASKS_OF_OWN = /能测|可以测|测了吗|修好|改好|我的单|我提的/
const [MOST_LISTED, MOST_SAID] = [4, 160]
const LIMIT = 20_000
/** Older than this, it is said when a ticket was read. */
const FRESH = 60_000

const asksHowFar = (words) => ASKS_HOW_FAR.test(words)
/** @returns {string[]} the numbers in it, each once, as `#0001` */
export function numbersIn(words) {
  const numbers = [...words.matchAll(NUMBERED)].map(([, number]) => number)
  const found = numbers.length > 0 ? numbers : asksHowFar(words) ? words.match(BARE) ?? [] : []
  return [...new Set(found.map((number) => `#${String(Number(number)).padStart(4, '0')}`))].slice(0, MOST_LISTED)
}

/** Whether it is about how far one ticket is, by its number. What stands on it is only for whoever may see it in 飞书项目, and so for nobody whom the bot does not know. */
export const asksOfTicket = (words) => asksHowFar(words) && numbersIn(words).length > 0

const lastWords = ({ last }, now) => (last ? `${last.by.name} ${clockWords(last.at, now)} 写的：“${short(last.text, MOST_SAID)}”` : '')

/** One ticket, in a sentence or two: whether it can be tested, whom it waits for, and what was said on it last. */
export function aboutTicket(ticket, now) {
  const { no, stage, waitsFor, testAt, link } = ticket
  const waits = waitsFor ? `在等 ${waitsFor.name}` : ''
  const is = {
    test: `${no} 能测了${waits && `，${waits} 复测`}。${testAt ? `地址：${testAt}。` : ''}`,
    closed: `${no} 已经关了。`,
    again: `${no} 还不能测，${waitsFor ? `现在等 ${waitsFor.name} 改，` : ''}是退回的。`,
    todo: `${no} 还不能测${waitsFor ? `，现在等 ${waitsFor.name} 改` : ''}。`
  }[stage]
  return [is, lastWords(ticket, now), link && `[在飞书项目里看](${link})`].filter(Boolean).join(' ')
}

/** Asked without a number: those of whoever asks. */
function ownTickets(tickets) {
  const [ready, again] = ['test', 'again'].map((wanted) => tickets.filter(({ stage }) => stage === wanted))
  const names = (list) => (list.length > 0 ? `：${list.slice(0, MOST_LISTED).map(({ no }) => no).join('、')}${list.length > MOST_LISTED ? ' 等' : ''}` : '')
  return `你的单里，能测的 ${ready.length} 张${names(ready)}；退回以后还在改的 ${again.length} 张${names(again)}。问哪一张，写上单号。`
}

/**
 * @param {ReturnType<typeof import('../tickets.mjs').createTickets>} tickets
 * @param {{ words: string, chat: string | null, person: { openId: string, name: string, userId: string } }} asked
 * @returns {Promise<{ answer: string, when: string, ticket: import('../tickets.mjs').Ticket | null } | null>} null: it is nothing that a ticket says
 */
export async function fromTickets(tickets, { words, chat, person }, now) {
  const nos = numbersIn(words)
  if (!tickets.isThere() || !(nos.length > 0 ? ASKS_HOW_FAR : ASKS_OF_OWN).test(words)) return null
  const found = await Promise.race([
    tickets.ticketsFor({ nos, chat, person }).catch(() => []), new Promise((resolve) => setTimeout(resolve, LIMIT, []).unref())
  ])
  const known = found.filter(({ mayKnow }) => mayKnow)
  const [first] = known
  const when = known.length > 0 && now - Math.min(...known.map(({ readAt }) => readAt)) > FRESH ? `${clockWords(Math.min(...known.map(({ readAt }) => readAt)), now)} 读到的` : '刚刚'
  if (nos.length === 0) return known.length > 0 ? { answer: ownTickets(known), when, ticket: null } : null
  const missing = nos.filter((no) => !known.some((ticket) => ticket.no === no))
  const said = [...known.map((ticket) => aboutTicket(ticket, now)), ...(missing.length > 0 ? [`没有找到 ${missing.join('、')}，看一下单号对不对。`] : [])]
  return { answer: said.join('\n\n'), when, ticket: known.length === 1 ? first : null }
}
