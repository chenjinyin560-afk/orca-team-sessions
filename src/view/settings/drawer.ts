/**
 * 设置, over the page that one was on, in two parts: what is this person's own, their name, their login of Feishu and their computers, with
 * the way out of the team; and for administrators what is the team's. Each section is read by itself, and says by itself that it is being read or could not be. What is filled in
 * holds once it is saved, with the bar at the end; whatever is only pressed holds at once.
 */
import type { App } from '../acts'
import { html, useLayoutEffect, useState } from '../lib/preact-htm.mjs'
import { Dialog } from '../parts/dialog'
import { LeftInSettings } from '../orca-side/line'
import { NotDone } from '../parts/not-done'
import { MissingPages } from '../shell/missing-pages'
import { Switch } from '../shell/switch'
import { Leads, SaveBar } from '../ui/form'
import type { SettingsHalf } from './acts'
import { AdminPage, hasAdminPage } from './admin-page'
import { COMPUTERS_AT, MyComputers } from './computers'
import { Log } from './log'
import { AboutMember, Members, MEMBERS_AT } from './members'
import { Pages } from './pages'
import { Question } from './question'
import { canChange, changesIn } from './state'
import { SETTINGS } from './words'

export function Settings({ app }: { app: App }) {
  const { state, acts } = app
  const status = state.status.value!
  const { isAdmin } = status.me!
  const { wanted, members, doing, saved } = state.settings
  const { isChanged, why } = changesIn(state)
  // Opened for one of the sections: it is in sight, also once what is there has been read and takes up its room.
  useLayoutEffect(() => {
    if (wanted) document.getElementById(wanted === 'members' ? MEMBERS_AT : wanted === 'computers' ? COMPUTERS_AT : `settings-of-${wanted}`)?.scrollIntoView({ block: 'start' })
  }, [wanted, members.value === null, state.computers.value === null])
  const close = () => {
    acts.settings.dropName()
    acts.closeSettings()
  }
  const isSaving = doing.includes('name')
  const bar = html`<${SaveBar} isChanged=${isChanged} isSaving=${isSaving} times=${saved} why=${why} onCancel=${acts.settings.dropName} onSave=${() => void acts.settings.saveName()} />`
  const half = isAdmin ? state.settings.half : 'me'
  const parts = isAdmin && html`<${Switch} label="谁的设置" halves=${[{ id: 'me', name: '我的设置' }, { id: 'team', name: '团队' }]} value=${half} pick=${(id: string) => acts.settings.showHalf(id as SettingsHalf)} />`
  return html`
    <${Dialog} isDrawer title=${SETTINGS} head=${parts || undefined} sub=${parts ? undefined : status.server.replace(/^https?:\/\//, '')} onClose=${close} filled=${isChanged && !isSaving} foot=${bar}>
      <div class="settings-page">
        <${MissingPages} app=${app} />
        ${half === 'me' ? html`
          <${Mine} app=${app} />
          <${MyComputers} app=${app} />
          <button class="link small dangerfg settings-out" onClick=${() => acts.settings.setLeaving(true)}>退出团队…</button>` : html`
          ${hasAdminPage(state) && html`<${AdminPage} app=${app} />`}
          <${Members} app=${app} />
          ${canChange(state) && html`<${Pages} app=${app} />`}
          <${Log} app=${app} />`}
      </div>
    <//>
    ${isAdmin && state.settings.managing && html`<${AboutMember} app=${app} />`}
    ${state.settings.isLeaving && html`<${Leaving} app=${app} />`}`
}

/** A line for the name, the login of Feishu, and whether the team stands on the left of Orca. */
const Mine = ({ app }: { app: App }) => html`
  <section class="u-section" aria-label="我的">
    <div class="u-lines"><${MyName} app=${app} /><${LeftInSettings} app=${app} /></div>
  </section>
  ${app.acts.pagesNow().map((page) => page.settings && html`<div key=${page.id} id=${`settings-of-${page.id}`}>${page.settings.draw(app)}</div>`)}`

/** It is changed right under its line; what was typed waits for the bar at the end. */
function MyName({ app: { state, acts } }: { app: App }) {
  const { me } = state.status.value!
  const { name, failed } = state.settings
  const [isAsked, setAsked] = useState(false)
  if (!canChange(state)) return html`<div class="row gap6 settings-same"><span class="grow feishu-name">名字</span><span class="small muted anywhere">${me!.name}</span></div>`
  const isOpen = isAsked || name !== null || failed.name !== undefined
  const flip = () => {
    if (isOpen) acts.settings.dropName()
    setAsked(!isOpen)
  }
  return html`
    <${Leads} label="名字" about="同事看到的名字" now=${me!.name} isOpen=${isOpen} onPress=${flip} />
    ${isOpen && html`<input class="input settings-name" maxlength="40" aria-label="我的名字" value=${name ?? me!.name} onInput=${(event: Event) => acts.settings.typeName((event.target as HTMLInputElement).value)} />`}
    <${NotDone} what="没有改名" failure=${failed.name} />`
}

function Leaving({ app: { state, acts } }: { app: App }) {
  const { doing, failed } = state.settings
  return html`
    <${Question} title="在这台电脑上退出团队？" button="退出" doing="正在退出…" isDanger isBusy=${doing.includes('leave')} failure=${failed.leave} onDo=${() => void acts.settings.leave()} onClose=${() => acts.settings.setLeaving(false)}>
      再进来要向管理员要“重新登录码”。${state.status.value!.me!.isAdmin && '你是管理员，先确认还有别的管理员。'}这台电脑不再连着团队，看不到同事的会话。已经共享出去的还留在服务器上，要收回，先停止共享。连接过的其他电脑会继续上传，要停就先在“我的电脑”里点“断开”。
    <//>`
}
