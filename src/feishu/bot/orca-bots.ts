/**
 * Speaks with this person's Orca Bots, by Orca's command: which there are, a new chat of one with a question, and going on in
 * a chat. A Bot keeps its memory, its skills and its ways in all of them; what is said in one chat is not known in another.
 *
 * Orca gives a new chat of a Bot only as the answer to a letter to it. The letter is of the kind `handoff`: with `question`
 * the Bot would answer by a letter, too, and not in the chat. (By Orca's source, 302b45e6: bot.ts, orchestration-send-spec.ts,
 * agent-conversations.ts. That it takes a letter from a sender that is a plugin was not tried yet.)
 *
 * Orca says when a turn is over, and not which words were said in it. So the answer is looked up behind the words that were
 * asked, as this person can speak with the Bot in the same chat. It is cleaned like everything that leaves this computer.
 */
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createCleaner } from '../../../host/clean.mjs'
import type { askOrca, OrcaCommandError } from '../../orca-command'
import { BegunError } from '../../worker/begun'
import type { OrcaBot, OwnOrcaBots } from './protocol'

const SENDER = 'plugin:team-sessions'
const ADDRESS = 'orca_session_id:'
/** The server waits ten minutes. */
const LIMIT = 9.5 * 60_000
/** Orca's command is given half a minute for one thing. */
const [WAIT_SECONDS, LOOK_EVERY] = [20, 3_000]
const READ = 100
/** So much of a question has to stand in what somebody said to the Bot. A letter has more round it. */
const SAME = 100

type Entry = { kind: 'message'; role: string; text: string; tools?: { name: string }[]; shortened?: true } | { kind: 'tool'; name: string } | { kind: 'approval' | 'question'; text: string; pending: boolean } | { kind: 'error'; text: string }
type Said = Extract<Entry, { kind: 'message' }>
type Chat = { state?: string; entries: Entry[] }
type Waited = { status: 'done'; outcome: string } | { status: 'timed_out'; blockedOn?: 'question' | 'permission' } | { status: 'unproven' | 'fenced' | 'refused'; reason?: string }

export type Answered = { chat: string; text: string; uses: { name: string }[] }
/** Older versions of Orca have no Bots, or no command for them. */
const isTooOld = ({ message }: Error) => /unknown command|method_not_found|incompatible|not.*(?:recognized|supported)/i.test(message)
export const TOO_OLD = '这个版本的 Orca 还不能从外面和它的 Bot 说话，要更新 Orca'
const isSaidBy = (role: string) => (one: Entry): one is Said => one.kind === 'message' && one.role === role
const tight = (text: string) => text.replace(/\s+/g, '')
/** With these, Orca's command does not know itself whether it was done. */
const mayBeDone = ({ code }: OrcaCommandError) => code === 'cut_off' || code === 'failed'

/** A Bot belongs to no project whose files say what is a password there. Known are the ways to write one, this program's environment, and what stands in the `.env` of the home folder. */
async function cleaned(text: string): Promise<string> {
  const cleaner = await createCleaner({ projectRoot: path.join(homedir(), '.no-project'), folders: [homedir()], home: homedir() })
  return cleaner.cleanText(text)
}

export class OrcaBots {
  readonly #ask: typeof askOrca
  readonly #log: (line: string) => void

  constructor(ask: typeof askOrca, log: (line: string) => void) {
    this.#ask = ask
    this.#log = log
  }

  /** Those that are not paused. @returns {{ bots: null }} with why, where this Orca does not say */
  async list(): Promise<{ bots: OrcaBot[] | null; why: string }> {
    const { bots, why } = await this.all()
    return { bots: bots && bots.filter(({ isPaused }) => !isPaused).map(({ id, name }) => ({ id, name })), why }
  }

  /** All that there are, the paused ones as well. */
  async all(): Promise<OwnOrcaBots> {
    try {
      const { bots } = await this.#ask<{ bots: (OrcaBot & { paused?: boolean })[] }>('bot', 'list')
      return { bots: bots.map(({ id, name, paused }) => ({ id, name, isPaused: Boolean(paused) })), why: '' }
    } catch (error) {
      this.#log(`没能问到 Orca 有哪些 Bot：${(error as Error).message}`)
      return { bots: null, why: isTooOld(error as Error) ? TOO_OLD : '没能问到 Orca 有哪些 Bot' }
    }
  }

  /** @param chat an earlier one of this Bot, to go on in; without one, or once that is gone, it begins another, called `title` @param claim see `WorkerPage.calls` */
  async ask({ bot, chat, title, text }: { bot: string; chat: string | null; title: string; text: string }, claim: () => Promise<unknown>): Promise<Answered> {
    const { bots, why } = await this.list()
    if (!bots?.some(({ id }) => id === bot)) throw new Error(why || '主人的 Orca 里没有这个 Bot，可能停着或者删掉了') // another computer of theirs may have it
    await claim()
    const end = Date.now() + LIMIT
    if (chat) {
      const sent = await this.#ask<{ status: string; receipt?: { requestId: string } }>('agent', 'send', `${ADDRESS}${chat}`, '--text', text).catch((error: OrcaCommandError) => {
        if (mayBeDone(error)) throw new BegunError('不确定这句话送到它那里没有，到 Orca 里看一眼')
        if (error.code !== 'agent_unknown' && error.code !== 'agent_unavailable') throw error
        return null // somebody has closed it
      })
      if (sent?.receipt) return this.#answerTo(chat, sent.receipt.requestId, text, end).catch(notDone)
    }
    const { message } = await this.#ask<{ message?: { to_handle?: string } }>('orchestration', 'send', '--from', SENDER, '--to', `bot:${bot}`, '--chat', 'new', '--type', 'handoff', '--subject', title, '--body', text, '--full').catch((error: OrcaCommandError) => {
      this.#log(`Orca 没有收下给 Bot 的话：${error.message}`)
      if (mayBeDone(error)) throw new BegunError('不确定这句话送到它那里没有，到 Orca 里看一眼')
      throw new Error(isTooOld(error) ? TOO_OLD : 'Orca 没有收下这句话，这个 Bot 可能停着或者删掉了')
    })
    const made = message?.to_handle?.startsWith(ADDRESS) ? message.to_handle.slice(ADDRESS.length) : null
    if (!made) throw new BegunError('Orca 收下了，但没有说是哪个聊天，到 Orca 里看一眼')
    return this.#firstAnswer(made, text, end).catch(notDone)
  }

  /** Orca knows when the turn has ended that took these words. */
  async #answerTo(chat: string, request: string, text: string, end: number): Promise<Answered> {
    while (Date.now() < end) {
      const waited = await this.#ask<Waited>('agent', 'wait', request, '--timeout', String(WAIT_SECONDS)).catch((error: Error) => ({ status: 'timed_out', error }) as Waited)
      if (waited.status === 'timed_out') {
        if (waited.blockedOn) throw new Error('这个 Bot 在等主人到 Orca 里点一下，点了再问一遍')
        continue
      }
      if (waited.status !== 'done' || waited.outcome !== 'success') throw new Error('这个 Bot 没有答完，到 Orca 里看一眼')
      return this.#saidTo(chat, text)
    }
    throw new Error('这个 Bot 太久没有答完，到 Orca 里看一眼')
  }

  /** Of a letter there is no such word: it is looked at until the Bot has said something and rests. */
  async #firstAnswer(chat: string, text: string, end: number): Promise<Answered> {
    while (Date.now() < end) {
      await sleep(LOOK_EVERY)
      const { state, entries } = await this.#read(chat).catch((): Chat => ({ entries: [] })) // it is only being made
      if (entries.some((one) => (one.kind === 'approval' || one.kind === 'question') && one.pending)) throw new Error('这个 Bot 在等主人到 Orca 里点一下，点了再问一遍')
      const last = entries.at(-1)
      if (state === 'done' && last?.kind === 'message' && last.role === 'assistant') return this.#saidTo(chat, text)
      if (state === 'done' && last?.kind === 'error') throw new Error('这个 Bot 出错了，到 Orca 里看一眼')
    }
    throw new Error('这个 Bot 太久没有答完，到 Orca 里看一眼')
  }

  /** What it said to these words, and what it did for that: up to where somebody spoke again. */
  async #saidTo(chat: string, words: string): Promise<Answered> {
    const { entries } = await this.#read(chat)
    const [isSpoken, sought] = [isSaidBy('user'), tight(words).slice(0, SAME)]
    const at = entries.findLastIndex((one) => isSpoken(one) && tight(one.text).includes(sought))
    if (at < 0) throw new Error('没认出这个 Bot 的哪一段是答这一句的，到 Orca 里看一眼')
    const after = entries.slice(at + 1)
    const next = after.findIndex(isSpoken)
    const since = next < 0 ? after : after.slice(0, next)
    const said = since.findLast(isSaidBy('assistant'))
    if (!said) throw new Error(next < 0 ? '这个 Bot 没有说话，到 Orca 里看一眼' : '主人在 Orca 里接着跟这个 Bot 说了别的，这一句没有单独的回答')
    const uses = since.flatMap((one) => (one.kind === 'tool' ? [{ name: one.name }] : one.kind === 'message' ? one.tools ?? [] : []))
    return { chat, text: await cleaned(said.shortened ? `${said.text}\n\n（后面还有，全文在 Orca 里看）` : said.text), uses: uses.map(({ name }) => ({ name })) }
  }

  #read(chat: string): Promise<Chat> {
    return this.#ask<Chat>('agent', 'read', `${ADDRESS}${chat}`, '--limit', String(READ))
  }
}

/** The Bot has the question already: nobody else is asked. */
function notDone(error: Error): never {
  throw new BegunError(error.message)
}
