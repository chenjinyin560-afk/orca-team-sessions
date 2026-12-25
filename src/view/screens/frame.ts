/**
 * The frame around everything: on top what must stay in sight, then the page that is on screen, and beside it whatever is
 * open here, as a session that Orca cannot open. Where the panel is narrow, that takes the place of the page. Dialogs lie over both.
 */
import type { App } from '../acts'
import { DisconnectDialog } from '../dialogs/disconnect'
import { ShareDialog } from '../dialogs/share'
import { TakeOverDialog } from '../dialogs/take-over'
import { FirstSteps } from '../first-steps/card'
import { html, useLayoutEffect, useRef, type Child } from '../lib/preact-htm.mjs'
import { menuOn } from '../menus/asking'
import { Menus } from '../menus/menu'
import { Divider } from '../parts/divider'
import { useEscape } from '../parts/escape'
import { Bars, Notices } from '../parts/notices'
import { DetailHead } from '../ui/detail'
import { Dialog } from '../parts/dialog'
import { NotRead } from '../parts/reading'
import { Safe } from '../parts/safe'
import { Scrolled } from '../parts/scrolled'
import { areListsHidden, focusOpened } from '../parts/sides'
import { screenIn } from '../places'
import { keyOfBeside, type Started } from '../shell/page'
import { halfIn, pageIn } from '../shell/pages'
import { Sessions, SessionsHead } from '../shell/sessions'
import { Switch } from '../shell/switch'
import { Todo } from '../todo/list'
import { rowsFor } from '../todo/rows'
import { Top } from '../shell/top'
import { DRAFT_PAGE } from '../agent-drafts/acts'
import { AgentDraftPage } from '../agent-drafts/card'
import { BoxesLeft } from '../session-circle/box-left'
import { Box } from '../session-circle/box'
import { BothConnected } from '../joining/other-copy'
import { Join } from './join'
import { Session } from './session'
import { Settings } from '../settings/drawer'

/** Nothing that is thrown gets out of it, see parts/safe.ts: where all of it could not be drawn, it begins on 会话. */
export const Frame = ({ app }: { app: App }) => html`
  <${Safe} app=${app} part="面板" again=${() => app.acts.reopen(true)} around=${(said: Child) => html`<div class="app"><div class="body">${said}</div></div>`}><${Whole} app=${app} /><//>`

function Whole({ app }: { app: App }) {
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
  // Under whatever else is open, see parts/escape.ts: the session, or what else is beside the lists.
  useEscape(() => {
    if (state.open) acts.closeSession()
    else if (beside) acts.closeBeside()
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
  const aside = !state.open && beside && acts.pagesNow().find(({ id }) => id === (beside.by ?? beside.page))
  const written = !state.open && beside?.kind === DRAFT_PAGE ? beside : null
  const box = !state.open && beside?.page === 'sessions' ? beside : null
  const ofPage = dialog?.kind === 'page' && acts.pagesNow().find(({ id }) => id === dialog.page)
  const isOpen = Boolean(state.open || aside || box || written)
  const isAcross = page?.isAcross === true
  const unchosen = shown === 'todo' ? (rowsFor(app).length > 0 ? '左边点一条，在这里办' : '') : page ? page.unchosen?.(half) ?? '左边点一个，在这里看' : ''
  const unopened = !isOpen && unchosen ? page?.unopened(app, half) : null
  // Each part by itself: what cannot be drawn keeps nothing else from being drawn. On the right it has a way back, as the lists are hidden under it where the panel is narrow.
  const named = page ? `“${page.name}”` : shown === 'todo' ? '“待办”' : '“会话”'
  const again = () => acts.reopen()
  const onRight = (said: Child) => html`<${DetailHead} title="没画出来" back=${acts.closeRight} close=${acts.closeRight} /><div class="body">${said}</div>`
  const inDialog = (onClose: () => void) => (said: Child) => html`<${Dialog} title="没画出来" onClose=${onClose}>${said}<//>`
  // Wide, both sides are always there, unless what is pressed on this page opens in Orca: then the list has all of the width.
  return html`
    <div class=${`app ${isOpen ? 'detail' : unchosen ? '' : 'alone'}`} ref=${root}>
      <${Bars} status=${status} />
      <${BothConnected} app=${app} />
      <${Safe} app=${app} part="上面的提示" around=${(said: Child) => html`<div class="toasts"><div class="toast danger">${said}</div></div>`}><${Notices} app=${app} /><//>
      <div class="framed">
        <${Top} app=${app} shown=${shown} />
        ${isAcross && html`<div class="across"><${PageSwitch} app=${app} page=${page} half=${half} /></div>`}
        <div class="panes" style=${state.listWidth === null ? '' : `--p-lists:${state.listWidth}px`}>
          <div class="pane left">
            <${Safe} app=${app} part=${`${named}上面这一块`} of=${screen} look="head" again=${again} around=${(said: Child) => html`${page && !isAcross && html`<${PageSwitch} app=${app} page=${page} half=${half} />`}${said}`}>
              ${page ? html`${!isAcross && html`<${PageSwitch} app=${app} page=${page} half=${half} />`}${page.head(app, half)}` : shown === 'sessions' && html`<${SessionsHead} app=${app} />`}
            <//>
            <${Safe} app=${app} part=${`${named}这一页`} of=${screen} again=${again} around=${(said: Child) => html`<div class="body">${said}</div>`}>
              <${Scrolled} key=${screen} app=${app} screen=${screen} ...${menuOn({ kind: 'list' })}>
                ${shown === 'sessions' && html`<${BoxesLeft} app=${app} /><${FirstSteps} app=${app} />`}
                ${page ? page.body(app, half) : shown === 'todo' ? html`<${Todo} app=${app} />` : html`<${Sessions} app=${app} />`}
              <//>
            <//>
            <${Safe} app=${app} part=${`${named}下面这一块`} of=${screen} again=${again} around=${(said: Child) => html`<div class="foot">${said}</div>`}>${page?.foot(app, half)}<//>
          </div>
          ${(isOpen || unchosen) && html`<${Divider} onWidth=${acts.setListWidth} />`}
          ${!isOpen && unchosen && html`<${Safe} app=${app} part=${`${named}右边`} of=${screen} look=${`pane unchosen ${unopened ? 'full' : ''}`} again=${again}>${unopened ?? html`<div class="small muted">${unchosen}</div>`}<//>`}
          ${state.open && html`<${Safe} app=${app} part="这个会话" of=${state.open} look="pane right" again=${acts.refresh} around=${onRight}><${Session} app=${app} rec=${state.records[state.open]} /><//>`}
          ${aside && html`<${Safe} key=${keyOfBeside(beside!)} app=${app} part=${`“${aside.name}”打开的这一个`} look="pane right" again=${acts.refresh} around=${onRight}>${aside.beside(app, halfIn(aside, state), beside!)}<//>`}
          ${written && html`<${Safe} key=${keyOfBeside(written)} app=${app} part="这一份草稿" look="pane right" again=${acts.refresh} around=${onRight}><${AgentDraftPage} app=${app} id=${written.id} /><//>`}
          ${box && html`<${Safe} key=${keyOfBeside(box)} app=${app} part="要发的这一份" look="pane right" again=${acts.refresh} around=${onRight}><${Box} app=${app} id=${box.id} /><//>`}
        </div>
        ${state.inSettings && html`<${Safe} app=${app} part="设置" again=${acts.refresh} around=${inDialog(acts.closeSettings)}><${Settings} app=${app} /><//>`}
        ${dialog && html`
          <${Safe} key=${dialog.kind === 'page' ? `${dialog.page} ${dialog.name}` : dialog.kind} app=${app} part="这个窗口" around=${inDialog(acts.closeDialog)}>
            ${dialog.kind === 'share' && html`<${ShareDialog} app=${app} rec=${state.records[dialog.key]} isStopping=${dialog.isStopping} />`}
            ${dialog.kind === 'takeOver' && html`<${TakeOverDialog} app=${app} rec=${state.records[dialog.key]} />`}
            ${dialog.kind === 'disconnect' && html`<${DisconnectDialog} app=${app} place=${dialog.place} />`}
            ${dialog.kind === 'page' && ofPage && ofPage.dialog(app, halfIn(ofPage, state), dialog.name, dialog.about)}
          <//>`}
      </div>
      <${Safe} app=${app} part="这个菜单" again=${acts.closeMenu}><${Menus} app=${app} /><//>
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
