/** The dialogs about what the team is to have: what an administrator says no to, goes back to, or wants everybody to have; and what this person is told before that goes onto their computers. */
import type { ShownFile, Wanted } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import { Dialog } from '../parts/dialog'
import { Reading } from '../parts/reading'
import type { Own } from '../shell/page'
import { unread } from '../store'
import type { SkillsActs } from './acts'
import { Cancel, NotThere, Under } from './dialogs'
import { FileList } from './files'
import { teamOf, waitingOf, type SkillsState } from './state'
import { wordFor } from './words'

type Mine = Own<SkillsState, SkillsActs>
type Given = { app: App; own: Mine; about: unknown }
const valueOf = (event: Event) => (event.target as HTMLInputElement).value
const teamsOwn = (state: SkillsState, id: string) => [...teamOf(state, 'skill'), ...teamOf(state, 'mcp')].find((one) => one.id === id)

/** Not published. Whoever suggested it is told why, so that they can put it right. */
export function GiveBack({ app, own: { state, acts }, about }: Given) {
  const { id } = about as { id: string }
  const one = [...waitingOf(state, 'skill'), ...waitingOf(state, 'mcp')].find((each) => each.id === id)
  const [why, setWhy] = useState('')
  const [isGoing, setGoing] = useState(false)
  if (!one) return html`<${NotThere} app=${app} />`
  const go = async () => {
    setGoing(true)
    if (await acts.giveBack(one, why.trim())) return app.acts.closeDialog()
    setGoing(false)
  }
  return html`
    <${Dialog} title=${`退回 ${one.title}`} filled=${why.trim() !== ''} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} /><button class="btn pri" disabled=${!why.trim() || isGoing} onClick=${() => void go()}>退回</button>`}>
      <${Under}>${one.by ? `${one.by.name} 会收到你写的原因，改好了可以再提。` : '同样的不会再提。'}<//>
      <label class="lbl" for="skills-back-why">为什么退回</label>
      <input id="skills-back-why" class="input" value=${why} placeholder="例如：第 3 步在 Windows 上做不了" onInput=${(event: Event) => setWhy(valueOf(event))} />
    <//>`
}

/** What an older version said is said again, under a new number, so that every computer goes on to it. */
export function GoBack({ app, own: { state, acts }, about }: Given) {
  const { id, version } = about as { id: string; version: number }
  const one = teamsOwn(state, id)
  const [why, setWhy] = useState('')
  const [isGoing, setGoing] = useState(false)
  if (!one) return html`<${NotThere} app=${app} />`
  const go = async () => {
    setGoing(true)
    if (await acts.goBack(one, version, why.trim())) return app.acts.closeDialog()
    setGoing(false)
  }
  return html`
    <${Dialog} title=${`${one.title} 退回到第 ${version} 版？`} filled=${why.trim() !== ''} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} /><button class="btn pri" disabled=${isGoing} onClick=${() => void go()}>${isGoing ? '正在退回…' : '退回去'}</button>`}>
      <div>内容变回第 ${version} 版的，编号接着往后排：第 ${one.version + 1} 版。${one.needed ? '每个人的电脑会自动换过去。' : '装着的人会看到有新版。'}现在这一版还在历史里。</div>
      <label class="lbl" for="skills-back-why">为什么（大家看得到，可以不填）</label>
      <input id="skills-back-why" class="input" value=${why} placeholder="例如：第 ${one.version} 版会漏掉周末的提交" onInput=${(event: Event) => setWhy(valueOf(event))} />
    <//>`
}

/** Everybody is to have it: it is said how it gets there, before that is so. */
export function SetNeeded({ app, own: { state, acts }, about }: Given) {
  const one = teamsOwn(state, (about as { id: string }).id)
  if (!one) return html`<${NotThere} app=${app} />`
  const runs = one.kind === 'mcp' || ('scripts' in one && (one.scripts.length > 0 || one.runsAtOnce || one.asksNothingFor !== ''))
  const go = () => {
    app.acts.closeDialog()
    void acts.setNeeded(one, true)
  }
  return html`
    <${Dialog} title=${`${one.title}：人人都要有？`} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} /><button class="btn pri" onClick=${go}>定为人人都要有</button>`}>
      <div>${runs ? `它会在电脑上运行东西，所以不会悄悄装：每个人的待办里出现一行，${one.kind === 'mcp' ? '看过会启动什么、填好自己的密钥' : '看过会运行什么'}，点一下才装。以后会运行的变了，也要再看一眼。` : '它只有文字，会自动装到每个人的所有电脑上，出了新版自动换。'}</div>
      <div class="mt8">大家不能自己卸掉，但看得到里面写了什么。谁还没有，这里看得到名字。</div>
    <//>`
}

/** What everybody in the team has, before the first of it is written anywhere: what it says, and where it goes. */
export function WantedByAll({ app, own }: Given) {
  const { state, acts } = own
  const all = state.skills.value?.wanted.filter(({ isFirst }) => isFirst) ?? []
  const doing = state.doing.wanted
  const go = async () => {
    await acts.agree()
    app.acts.closeDialog()
  }
  if (all.length === 0) return html`<${Dialog} title="都装好了" onClose=${app.acts.closeDialog} foot=${html`<button class="btn pri" onClick=${app.acts.closeDialog}>好了</button>`}>团队要大家都有的，你都有了。<//>`
  return html`
    <${Dialog} title=${`团队要大家都有的 ${all.length} 个`} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} name="等一会儿" /><button class="btn pri" disabled=${Boolean(doing)} onClick=${() => void go()}>${doing ?? '装上'}</button>`}>
      <div>装上以后，你的 AI 就会用它们。以后团队出了新版，只有文字的自动换；会运行东西的，每次都先给你看。</div>
      ${all.map((one) => html`<${OneWanted} key=${one.id} own=${own} one=${one} />`)}
    <//>`
}

function OneWanted({ own: { state, acts }, one: { id, kind, title, about, why, folders } }: { own: Mine; one: Wanted }) {
  const [isOpen, setOpen] = useState(false)
  const files = `team ${id}`
  useEffect(() => { if (isOpen && kind === 'skill') void acts.readFiles(files) }, [isOpen])
  return html`
    <div class="skills-doubt">
      <div class="row gap6"><div class="col grow"><b class="cut">${title}</b><span class="small anywhere">${about}</span>${why && html`<span class="small warnfg">${wordFor(kind)}，${why}：装的时候再给你看</span>`}</div>
        ${kind === 'skill' && html`<button class="btn sm" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : '看写了什么'}</button>`}</div>
      ${folders.map(({ computer, folders: at }) => html`<div key=${computer} class="tiny muted anywhere mt4">写到 ${computer} 的 ${at.join('、')}</div>`)}
      ${isOpen && html`<div class="mt4"><${Reading} read=${state.files[files] ?? unread()} what="里面的文件" retry=${() => acts.readFiles(files)}>${(shown: ShownFile[]) => html`<${FileList} files=${shown} isOpen=${true} />`}<//></div>`}
    </div>`
}
