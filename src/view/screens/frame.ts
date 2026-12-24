/**
 * The frame around everything: on top what must stay in sight, then the lists, and beside them the session that is open.
 * Where the panel is narrow, that one takes the place of the lists. Dialogs lie over both.
 */
import type { App } from '../acts'
import { DisconnectDialog } from '../dialogs/disconnect'
import { PeopleDialog } from '../dialogs/people'
import { ShareDialog } from '../dialogs/share'
import { TakeOverDialog } from '../dialogs/take-over'
import { html, useLayoutEffect, useRef } from '../lib/preact-htm.mjs'
import { menuOn } from '../menus/asking'
import { Menus } from '../menus/menu'
import { Gear } from '../parts/icons'
import { Bars, Notices } from '../parts/notices'
import { NotRead } from '../parts/reading'
import { Join } from './join'
import { Mine } from './mine'
import { Session } from './session'
import { Settings } from './settings'
import { Team, TeamHead } from './team'

export function Frame({ app }: { app: App }) {
  const { state, acts } = app
  const root = useRef<HTMLElement | null>(null)
  const lastOpen = useRef<string | null>(null)
  // Back from a session, the row it was opened from has the focus again.
  useLayoutEffect(() => {
    const before = lastOpen.current
    lastOpen.current = state.open
    if (before && !state.open) [...root.current?.querySelectorAll<HTMLElement>('[data-key]') ?? []].find((row) => row.dataset.key === before)?.focus()
    // Where the session takes the place of the lists, the row that was pressed is gone from sight. The browser takes the focus off it then, and nothing here would hear of Escape.
    if (!before && state.open && document.activeElement?.getClientRects().length === 0) root.current?.focus()
  }, [state.open])

  const status = state.status.value
  if (!status) {
    return html`
      <div class="app"><div class="body">
        ${state.status.failure ? html`<${NotRead} what="登录状态" failure=${state.status.failure} retry=${acts.readTeam} />` : html`<div class="muted small" role="status">正在打开……</div>`}
      </div><${Menus} app=${app} /></div>`
  }
  if (!status.me) return html`<div class="app"><${Notices} notices=${state.notices} onRead=${acts.forgetAll} /><${Join} app=${app} /><${Menus} app=${app} /></div>`

  /** Escape closes what is on top: a dialog, then the session, then the settings. A menu over them takes the key for itself. */
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.isComposing) return
    if (state.dialog) acts.closeDialog()
    else if (state.open) acts.closeSession()
    else if (state.inSettings) acts.closeSettings()
    else return
    event.preventDefault()
  }
  /** In a list, the arrow keys go from row to row, also from what stands in a row, as its ⋯. */
  const onArrows = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    const rows = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.item[tabindex]')]
    const at = rows.indexOf(document.activeElement!.closest<HTMLElement>('.item')!)
    const next = rows[event.key === 'ArrowDown' ? at + 1 : at - 1] ?? (at < 0 ? rows[0] : undefined)
    if (!next) return
    event.preventDefault()
    next.focus()
  }
  const tab = (id: 'team' | 'mine', label: string) => {
    const isOn = !state.inSettings && state.tab === id
    return html`<button role="tab" aria-selected=${isOn} class=${isOn ? 'on' : ''} title=${isOn ? '再点一次刷新' : undefined} onClick=${() => acts.showTab(id)}>${label}</button>`
  }
  const dialog = state.dialog
  // The panel can be focused itself, so that Escape still reaches it after a press on something that takes no focus.
  return html`
    <div class=${`app ${state.open ? 'detail' : ''}`} tabindex="-1" ref=${root} onKeyDown=${onKey}>
      <${Bars} status=${status} />
      <${Notices} notices=${state.notices} onRead=${acts.forgetAll} />
      <div class="panes">
        <div class="pane left">
          <div class="head">
            <div class="row">
              <div class="tabs grow" role="tablist" aria-label="团队会话">${tab('team', '团队')}${tab('mine', '我的')}</div>
              <button class=${`icon ${state.inSettings ? 'on' : ''}`} title=${status.me.isAdmin ? '设置和成员' : '设置'} aria-label=${status.me.isAdmin ? '设置和成员' : '设置'} aria-pressed=${state.inSettings} onClick=${acts.toggleSettings}><${Gear} /></button>
            </div>
            ${!state.inSettings && state.tab === 'team' && html`<${TeamHead} app=${app} />`}
          </div>
          <div class="body" onKeyDown=${onArrows} ...${menuOn({ kind: 'list' })}>
            ${state.inSettings ? html`<${Settings} app=${app} />` : state.tab === 'mine' ? html`<${Mine} app=${app} />` : html`<${Team} app=${app} />`}
          </div>
        </div>
        ${state.open && html`<div class="pane right"><${Session} app=${app} rec=${state.records[state.open]} /></div>`}
        ${dialog?.kind === 'people' && html`<${PeopleDialog} app=${app} />`}
        ${dialog?.kind === 'share' && html`<${ShareDialog} app=${app} rec=${state.records[dialog.key]} />`}
        ${dialog?.kind === 'takeOver' && html`<${TakeOverDialog} app=${app} rec=${state.records[dialog.key]} />`}
        ${dialog?.kind === 'disconnect' && html`<${DisconnectDialog} app=${app} place=${dialog.place} />`}
      </div>
      <${Menus} app=${app} />
    </div>`
}
