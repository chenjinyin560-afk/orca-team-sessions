/**
 * The frame around everything: on top what must stay in sight, then the page that is on screen, and beside it the session
 * or whatever else is open. Where the panel is narrow, that takes the place of the page. Dialogs lie over both.
 */
import type { App } from '../acts'
import { AccountDialog } from '../accounts/dialog'
import { DisconnectDialog } from '../dialogs/disconnect'
import { ShareDialog } from '../dialogs/share'
import { TakeOverDialog } from '../dialogs/take-over'
import { FirstSteps } from '../first-steps/card'
import { html, useLayoutEffect, useRef } from '../lib/preact-htm.mjs'
import { menuOn } from '../menus/asking'
import { Menus } from '../menus/menu'
import { Divider } from '../parts/divider'
import { useEscape } from '../parts/escape'
import { Bars, Notices } from '../parts/notices'
import { NotRead } from '../parts/reading'
import { Scrolled } from '../parts/scrolled'
import { areListsHidden, focusOpened } from '../parts/sides'
import { screenIn } from '../places'
import { keyOfBeside, type Started } from '../shell/page'
import { halfIn, pageIn } from '../shell/pages'
import { Sessions, SessionsHead } from '../shell/sessions'
import { Switch } from '../shell/switch'
import { Todo } from '../shell/todo-list'
import { Top } from '../shell/top'
import { DRAFT_PAGE } from '../agent-drafts/acts'
import { AgentDraftPage } from '../agent-drafts/card'
import { BoxesLeft } from '../session-circle/box-left'
import { Box } from '../session-circle/box'
import { BothConnected } from '../joining/other-copy'
import { Join } from './join'
import { Session } from './session'
import { Settings } from './settings'

export function Frame({ app }: { app: App }) {
  const { state, acts } = app
  const root = useRef<HTMLElement | null>(null)
  const lastOpen = useRef<string | null>(null)
  const beside = state.beside.at(-1) ?? null
  const open = state.open ?? (beside && keyOfBeside(beside))
  // Back from a session, or from what else was open, the row it was opened from has the focus again.
  useLayoutEffect(() => {
    const before = lastOpen.current
    lastOpen.current = open
    if (open) focusOpened()
    else if (before) [...root.current?.querySelectorAll<HTMLElement>('[data-key]') ?? []].find((row) => row.dataset.key === before)?.focus()
  }, [open])
  // Under whatever else is open, see parts/escape.ts: the session, then the settings.
  useEscape(() => {
    if (state.open) acts.closeSession()
    else if (beside) acts.closeBeside()
    else if (state.inSettings) acts.closeSettings()
    else return false
  })

  const status = state.status.value
  if (!status) {
    return html`
      <div class="app"><div class="body">
        ${state.status.failure ? html`<${NotRead} what="登录状态" failure=${state.status.failure} reading=${state.status.reading} retry=${acts.readTeam} />` : html`<div class="muted small" role="status">正在打开……</div>`}
      </div><${Menus} app=${app} /></div>`
  }
  if (!status.me) return html`<div class="app"><${Notices} app=${app} /><${Join} app=${app} /><${Menus} app=${app} /></div>`

  const dialog = state.dialog
  const shown = pageIn(state)
  const page = acts.pagesNow().find(({ id }) => id === shown)
  const half = page ? halfIn(page, state) : ''
  const screen = screenIn(state, half)
  const aside = !state.open && beside && acts.pagesNow().find(({ id }) => id === beside.page)
  const written = !state.open && beside?.kind === DRAFT_PAGE ? beside : null
  const box = !state.open && beside?.page === 'sessions' ? beside : null
  const ofPage = dialog?.kind === 'page' && acts.pagesNow().find(({ id }) => id === dialog.page)
  const isOpen = Boolean(state.open || aside || box || written)
  const isAcross = !state.inSettings && page?.isAcross === true
  // The settings have nothing to open, and what 待办 leads to is opened on another page.
  const unchosen = state.inSettings || shown === 'todo' ? '' : page ? page.unchosen?.(half) ?? '左边点一个，在这里看' : '选一个会话'
  // Wide, both sides are always there, unless nothing on this page has anything to open.
  return html`
    <div class=${`app ${isOpen ? 'detail' : unchosen ? '' : 'alone'}`} ref=${root}>
      <${Bars} status=${status} />
      <${BothConnected} app=${app} />
      <${Notices} app=${app} />
      <div class="framed">
        <${Top} app=${app} shown=${shown} />
        ${isAcross && html`<div class="across"><${PageSwitch} app=${app} page=${page} half=${half} /></div>`}
        <div class="panes" style=${state.listWidth === null ? '' : `--p-lists:${state.listWidth}px`}>
          <div class="pane left">
            <div class="head">
              ${!state.inSettings && (page ? html`${!isAcross && html`<${PageSwitch} app=${app} page=${page} half=${half} />`}${page.head(app, half)}` : shown === 'sessions' && html`<${SessionsHead} app=${app} />`)}
            </div>
            <${Scrolled} key=${screen} app=${app} screen=${screen} ...${menuOn({ kind: 'list' })}>
              ${!state.inSettings && shown === 'sessions' && html`<${BoxesLeft} app=${app} /><${FirstSteps} app=${app} />`}
              ${state.inSettings ? html`<${Settings} app=${app} />` : page ? page.body(app, half) : shown === 'todo' ? html`<${Todo} app=${app} />` : html`<${Sessions} app=${app} />`}
            <//>
            ${!state.inSettings && page?.foot(app, half)}
          </div>
          ${(isOpen || unchosen) && html`<${Divider} onWidth=${acts.setListWidth} />`}
          ${!isOpen && unchosen && html`<div class="pane unchosen"><div class="small muted">${unchosen}</div></div>`}
          ${state.open && html`<div class="pane right"><${Session} app=${app} rec=${state.records[state.open]} /></div>`}
          ${aside && html`<div key=${keyOfBeside(beside!)} class="pane right">${aside.beside(app, halfIn(aside, state), beside!)}</div>`}
          ${written && html`<div key=${keyOfBeside(written)} class="pane right"><${AgentDraftPage} app=${app} id=${written.id} /></div>`}
          ${box && html`<div key=${keyOfBeside(box)} class="pane right"><${Box} app=${app} id=${box.id} /></div>`}
        </div>
        ${dialog?.kind === 'share' && html`<${ShareDialog} app=${app} rec=${state.records[dialog.key]} />`}
        ${dialog?.kind === 'takeOver' && html`<${TakeOverDialog} app=${app} rec=${state.records[dialog.key]} />`}
        ${dialog?.kind === 'disconnect' && html`<${DisconnectDialog} app=${app} place=${dialog.place} />`}
        ${dialog?.kind === 'account' && html`<${AccountDialog} app=${app} shortId=${dialog.shortId} />`}
        ${dialog?.kind === 'page' && ofPage && ofPage.dialog(app, halfIn(ofPage, state), dialog.name, dialog.about)}
      </div>
      <${Menus} app=${app} />
    </div>`
}

/** Under the tabs, for every page but the panel's own: its switch, with its buttons beside that. */
function PageSwitch({ app, page, half }: { app: App; page: Started; half: string }) {
  const halves = page.halves(app.state)
  const tools = page.tools(app, half)
  return (halves.length > 0 || tools) && html`
    <div class="row gap6 switch">
      ${halves.length > 0 && html`<${Switch} label=${page.label} halves=${halves} value=${half} pick=${(id: string) => (id === half && areListsHidden() ? app.acts.closeRight() : app.acts.showHalf(page.id, id))} />`}
      <span class="grow"></span>${tools}
    </div>`
}
