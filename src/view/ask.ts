/** Asks the worker for things, and hears from it what changed. An answer is never an error thrown: it says what went wrong. */
import type { PluginRequestArgs, PluginRequestOutput, PluginRequests } from 'orca'
import type { OrcaFrameApi } from 'orca/frame'
import type { Change, Failure } from '../protocol'

/** Longer than the worker may take, so that its own words arrive and not Orca's. */
const PATIENCE = 70_000
/** Orca lets a panel ask only so often; how many times to wait and ask again before giving up. */
const TRIES = 3

export type Asker = {
  ask<K extends keyof PluginRequests>(name: K, ...args: PluginRequestArgs<K>): Promise<PluginRequestOutput<K>>
  /** @returns ends the listening */
  hear(listener: (change: Change) => void): () => void
  /** Opens an address outside Orca, which asks this person first. Nothing happens where Orca cannot do that. */
  openLink(address: string): void
}

type Refusal = Error & { code?: string; retryAfterMs?: number }

/** When Orca itself did not get an answer from the worker. */
function failureOf({ code, message }: Refusal): Failure {
  if (code === 'timeout') return { ok: false, kind: 'unsure', text: '插件的后台程序没有及时回答，不知道这件事做了没有。看一眼结果，再决定要不要重做' }
  if (code === 'rate_limited') return { ok: false, kind: 'failed', text: '操作得太快了，Orca 让等一下。过几秒再试' }
  if (code === 'unavailable') return { ok: false, kind: 'failed', text: '插件的后台程序没有在运行。重新打开 Orca 再试' }
  return { ok: false, kind: 'failed', text: message || '插件的后台程序没有回答' }
}

export function createAsker(orca: OrcaFrameApi, wait: (ms: number) => Promise<void>): Asker {
  const request = orca.plugin.request as (name: string, input: unknown, options: object) => Promise<unknown>
  return {
    async ask(name: string, input?: unknown, options?: object) {
      for (let tries = 1; ; tries++) {
        try {
          return await request(name, input, { timeoutMs: PATIENCE, ...options }) as never
        } catch (error) {
          const { code, retryAfterMs = 1_000 } = error as Refusal
          if (code !== 'rate_limited' || tries === TRIES) return failureOf(error as Refusal) as never
          await wait(Math.min(retryAfterMs, 10_000))
        }
      }
    },
    hear(listener) {
      const listening = orca.plugin.on('changed', listener)
      return () => listening.dispose()
    },
    openLink(address) {
      void orca.shell?.openExternal(address).catch(() => {}) // not opened: the address is still there to read
    }
  }
}
