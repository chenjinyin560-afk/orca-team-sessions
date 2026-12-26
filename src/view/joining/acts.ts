/** What is done on the page where one joins, before joining: taking apart what was pasted, and asking the server whom it is for. */
import type { LastTeam } from '../../protocol'
import type { Asker } from '../ask'
import { isUnencrypted } from '../logic/address'
import { codeAlone, invitationIn } from '../logic/invitation'
import type { State, Store } from '../store'

export function createJoiningActs({ get, set }: Store, asker: Asker) {
  /** The newest code; what is heard of an older one comes too late. */
  let newest = 0
  const change = (part: Partial<State['join']>) => set(({ join }) => ({ join: { ...join, ...part } }))

  /** That it looks like an address says nothing of whether this computer gets there: so that is tried at once, before anybody fills in the rest. */
  async function tryServer(server: string, isStill: () => boolean): Promise<void> {
    change({ reach: 'asking' })
    const answer = await asker.ask('team.reaches', { server })
    if (isStill()) change({ reach: answer.ok ? 'ok' : { text: answer.text } })
  }

  /**
   * What was pasted or typed into the one field. Whoever has a code has the login: it is shown to the server whose address
   * came with it, to say whose that is. A code alone is taken for one of the server that this person was at before, and
   * that is a guess: nobody is sent it until they press 加入, with that address in sight. Nor is one sent without encryption.
   */
  async function takeLink(pasted: string): Promise<void> {
    const mine = ++newest
    const found = invitationIn(pasted)
    const [before, code] = [get().status.value?.before?.server, codeAlone(pasted)]
    change({ pasted, whose: null, failure: null, reach: null, code: '', ...(found ?? (before && code && { server: before, code })) })
    if (!found) return
    void tryServer(found.server, () => mine === newest)
    if (isUnencrypted(found.server)) return
    const answer = await asker.ask('team.checkCode', found)
    // Why it says nothing, or cannot be reached, is told once they join.
    if (mine === newest && answer.ok) change({ whose: answer.value })
  }

  return {
    takeLink: (pasted: string) => void takeLink(pasted),
    /** The address and the code each by itself, or both in one again. */
    fillApart(isApart: boolean): void {
      newest++
      change({ isApart, whose: null, failure: null, pasted: '', code: '' })
    }
  }
}

/** Where somebody was before stands there already, as far as they have typed nothing themselves. */
export function asBefore(join: State['join'], before: LastTeam | undefined): State['join'] {
  return before ? { ...join, server: join.server || before.server, name: join.name || before.name } : join
}
