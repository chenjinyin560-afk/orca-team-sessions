/** The row on top: the tabs of the pages, 会话 first and 待办 last, and on its right what is there on every page. */
import type { App } from '../acts'
import { html, type Child } from '../lib/preact-htm.mjs'
import { settingsName } from '../settings/words'
import { Again, Gear } from '../parts/icons'
import { saidOr } from '../parts/safe'
import { areListsHidden } from '../parts/sides'
import type { Shown } from './page'
import { rowsFor } from '../todo/rows'

/** What a dot says to whoever points at it. What waits for this person is counted at 待办 and has no dot as well. */
const NEWS = '有新的'

/** The arrow keys go from tab to tab as they stand there, and from the last one to the first. */
function toBeside(event: KeyboardEvent): void {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (!step || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
  const tabs = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role=tab]')]
  const at = tabs.indexOf(event.target as HTMLElement)
  const next = at === -1 ? undefined : tabs.at((at + step) % tabs.length)
  if (!next) return
  event.preventDefault()
  next.focus()
  next.click()
}

export function Top({ app, shown }: { app: App; shown: Shown }) {
  const { state, acts } = app
  const name = settingsName(state.status.value!.me!.isAdmin)
  const count = rowsFor(app).length
  /** What of the settings waits for this person, as a login that has ended. */
  const needsLook = acts.pagesNow().flatMap((page) => (page.settings?.needsLook(state) ? [page.settings.name] : []))
  const words = needsLook.length > 0 ? `${name}：${needsLook.join('、')}还要登录` : name
  const tab = (id: Shown, label: string, sign: Child = null) => {
    const isOn = shown === id
    return html`<button key=${id} role="tab" aria-selected=${isOn} class=${isOn ? 'on' : ''} onClick=${() => (isOn && areListsHidden() ? acts.closeRight() : acts.showPage(id))}>${label}${sign}</button>`
  }
  const dot = html`<i class="unseen" role="img" aria-label=${NEWS} title=${NEWS}></i>`
  // Over both sides, whatever is open: narrow, a press on the page that is on screen leads back to its list.
  return html`
    <div class="row top">
      <div class="tabs grow" role="tablist" aria-label="团队会话" onKeyDown=${toBeside}>
        ${tab('sessions', '会话')}${acts.pagesNow().map((page) => tab(page.id, page.name, saidOr(app, `“${page.name}”的点`, () => page.hasDot(state), false) && dot))}${tab('todo', '待办', count > 0 && html`<span class="n" aria-label=${`${count} 件`}>${count}</span>`)}
      </div>
      <button class="icon" title="刷新" aria-label="刷新" aria-busy=${state.refreshing} disabled=${state.refreshing} onClick=${acts.refresh}>
        ${state.refreshing ? html`<span class="spin quiet"></span>` : html`<${Again} />`}</button>
      <button class=${`icon ${state.inSettings ? 'on' : ''}`} title=${words} aria-label=${words} aria-pressed=${state.inSettings} onClick=${acts.toggleSettings}><${Gear} />${needsLook.length > 0 && html`<i class="unseen in-icon"></i>`}</button>
    </div>`
}
