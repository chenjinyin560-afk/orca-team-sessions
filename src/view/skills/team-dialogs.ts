/** The dialog in which an administrator takes something out of the team. */
import type { App } from '../acts'
import { html, useRef, useState } from '../lib/preact-htm.mjs'
import { Dialog } from '../parts/dialog'
import type { Own } from '../shell/page'
import type { SkillsActs } from './acts'
import { Cancel, NotThere } from './dialogs'
import { teamOf, type SkillsState } from './state'

/** Whoever has it keeps it, and reads why, where that was written. */
export function TakeOff({ app, own: { state, acts }, about }: { app: App; own: Own<SkillsState, SkillsActs>; about: unknown }) {
  const { ids } = about as { ids: string[] }
  // Once it is done, they are in the list no more.
  const all = useRef([...teamOf(state, 'skill'), ...teamOf(state, 'mcp')].filter(({ id }) => ids.includes(id))).current
  const [why, setWhy] = useState('')
  const [isGoing, setGoing] = useState(false)
  const [text, setText] = useState('')
  if (all.length === 0) return html`<${NotThere} app=${app} />`
  const title = all.length > 1 ? `${all.length} 个` : all[0].title
  const go = async () => {
    setGoing(true)
    const trouble = await acts.stop(all, why.trim())
    setGoing(false)
    if (trouble) return setText(trouble)
    app.acts.closeDialog()
  }
  return html`
    <${Dialog} title=${`下架 ${title}？`} filled=${why.trim() !== ''} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} /><button class="btn pri danger" disabled=${isGoing} onClick=${() => void go()}>${isGoing ? '正在下架…' : '下架'}</button>`}>
      ${all.length > 1 && html`<div class="mono small anywhere">${all.map((one) => one.title).join('、')}</div>`}
      <div class="small muted">装着的人照样能用，不再更新。</div>
      <label class="lbl" for="skills-why">为什么下架</label>
      <input id="skills-why" class="input" value=${why} onInput=${(event: Event) => setWhy((event.target as HTMLInputElement).value)} placeholder="可以不写。例如：第 2 版会清错库" />
      ${text && html`<div class="note danger mt8" role="alert">没有下架：${text}</div>`}
    <//>`
}
