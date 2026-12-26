/**
 * 设置, over the page that one was on: this person's name and computers, for administrators the team, and the way
 * out of it. Each section is read by itself, and says by itself that it is being read or could not be. What is filled in
 * holds once it is saved, with the bar at the end; whatever is only pressed holds at once.
 */
import type { App } from '../acts'
import { html, useLayoutEffect } from '../lib/preact-htm.mjs'
import { Dialog } from '../parts/dialog'
import { LeftInSettings } from '../orca-side/line'
import { NotDone } from '../parts/not-done'
import { MissingPages } from '../shell/missing-pages'
import { Field, SaveBar, Section } from '../ui/form'
import { AdminPage, hasAdminPage } from './admin-page'
import { COMPUTERS_AT, MyComputers } from './computers'
import { Log } from './log'
import { AboutMember, Members, MEMBERS_AT } from './members'
import { Pages } from './pages'
import { Question } from './question'
import { canChange, changesIn } from './state'
import { settingsName } from './words'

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
  return html`
    <${Dialog} isDrawer title=${settingsName(isAdmin)} sub=${status.server.replace(/^https?:\/\//, '')} onClose=${close} filled=${isChanged && !isSaving} foot=${bar}>
      <${MissingPages} app=${app} />
      <${MyName} app=${app} />
      <${LeftInSettings} app=${app} />
      <${MyComputers} app=${app} />
      ${acts.pagesNow().map((page) => page.settings && html`<div key=${page.id} id=${`settings-of-${page.id}`}>${page.settings.draw(app)}</div>`)}
      ${isAdmin && html`
        <div class="settings-only small muted">管理员才能看到下面这些</div>
        ${hasAdminPage(state) && html`<${AdminPage} app=${app} />`}
        <${Members} app=${app} />
        ${canChange(state) && html`<${Pages} app=${app} />`}
        <${Log} app=${app} />`}
      <${Section} title="退出团队">
        <div class="row gap6"><span class="grow small muted">这台电脑不再连着团队，看不到同事的会话。已经共享出去的还留在服务器上，要收回，先停止共享。</span>
          <button class="btn sm dangerfg" onClick=${() => acts.settings.setLeaving(true)}>退出团队…</button></div>
      <//>
    <//>
    ${isAdmin && state.settings.managing && html`<${AboutMember} app=${app} />`}
    ${state.settings.isLeaving && html`<${Leaving} app=${app} />`}`
}

function MyName({ app: { state, acts } }: { app: App }) {
  const { me } = state.status.value!
  const { name, failed } = state.settings
  return html`
    <${Section} title="我的名字" about="同事在会话列表、待办和消息里看到的名字。">
      ${canChange(state) ? html`
        <${Field} label="名字">
          <input class="input settings-name" maxlength="40" aria-label="我的名字" value=${name ?? me!.name} onInput=${(event: Event) => acts.settings.typeName((event.target as HTMLInputElement).value)} />
        <//>
        <${NotDone} what="没有改名" failure=${failed.name} />` : html`<div class="anywhere">${me!.name}</div>`}
    <//>`
}

function Leaving({ app: { state, acts } }: { app: App }) {
  const { doing, failed } = state.settings
  return html`
    <${Question} title="在这台电脑上退出团队？" button="退出" doing="正在退出…" isDanger isBusy=${doing.includes('leave')} failure=${failed.leave} onDo=${() => void acts.settings.leave()} onClose=${() => acts.settings.setLeaving(false)}>
      再进来要向管理员要“重新登录码”。${state.status.value!.me!.isAdmin && '你是管理员，先确认还有别的管理员。'}连接过的其他电脑会继续上传，要停就先在“我的电脑”里点“断开”。
    <//>`
}
