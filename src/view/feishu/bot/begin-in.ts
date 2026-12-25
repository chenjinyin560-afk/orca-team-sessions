/** Where a session begins that a question from Feishu opens: it is asked wherever a new one is chosen, and kept, as in Feishu itself nobody is asked. */
import type { WorkspaceChoice } from '../../../feishu/bot/protocol'
import { html, useEffect } from '../../lib/preact-htm.mjs'
import { Dialog, Leave } from '../../parts/dialog'
import type { BotActs, BotDialog } from './acts'
import type { BotsState } from './state'

type Given = { state: BotsState; acts: BotActs }
const nameOf = ({ project, name, here, computer }: WorkspaceChoice) => `${project === name ? name : `${project} / ${name}`}${here ? '' : `（${computer}）`}`

export function BeginsIn({ state, acts, disabled = false }: Given & { disabled?: boolean }) {
  useEffect(() => { void acts.readBeginIn() }, [])
  const { value, reading, failure } = state.beginIn
  if (!value) return html`<div class="small muted mt8" role="status">${failure && !reading ? failure.text : '正在看你的 Orca 里有哪些工作区……'}</div>`
  if (value.workspaces.length === 0) return html`<div class="note warn mt8">你的 Orca 里没有能用的工作区。先在 Orca 里打开一个文件夹，再来选。</div>`
  return html`
    <div class="lbl">开在哪个工作区</div>
    <select class="input wide" aria-label="开在哪个工作区" value=${value.workspaceId ?? ''} disabled=${disabled || state.doing.includes('begin in')} onChange=${(event: Event) => void acts.keepBeginIn((event.target as HTMLSelectElement).value)}>
      ${value.workspaces.map((one) => html`<option key=${one.id} value=${one.id} selected=${one.id === value.workspaceId}>${nameOf(one)}</option>`)}</select>
    <div class="tiny muted mt4">记住了，以后从飞书里新开的都开在这里，不再问。</div>`
}

/** In this person's own private chat, or for a question there that waits. */
export function BeginDialog({ state, acts, about }: Given & { about: Extract<BotDialog, { kind: 'botBegin' }>['about'] }) {
  const { bot, place, ask } = about
  const isGoingOn = ['begin in', `tie ${place ?? 'own'}`, `ask ${ask}`].some((name) => state.doing.includes(name))
  const go = async () => {
    if (!await acts.keepBeginIn()) return
    if (ask) await acts.again(ask, { who: { session: 'new' } })
    else if (!await acts.tie(bot, place ? { place: { id: place } } : { own: true }, { session: 'new' }, '你和它的私聊，下一句会新开一个会话来答。')) return
    acts.closeDialog()
  }
  return html`
    <${Dialog} title="新开一个会话" onClose=${acts.closeDialog}
      foot=${html`<${Leave} isGoingOn=${isGoingOn} onClose=${acts.closeDialog} /><button class="btn pri" disabled=${isGoingOn || !state.beginIn.value?.workspaceId} onClick=${go}>${isGoingOn ? '正在接…' : '就开在这里'}</button>`}>
      <div class="small muted">${ask ? '这一句是它的第一句。' : '你在飞书里说的下一句，就是它的第一句。'}</div>
      <${BeginsIn} state=${state} acts=${acts} disabled=${isGoingOn} />
    <//>`
}
