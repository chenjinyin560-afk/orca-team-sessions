/**
 * Whether a request comes from the panel that this person has open. Agents run on the same computer, and there are ways to
 * the worker that need no panel: `orca plugin dev request`, and Orca's own key, with which a program asks as a paired
 * device does. So before anything is changed, the worker pushes a word to the panel that asked, as Orca pushes everything
 * to open panels, and that has to come back from there. Orca pushes to the panels of its own window alone
 * (plugin-panel-push-ipc.ts in its source). Once a panel has answered, it is known for as long as it is open.
 *
 * Every request is guarded like this that is not registered with `reading`; whoever adds one has nothing to do for it. It
 * does not keep out what moves the mouse in Orca's window, nor what goes around this plugin: README says so to people.
 */
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaWorkerApi, PanelRequestContext } from 'orca/worker'
import { PANEL } from '../show-panel'
import { isReading } from '../worker/answers'

/** Registered with `reading`, for the answers that they give, and change something all the same. */
const CHANGES = new Set([
  'jobs.start', 'jobs.stop',
  // With it goes the only copy of words that may not have arrived.
  'jobs.dismiss',
  'feishu.project.getTool', 'feishu.project.stopSignIn', 'feishu.project.chooseSpaces', 'feishu.project.takeNews', 'skills.showFolder', 'knowledge.takeCopy',
  // What this person has not sent yet stands in their box: nobody else writes it.
  'feishu.project.keepUnsent', 'feishu.project.putPicture'
])
/** A panel that has just been opened may not hear yet. */
const [TRIES, EVERY] = [10, 500]
const SAYS = '这一下不是在 Orca 的“团队会话”面板里点的，没有做。就是在那里点的话，关掉面板再打开，再点一次'

export const isGuarded = (name: string, handler: object): boolean => CHANGES.has(name) || !isReading(handler)

export class KnownPanels {
  readonly #orca: OrcaWorkerApi
  readonly #words = new Map<string, string>()
  readonly #known = new Set<string>()

  constructor(orca: OrcaWorkerApi) {
    this.#orca = orca
  }

  /** @throws when nobody can have pressed this in the panel */
  async require({ panel }: Partial<PanelRequestContext>): Promise<void> {
    // Only the panel in which this person can see what they send is one to press in.
    if (panel?.surface !== 'panel' || panel.contributionId !== PANEL) throw new Error(SAYS)
    for (let tries = 0; tries < TRIES && !this.#known.has(panel.id); tries++) {
      const word = this.#words.get(panel.id) ?? randomBytes(18).toString('base64url')
      this.#words.set(panel.id, word)
      this.#orca.panels.post('cli.hello', { word }, { panel: panel.id })
      for (const end = Date.now() + EVERY; Date.now() < end && !this.#known.has(panel.id);) await sleep(20)
    }
    if (!this.#known.has(panel.id)) throw new Error(SAYS)
  }

  /** The word came back. */
  greeted({ panel }: Partial<PanelRequestContext>, word: string): void {
    if (panel && this.#words.get(panel.id) === word) this.#known.add(panel.id)
  }
}
