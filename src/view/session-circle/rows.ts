/** For 要做的: what other people want of this person about sessions, what comes back to them, and what is written and not sent. */
import type { Ready } from '../../hand-to-session'
import type { InboxItem, Pass } from '../../session-circle/protocol'
import type { App } from '../acts'
import { copy } from '../parts/code'
import type { Row, RowAct } from '../shell/todo'
import { LEFT } from './base'
import { BLOCK } from './state'

type Part = Pick<Row, 'urgency' | 'acts'> & Partial<Row>
const main = (name: string, act: () => void, isBusy = false): RowAct => ({ name, act, isMain: true, isBusy })

const wordsOf = (item: InboxItem, name: string) => (typeof item.about[name] === 'string' ? item.about[name] as string : '')
/** Its title, out of the sentence that tells of it: that is how it was called then. */
const titleIn = (text: string) => /「([\s\S]*)」/.exec(text)?.[1] ?? ''

/** What each kind of thing looks like and what can be done about it at once. Null: it is said elsewhere already. */
function partOf(app: App, item: InboxItem): Part | null {
  const { state: { circle, records }, acts } = app
  const { by, sessionId, kind } = item
  const pass = circle.passes.find(({ id }) => id === item.about.pass)
  const isBusy = circle.doing.some((what) => (pass ? what.endsWith(pass.id) : what === `wish ${sessionId} ${by?.id}`))
  const known: RowAct = { name: '知道了', act: () => acts.putAway([item]) }
  switch (kind) {
    case 'wish': return { urgency: 'asked', acts: [main('同意，送进去', () => acts.answerWish(sessionId!, wordsOf(item, 'wish'), by!, true), isBusy), { name: '不同意', act: () => acts.answerWish(sessionId!, wordsOf(item, 'wish'), by!, false), isBusy }] }
    case 'shared': return { urgency: 'colleague', acts: [main('打开', () => acts.goToItem(item))] }
    case 'words': return { urgency: 'asked', acts: [main('回他', () => {
      acts.openCircle({ kind: 'write', to: by!, asked: item.quote, about: item, ...(sessionId && { sessionId, title: titleIn(item.text) }) })
    }), known] }
    case 'pass': return pass ? { urgency: 'asked', acts: [main('接着做', () => acts.goOn(pass), isBusy), { name: '做不了', act: () => acts.refusePass(pass), isBusy }] } : null
    case 'pass-due': {
      if (!pass) return null
      const back = () => acts.openCircle({ kind: 'giveBack', pass: pass.id })
      // Where there is no copy yet, as that did not work out, they can still begin.
      if (!pass.sourceId) return { urgency: 'colleague', acts: [main('接着做', () => acts.goOn(pass), isBusy), { name: '交回', act: back }] }
      return { urgency: 'colleague', acts: [main('交回', back), { name: '回他一句', act: () => acts.openCircle({ kind: 'write', to: by!, about: item, sessionId: sessionId!, title: pass.title }) }] }
    }
    case 'pass-refused': return item.about.mayPass === false ? { urgency: 'returned', acts: [], known: () => acts.putAway([item]) } : { urgency: 'returned', acts: [main('换一个人', () => acts.passAgain(item, wordsOf(item, 'words'))), known] }
    case 'pass-quiet': return !pass ? null : pass.state === 'sent' ? { urgency: 'other', acts: [main('提醒他', () => acts.poke(pass), isBusy), pass.mayRecall ? { name: '收回', act: () => acts.recall(pass), isBusy } : known] }
      : { urgency: 'other', acts: [main('问他一句', () => acts.poke(pass), isBusy), known] }
    // Into the session of somebody who left, nobody puts anything any more: who has it in their care reads it here.
    case 'given': {
      if (!pass) return null
      const read: RowAct = { name: '知道了', act: () => acts.putGivenAway(pass), isBusy }
      return { urgency: 'returned', acts: pass.mayRecall ? [main('收下', () => acts.takeIn(pass), isBusy), read] : [read] }
    }
    case 'refused': return { urgency: 'other', acts: [main('问他一句', () => acts.openCircle({ kind: 'write', to: by!, about: item, sessionId: sessionId!, title: titleIn(item.text) })), known] }
    case 'unsent': return { urgency: 'returned', acts: [sessionId ? main('再发一次', () => void acts.sayAgain(item, wordsOf(item, 'text'))) : main('复制原文', () => acts.copied(copy(item.quote))), known] }
    // The row of the session itself says who reminds of it.
    case 'remind': return Object.values(records).some((rec) => rec.id === sessionId && rec.state === 'waiting') ? null : { urgency: 'approve', about: `session ${sessionId}`, acts: [main('去看看', () => acts.goToItem(item))] }
    default: return { urgency: 'result', acts: [], known: () => acts.putAway([item]) }
  }
}

export const circleRows = (app: App): Row[] => app.state.circle.inbox.filter(({ block }) => block === BLOCK).flatMap((item) => {
  const part = partOf(app, item)
  return part ? [{ id: `circle ${item.id}`, ...(item.by && { who: item.by }), at: item.at, text: item.text, ...(item.quote && { quote: item.quote }), ...(item.sessionId && { open: () => app.acts.goToItem(item) }), ...part }] : []
})

/** What a colleague gave to this person stays here until it is given back: nothing else leads there. Not while it stands here for another reason. Where there is no copy, as that did not work out, they can still begin. */
export const passRows = ({ state: { circle, status }, acts }: App): Row[] => circle.passes
  .filter(({ id, to, state }) => state === 'taken' && to.id === status.value?.me?.id && !circle.inbox.some((item) => item.about.pass === id))
  .map((pass: Pass): Row => {
    const back: RowAct = { name: '交回', act: () => acts.openCircle({ kind: 'giveBack', pass: pass.id }) }
    return {
      id: `circle pass ${pass.id}`, urgency: 'other', who: pass.from, at: pass.at, text: `把「${pass.title}」交给了你，做完了交回去`, quote: `“${pass.words}”`,
      acts: pass.sourceId ? [back] : [main('接着做', () => acts.goOn(pass)), back], open: () => acts.openSession(pass.sessionId)
    }
  })

/** One for each who left, however many sessions they left. */
export const leftRows = ({ state: { circle }, acts }: App): Row[] => [...new Set(circle.left.map(({ owner }) => owner.id))].map((id): Row => {
  const all = circle.left.filter(({ owner }) => owner.id === id)
  const open = all.filter(({ why }) => why).length
  const go = () => acts.openBeside({ page: 'sessions', kind: LEFT, id })
  return {
    id: `circle left ${id}`, urgency: 'asked', who: all[0].owner, at: `还有 ${all.length} 个`, text: `离开了团队，留下的会话归你，等你看一眼`,
    quote: open > 0 ? `${open} 个没做完` : '看起来都做完了', acts: [main('去看', go)], open: go
  }
})

/** Written, and not sent. What it is about may have a row of its own (`about`): this one is shown then, as it is further on. */
export const boxRows = ({ state: { circle }, acts }: App): Row[] => circle.ready.filter(({ state }) => state !== 'sent' && state !== 'sending').map((ready: Ready): Row => ({
  id: `box ${ready.id}`, about: ready.about, urgency: 'returned', at: ready.at, text: ready.title, ...(ready.goes.to === 'new' ? { agent: ready.goes.start.agent } : { agent: ready.goes.place.agent }),
  quote: ready.state === 'ready' ? '框里备好了，还没发' : `${ready.state === 'unsure' ? '不确定送到没有' : '没送到'}：${ready.why ?? ''}`,
  acts: [main(ready.state === 'ready' ? '去发' : '去看看', () => acts.openBox(ready.id)), { name: '不发了', act: () => acts.dropBox(ready.id) }], open: () => acts.openBox(ready.id)
}))
