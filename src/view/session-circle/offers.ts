/** What people can do about each other's sessions, for the page of a session and for its menu: one name for one thing. */
import type { App } from '../acts'
import type { Offer } from '../logic/offers'
import type { Rec } from '../logic/records'
import { hasCircle, passOf } from './state'

/** For the top of a session of one's own: not while it is with somebody already, nor where there is no other computer to read it from. */
export function passing(app: App, rec: Rec): Offer | null {
  const { state, acts } = app
  if (!hasCircle(state) || !rec.mine || !(rec.own || rec.id) || passOf(state.circle, rec.id)) return null
  return { name: '交给同事', hint: '额度用完了、要请假了：交给一位同事接着做，做完会交回来', act: () => acts.openCircle({ kind: 'pass', key: rec.key }), going: state.circle.doing.includes(`pass ${rec.key}`) ? '正在交…' : '' }
}

/** Beside a colleague's session that waits for its owner. */
export function reminding(app: App, rec: Rec): Offer | null {
  const { state: { circle }, acts } = app
  if (!hasCircle(app.state) || rec.mine || rec.state !== 'waiting' || !rec.id || rec.ownerLeft) return null
  const { id, owner } = rec
  return { name: '提醒他', hint: `${owner} 会收到一条提醒，不在线就等他打开时看到`, act: () => acts.remind(id, owner), going: circle.doing.includes(`remind ${id}`) ? '正在提醒…' : circle.abouts[id]?.isReminded ? '提醒过了' : '' }
}
