/** What Orca's window shows: it goes to a workspace when it is asked to, and says of itself only which one it shows. */
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaWorkerApi } from 'orca/worker'
import { wentWrong } from '../host/reports/why.mjs'
import type { askRuntime } from './orca-runtime'

const LIMIT = 10_000
/** How long the window mostly takes at most to go to a workspace, and how long it is waited for in all. */
const [SOON, SHOW_LIMIT] = [1_500, 4_000]
const A_MOMENT = 300

type Windows = { windows: { view?: { activeWorkspace?: { hostId?: string; workspaceKey?: string } | null } | null }[] }

export class OrcaWindow {
  readonly #orca: OrcaWorkerApi
  readonly #ask: typeof askRuntime
  /** It took no notice the last time: it is not waited for once more. */
  #isDeaf = false

  constructor(orca: OrcaWorkerApi, ask: typeof askRuntime) {
    this.#orca = orca
    this.#ask = ask
  }

  /**
   * Has the window show a workspace of this computer, and then does what is to be done there. Orca answers that a workspace
   * was opened whatever its window does with that. Where somebody has another computer chosen for new projects, the window
   * takes no notice of it at all (`activateNotifiedWorktree` in worktree-event-runtime.ts in Orca's source); but it goes to
   * a terminal, wherever that is. So it is sent to one of the workspace, and where there is none, to one that is opened
   * for that alone.
   * @returns whether it shows the workspace now, as far as Orca tells
   */
  async show(workspaceId: string, then: () => Promise<unknown> = async () => {}): Promise<boolean> {
    await this.#orca.host.call('workspace.open', { workspaceId })
    let isShown = await this.#untilShown(workspaceId, this.#isDeaf ? 0 : SOON)
    let opened: string | null = null
    if (!isShown) {
      const { terminals: [there] } = await this.#orca.host.call('terminal.list', { workspaceId })
      // It may only be slow: before a terminal is opened that nobody asked for, it is waited for longer.
      isShown = !there && !this.#isDeaf && await this.#untilShown(workspaceId, SHOW_LIMIT - SOON)
      if (!isShown) {
        if (!there) opened = (await this.#orca.host.call('terminal.create', { workspaceId })).terminalId
        await this.#orca.host.call('terminal.focus', { terminalId: there?.id ?? opened! })
        isShown = this.#isDeaf = await this.#untilShown(workspaceId, SHOW_LIMIT)
      }
    }
    try {
      await then()
    } finally {
      if (opened) await this.#orca.host.call('terminal.close', { terminalId: opened }).catch((error: Error) => wentWrong(this.#orca.log, '没能关掉为了切工作区开的终端', error))
    }
    return isShown
  }

  async #untilShown(workspaceId: string, limit: number): Promise<boolean> {
    for (const end = Date.now() + limit; ; await sleep(A_MOMENT / 3)) {
      const all = await this.#ask<Windows>('window.list', undefined, LIMIT).catch(() => null)
      if (!all) return sleep(A_MOMENT, true) // an Orca that does not tell
      if (all.windows.some(({ view }) => view?.activeWorkspace?.workspaceKey === workspaceId && (view.activeWorkspace.hostId ?? 'local') === 'local')) return true
      if (Date.now() >= end) return false
    }
  }
}
