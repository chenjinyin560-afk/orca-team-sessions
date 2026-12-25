/** What the panel asks for first, while the team server takes its time over it or does not answer at all. */
import type { Answer, Filter, Job, Opening, Status } from '../protocol'
import type { Asker } from './ask'
import type { Clock } from './clock'
import type { Store } from './store'

/** After so long without an answer it is asked once more. */
const SLOW = 10_000

type Needs = {
  store: Store
  asker: Asker
  clock: Clock
  isStopped(): boolean
  takeStatus(status: Status): void
  takeJobs(jobs: Job[]): void
}

export function createOpening({ store: { get, set }, asker, clock, isStopped, takeStatus, takeJobs }: Needs) {
  /**
   * The first answer counts. A connection that broke without a word, as when a VPN goes on or off, never brings one: so it
   * is asked for once more each time that it takes so long, and that is said.
   */
  function askForTeam(filter: Filter, isWanted: () => boolean): Promise<Answer<Opening>> {
    return new Promise((resolve) => {
      let callOff = () => {}
      const ask = () => {
        void asker.ask('panel.open', { filter }).then((answer) => {
          callOff()
          resolve(answer)
        })
        callOff = clock.later(SLOW, () => {
          if (isStopped() || !isWanted()) return
          set({ isServerSlow: true })
          ask()
        })
      }
      ask()
    })
  }

  /** Who one is, and what goes on, the worker knows by itself: asked for alone where the server takes its time over the list that comes with them. */
  async function readWho(): Promise<void> {
    const [who, jobs] = await Promise.all([asker.ask('team.status'), asker.ask('jobs.list')])
    if (isStopped() || get().status.value !== null) return
    if (who.ok) takeStatus(who.value)
    if (jobs.ok) takeJobs(jobs.value)
  }

  return { askForTeam, readWho }
}
