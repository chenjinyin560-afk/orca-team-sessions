/**
 * Speaks with this person's Orca Bots, by Orca's command: which there are, a new chat of one with a question, and going on in
 * a chat. A Bot keeps its memory, its skills and its ways in all of them; what is said in one chat is not known in another.
 *
 * Orca gives a new chat of a Bot only as the answer to a letter to it. The letter is of the kind `handoff`: with `question`
 * the Bot would answer by a letter, too, and not in the chat. (By Orca's source, 302b45e6: bot.ts, orchestration-send-spec.ts,
 * agent-conversations.ts. That it takes a letter from a sender that is a plugin was not tried yet.)
 */
import { setTimeout as sleep } from 'node:timers/promises'
import type { askOrca, OrcaCommandError } from '../../orca-command'
import type { OrcaBot } from './protocol'

const SENDER = 'plugin:team-sessions'
const ADDRESS = 'orca_session_id:'
/** The server waits ten minutes. */
const LIMIT = 9.5 * 60_000
/** Orca's command is given half a minute for one thing. */
const [WAIT_SECONDS, LOOK_EVERY] = [20, 3_000]
const READ = 40

type Entry = { kind: 'message'; role: string; text: string; tools?: { name: string }[]; shortened?: true } | { kind: 'tool'; name: string } | { kind: 'approval' | 'question'; text: string; pending: boolean } | { kind: 'error'; text: string }
type Chat = { state?: string; entries: Entry[] }
type Waited = { status: 'done'; outcome: string } | { status: 'timed_out'; blockedOn?: 'question' | 'permission' } | { status: 'unproven' | 'fenced' | 'refused'; reason?: string }

export type Answered = { chat: string; text: string; uses: { name: string }[] }
/** Older versions of Orca have no Bots, or no command for them. */
const isTooOld = ({ message }: Error) => /unknown command|method_not_found|incompatible|not.*(?:recognized|supported)/i.test(message)
export const TOO_OLD = '这个版本的 Orca 还不能从外面和它的 Bot 说话，要更新 Orca'

export class OrcaBots {
  readonly #ask: typeof askOrca
  readonly #log: (line: string) => void

  constructor(ask: typeof askOrca, log: (line: string) => void) {
    this.#ask = ask
    this.#log = log
  }

  /** Those that are not paused. @returns {{ bots: null }} with why, where this Orca does not say */
  async list(): Promise<{ bots: OrcaBot[] | null; why: string }> {
    try {
      const { bots } = await this.#ask<{ bots: (OrcaBot & { paused?: boolean })[] }>('bot', 'list')
      return { bots: bots.filter(({ paused }) => !paused).map(({ id, name }) => ({ id, name })), why: '' }
    } catch (error) {
      this.#log(`没能问到 Orca 有哪些 Bot：${(error as Error).message}`)
      return { bots: null, why: isTooOld(error as Error) ? TOO_OLD : '没能问到 Orca 有哪些 Bot' }
    }
  }

  /** @param chat an earlier one of this Bot, to go on in; without one, or once that is gone, it begins another, called `title` */
  async ask({ bot, chat, title, text }: { bot: string; chat: string | null; title: string; text: string }): Promise<Answered> {
    const end = Date.now() + LIMIT
    if (chat) {
      const sent = await this.#ask<{ status: string; receipt?: { requestId: string } }>('agent', 'send', `${ADDRESS}${chat}`, '--text', text).catch((error: OrcaCommandError) => {
        if (error.code !== 'agent_unknown' && error.code !== 'agent_unavailable') throw error
        return null // somebody has closed it
      })
      if (sent?.receipt) return this.#answerTo(chat, sent.receipt.requestId, end)
    }
    const { message } = await this.#ask<{ message?: { to_handle?: string } }>('orchestration', 'send', '--from', SENDER, '--to', `bot:${bot}`, '--chat', 'new', '--type', 'handoff', '--subject', title, '--body', text, '--full').catch((error: Error) => {
      this.#log(`Orca 没有收下给 Bot 的话：${error.message}`)
      throw new Error(isTooOld(error) ? TOO_OLD : 'Orca 没有收下这句话，这个 Bot 可能停着或者删掉了')
    })
    const made = message?.to_handle?.startsWith(ADDRESS) ? message.to_handle.slice(ADDRESS.length) : null
    if (!made) throw new Error('Orca 收下了，但没有说是哪个聊天，到 Orca 里看一眼')
    return this.#firstAnswer(made, end)
  }

  /** Orca knows when the turn has ended that took these words. */
  async #answerTo(chat: string, request: string, end: number): Promise<Answered> {
    while (Date.now() < end) {
      const waited = await this.#ask<Waited>('agent', 'wait', request, '--timeout', String(WAIT_SECONDS)).catch((error: Error) => ({ status: 'timed_out', error }) as Waited)
      if (waited.status === 'timed_out') {
        if (waited.blockedOn) throw new Error('这个 Bot 在等主人到 Orca 里点一下，点了再问一遍')
        continue
      }
      if (waited.status !== 'done' || waited.outcome !== 'success') throw new Error('这个 Bot 没有答完，到 Orca 里看一眼')
      return this.#lastSaid(chat)
    }
    throw new Error('这个 Bot 太久没有答完，到 Orca 里看一眼')
  }

  /** Of a letter there is no such word: it is looked at until the Bot has said something and rests. */
  async #firstAnswer(chat: string, end: number): Promise<Answered> {
    while (Date.now() < end) {
      await sleep(LOOK_EVERY)
      const { state, entries } = await this.#read(chat).catch((): Chat => ({ entries: [] })) // it is only being made
      if (entries.some((one) => (one.kind === 'approval' || one.kind === 'question') && one.pending)) throw new Error('这个 Bot 在等主人到 Orca 里点一下，点了再问一遍')
      const last = entries.at(-1)
      if (state === 'done' && last?.kind === 'message' && last.role === 'assistant') return this.#lastSaid(chat)
      if (state === 'done' && last?.kind === 'error') throw new Error('这个 Bot 出错了，到 Orca 里看一眼')
    }
    throw new Error('这个 Bot 太久没有答完，到 Orca 里看一眼')
  }

  /** What it said last, and what it did for that since somebody spoke. */
  async #lastSaid(chat: string): Promise<Answered> {
    const { entries } = await this.#read(chat)
    const since = entries.slice(entries.findLastIndex((one) => one.kind === 'message' && one.role === 'user') + 1)
    const said = since.findLast((one): one is Extract<Entry, { kind: 'message' }> => one.kind === 'message' && one.role === 'assistant')
    if (!said) throw new Error('这个 Bot 没有说话，到 Orca 里看一眼')
    const uses = since.flatMap((one) => (one.kind === 'tool' ? [{ name: one.name }] : one.kind === 'message' ? one.tools ?? [] : []))
    return { chat, text: said.shortened ? `${said.text}\n\n（后面还有，全文在 Orca 里看）` : said.text, uses: uses.map(({ name }) => ({ name })) }
  }

  #read(chat: string): Promise<Chat> {
    return this.#ask<Chat>('agent', 'read', `${ADDRESS}${chat}`, '--limit', String(READ))
  }
}
