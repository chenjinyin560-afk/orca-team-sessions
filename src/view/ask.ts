/** Asks the worker for things, and hears from it what changed. An answer is never an error thrown: it says what went wrong. */
import type { PluginRequestArgs, PluginRequestOutput, PluginRequests } from 'orca'
import type { OrcaFrameApi } from 'orca/frame'
import type { KnownLast } from '../last-read'
import type { Answer, Change, Failure, Opening, ValueOf } from '../protocol'
import type { Clock } from './clock'

/** Longer than the worker may take, so that its own words arrive and not Orca's. */
const PATIENCE = 70_000
/** Orca lets a panel ask only so often; how many times to wait and ask again before giving up. */
const TRIES = 3

/** What an answer of the last time has. Of the first one only the team's list: who one is, and what goes on, is not to be told by what was. */
export type LastOf<K extends KnownLast> = K extends 'panel.open' ? Pick<Opening, 'team'> : ValueOf<PluginRequestOutput<K>>
type InputOf<K extends KnownLast> = PluginRequests[K] extends { input: infer I } ? I : undefined

export type Asker = {
  ask<K extends keyof PluginRequests>(name: K, ...args: PluginRequestArgs<K>): Promise<PluginRequestOutput<K>>
  /** What the worker told the panel the last time that it asked for this, also before it was closed; null where that is not known. */
  last<K extends KnownLast>(name: K, ...args: PluginRequestArgs<K>): Promise<LastOf<K> | null>
  /**
   * Asks as `ask` does, and gives `show` what was read the last time meanwhile: whoever waits has that before them. It hears
   * nothing any more once the answer is there.
   */
  askWithLast<K extends KnownLast>(name: K, input: InputOf<K>, show: (value: LastOf<K>) => void): Promise<PluginRequestOutput<K>>
  /** @returns ends the listening */
  hear(listener: (change: Change) => void): () => void
  /** Opens an address outside Orca, which asks this person first. @returns false when it was not opened, unless they did not want to */
  openLink(address: string): Promise<boolean>
}

type Refusal = Error & { code?: string; retryAfterMs?: number }

/** Asks Orca for something; refused because the panel asked too often, it waits as long as Orca says and asks again. */
export async function patiently<T>(wait: (ms: number) => Promise<void>, ask: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await ask()
    } catch (error) {
      const { code, retryAfterMs = 1_000 } = error as Refusal
      if (code !== 'rate_limited' || tries === TRIES) throw error
      await wait(Math.min(retryAfterMs, 10_000))
    }
  }
}

/** When Orca itself did not get an answer from the worker. */
function failureOf({ code, message }: Refusal): Failure {
  if (code === 'timeout') return { ok: false, kind: 'unsure', text: '插件的后台程序没有及时回答，不知道这件事做了没有。看一眼结果，再决定要不要重做' }
  if (code === 'rate_limited') return { ok: false, kind: 'failed', text: '操作得太快了，Orca 让等一下。过几秒再试' }
  // Orca says the same whether it could not start the worker at all or the worker went away before it answered.
  if (code === 'unavailable') return { ok: false, kind: 'unsure', text: '插件的后台程序没有在运行。重新打开 Orca 再试' }
  return { ok: false, kind: 'failed', text: message || '插件的后台程序没有回答' }
}

/** `asked` hears of each request how long it took, and whether it worked. */
export function createAsker(orca: OrcaFrameApi, clock: Pick<Clock, 'now' | 'wait'>, asked: (name: string, ms: number, ok: boolean) => void): Asker {
  const request = orca.plugin.request as (name: string, input: unknown, options: object) => Promise<unknown>
  /** What is asked for in the same moment goes together: Orca counts how often a panel asks. */
  let those: { name: string; input?: unknown; take(value: unknown): void }[] = []
  async function askForLast(): Promise<void> {
    const now = those
    those = []
    const answer = await request('last.read', { those: now.map(({ name, input }) => ({ name, ...(input !== undefined && { input }) })) }, { timeoutMs: PATIENCE }).catch(() => null) as Answer<({ value: unknown } | null)[]> | null
    now.forEach(({ take }, nth) => take(answer?.ok ? answer.value[nth]?.value ?? null : null))
  }
  function last(name: string, input?: unknown, _options?: object): Promise<never> {
    return new Promise((resolve) => {
      if (those.push({ name, input, take: resolve as (value: unknown) => void }) === 1) queueMicrotask(() => void askForLast())
    })
  }
  async function ask(name: string, input?: unknown, options?: object): Promise<never> {
    const began = clock.now()
    const answer = await patiently(clock.wait, () => request(name, input, { timeoutMs: PATIENCE, ...options })).catch(failureOf)
    asked(name, clock.now() - began, (answer as { ok?: boolean } | null)?.ok !== false)
    return answer as never
  }
  return {
    ask, last,
    async askWithLast(name: string, input: unknown, show: (value: never) => void) {
      let isThere = false
      void last(name, input).then((value) => { if (value !== null && !isThere) show(value) })
      const answer = await ask(name, input)
      isThere = true
      return answer
    },
    hear(listener) {
      const listening = orca.plugin.on('changed', listener)
      return () => listening.dispose()
    },
    async openLink(address) {
      const answer = await orca.shell?.openExternal(address).catch(() => undefined)
      return answer !== undefined && (answer.opened || answer.reason === 'cancelled')
    }
  }
}
