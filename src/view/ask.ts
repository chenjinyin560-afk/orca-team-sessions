/** Asks the worker for things, and hears from it what changed. An answer is never an error thrown: it says what went wrong. */
import type { PluginRequestArgs, PluginRequestOutput, PluginRequests } from 'orca'
import type { OrcaFrameApi } from 'orca/frame'
import type { Change, Failure } from '../protocol'
import type { Clock } from './clock'

/** Longer than the worker may take, so that its own words arrive and not Orca's. */
const PATIENCE = 70_000
/** Orca lets a panel ask only so often; how many times to wait and ask again before giving up. */
const TRIES = 3

export type Asker = {
  ask<K extends keyof PluginRequests>(name: K, ...args: PluginRequestArgs<K>): Promise<PluginRequestOutput<K>>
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
  return {
    async ask(name: string, input?: unknown, options?: object) {
      const began = clock.now()
      const answer = await patiently(clock.wait, () => request(name, input, { timeoutMs: PATIENCE, ...options })).catch(failureOf)
      asked(name, clock.now() - began, (answer as { ok?: boolean } | null)?.ok !== false)
      return answer as never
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
