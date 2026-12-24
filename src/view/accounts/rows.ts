/** For 要做的: the accounts of this person that are nearly used up, as long as something of theirs runs on them. */
import type { App } from '../acts'
import type { Offer } from '../logic/offers'
import { keyOfOwn, type Rec } from '../logic/records'
import type { Row, RowAct } from '../shell/todo'
import { passing } from '../session-circle/offers'
import { switching } from './offers'
import { aboutWords, endWords } from './words'

export function accountRows(app: App): Row[] {
  const { state, acts } = app
  const me = state.status.value?.me
  if (!me) return []
  return state.accounts.shorts.map((short): Row => {
    const first = short.sessions.map(({ id }) => state.records[keyOfOwn(me.id, id)]).find(Boolean) as Rec | undefined
    const act = (offer: Offer | null | undefined): RowAct[] => (offer ? [{ name: offer.name, act: offer.act, isBusy: offer.going !== '' }] : [])
    return {
      id: `account ${short.id}`, urgency: 'quota', agent: short.agent, at: `还剩 ${short.left}%`, text: endWords(short, state.now), quote: aboutWords(short, state.now),
      acts: [...act(switching(app, short, '换账号')), ...act(first && passing(app, first))] as Row['acts'],
      ...(first && { open: () => (first.canOpen ? acts.openSession(first.key) : void acts.showInOrca(first.key)) })
    }
  })
}
