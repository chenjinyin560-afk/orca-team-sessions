/** What can be done about an account that is nearly used up, for its row in 要做的 and for a session that runs on it. */
import type { Short } from '../../accounts/protocol'
import type { App } from '../acts'
import type { Offer } from '../logic/offers'

/** Another account; where there are several, it is asked which. null: there is none. */
export function switching({ state, acts }: App, short: Short, name: string): Offer | null {
  const { others, id, agent } = short
  if (others.length === 0) return null
  const act = () => (others.length === 1 ? acts.switchAccount(short, others[0]) : acts.openDialog({ kind: 'account', shortId: id }))
  return { name, act, going: state.accounts.switching === agent.kind ? '正在换…' : state.accounts.switching ? name : '' }
}
