/**
 * What the command `team` asks for is what the panel asks for: the same names, answered by the same functions. So whatever
 * part of the worker answers the panel is noted here, and nothing has to be written a second time for agents.
 *
 * Which of them an agent gets at all, each part of the command says (`asks` in host/cli/part.mjs): all others are not
 * answered, whoever asks and from whichever computer. What changes something for others is in none of those lists; it is
 * asked for only by what sends a draft, once this person has pressed; and from the panel only where that is really open.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaWorkerApi, PanelRequestContext } from 'orca/worker'
import { MAY_ASK } from '../../host/cli/index.mjs'
import { TeamError } from '../../host/cli/part.mjs'
import { ToolError } from '../feishu/project/tool'
import type { Answer } from '../protocol'
import { failureOf, failureOfChange, ok } from '../worker/answers'
import { goesFar, lookAtFar, mayAskFar } from './far'
import { isGuarded, KnownPanels } from './known-panels'

type Handler = (input: unknown, context: Partial<PanelRequestContext>) => unknown
/** Answers a command itself, with the value; what it throws is made an answer here. `isChange`: it may have been done although it failed. */
export type Own = Record<string, (input: never, caller: Caller) => unknown>
/** Where a command was called: what its program could tell (`team.mjs`), and the computer, null for the one that Orca runs on. */
export type Caller = { from: { sessions: { agent: string; id: string }[]; chat?: string; terminal?: string; workspaceId?: string }; hostId: string | null }

const handlers = new Map<string, Handler>()

/** Reading the login takes a moment; where a locked key store holds it up, whoever asks is not kept for good. */
const LOGIN_LIMIT = 5_000
let whenKnown: () => Promise<void> = async () => {}
/** Before the login has been read, every answer would be that nobody is in a team: an open panel would show that, and an agent would tell it to its person. */
const loginRead = () => Promise.race([whenKnown(), sleep(LOGIN_LIMIT, undefined, { ref: false })])

/**
 * The same Orca for all that follows, only that what is answered to the panel is known here, too, that nothing is changed
 * for any other than the panel that this person has open, and that nobody is answered before it is known who that person is.
 * @param isRead done once the login has been read
 */
export function knownHere(orca: OrcaWorkerApi, isRead: () => Promise<void>): OrcaWorkerApi {
  whenKnown = isRead
  const panels = new KnownPanels(orca)
  const answers = orca.panels.handle as (name: string, handler: Handler) => unknown
  const forPanel = (handler: Handler): Handler => async (input, context) => {
    try {
      await panels.require(context)
    } catch (error) {
      return { ok: false, kind: 'refused', text: (error as Error).message } satisfies Answer<never>
    }
    return handler(input, context)
  }
  const handle = (name: string, handler: Handler) => {
    handlers.set(name, handler)
    const answer = isGuarded(name, handler) ? forPanel(handler) : handler
    return answers(name, async (input, context) => {
      await loginRead()
      return answer(input, context)
    })
  }
  answers('cli.greet', (input, context) => {
    panels.greeted(context, String((input as { word?: unknown } | null)?.word))
    return null
  })
  return Object.create(orca, { panels: { value: Object.create(orca.panels, { handle: { value: handle } }) } }) as OrcaWorkerApi
}

/** What a command is answered with: as the panel, or that there is no such thing in this plugin; or what a part of the command said here itself (`TeamError`), to be said there as it is. */
export type Answered = Answer<unknown> | { ok: false; kind: 'not_there'; text: string } | { ok: false; kind: 'said'; text: string; as: string; next: string[] }
const NOT_THERE: Answered = { ok: false, kind: 'not_there', text: '这一版的插件还没有这一块' }
/** What was asked for did not come, while something else was being answered: the reason is that of the whole. */
export class AskedError extends Error {
  readonly kind: string

  constructor({ kind, text }: { kind: string; text: string }) {
    super(text)
    this.kind = kind
  }
}

/** Those in `own` that write something somewhere: that nothing was heard does not say that nothing was done. */
const CHANGES = /\.(?:send|attach)$/
const saidBy = ({ message, kind, next }: TeamError): Answered => ({ ok: false, kind: 'said', text: message, as: kind, next })
const nobody: Caller = { from: { sessions: [] }, hostId: null }

export class Asks {
  readonly #own: Own

  constructor(own: Own) {
    this.#own = own
  }

  /** For a command. */
  async forCommand(name: string, input: unknown, caller: Caller): Promise<Answered> {
    await loginRead()
    const { hostId } = caller
    if (!MAY_ASK.has(name) || (hostId !== null && !mayAskFar(name))) return { ok: false, kind: 'said', as: 'failed', text: hostId === null ? `team 不能问 ${name}。` : '这个只能在 Orca 那台电脑上看。', next: [] }
    if (hostId === null) return this.#answer(name, input, caller)
    const ask = async (what: string, given: object) => {
      const answer = await this.anything(what, given)
      return answer.ok ? answer.value : null
    }
    try {
      await lookAtFar(name, input, hostId, ask)
      const answer = await this.#answer(name, input, caller)
      return answer.ok ? ok(await goesFar(name, answer.value, hostId, ask)) : answer
    } catch (error) {
      return error instanceof TeamError ? saidBy(error) : failureOf(error)
    }
  }

  /** Which of these there are here, for this caller: what is not is in no help, and nobody is told to try it. */
  there(names: Iterable<string>, { hostId }: Caller): string[] {
    return [...names].filter((name) => (Object.hasOwn(this.#own, name) || handlers.has(name)) && (hostId === null || !MAY_ASK.has(name) || mayAskFar(name)))
  }

  /** For what sends a draft that this person has said yes to. */
  anything(name: string, input: unknown): Promise<Answered> {
    return this.#answer(name, input, nobody)
  }

  async #answer(name: string, input: unknown, caller: Caller): Promise<Answered> {
    try {
      const own = Object.hasOwn(this.#own, name) ? this.#own[name] : undefined
      if (own) return ok(await (own as (input: unknown, caller: Caller) => unknown)(input, caller))
      const handler = handlers.get(name)
      return handler ? await handler(input, { signal: new AbortController().signal }) as Answer<unknown> : NOT_THERE
    } catch (error) {
      if (error instanceof TeamError) return saidBy(error)
      if (error instanceof AskedError) return { ok: false, kind: error.kind, text: error.message } as Answered
      if (error instanceof ToolError) return { ok: false, kind: error.code, text: error.message }
      return CHANGES.test(name) ? failureOfChange(error) : failureOf(error)
    }
  }
}
