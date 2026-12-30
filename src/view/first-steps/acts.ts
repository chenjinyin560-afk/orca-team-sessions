/** Whether somebody is new here: asked once, of the server, as they may have shared something long ago, from another computer. */
import type { Asker } from '../ask'
import { isShared } from '../logic/records'
import type { Store } from '../store'

/** `unknown`: it was not asked yet, and nothing is shown for that. `connecting`: they went from here to connect this computer. `over`: they have done something here. */
export type Firsts = 'unknown' | 'open' | 'connecting' | 'over'

const MANY = 200

export function createFirstActs({ get, set }: Store, asker: Asker) {
  return {
    async readFirsts(): Promise<void> {
      const me = get().status.value?.me
      if (!me || get().firsts !== 'unknown') return
      const answer = await asker.ask('sessions.list', { ownerId: me.id, limit: MANY })
      if (answer.ok && get().status.value?.me?.id === me.id) set({ firsts: answer.value.some(isShared) ? 'over' : 'open' })
    },
    firstConnects: () => set({ firsts: 'connecting' }),
    endFirsts: () => set({ firsts: 'over' })
  }
}
