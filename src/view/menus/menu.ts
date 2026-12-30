/**
 * The one part that draws a menu, whatever stands in it. It behaves as Orca's own menus do: the pointer and the keyboard
 * share one marked entry, what cannot be used now is skipped and says why when it is pointed at, and a press beside the
 * menu closes it and does what it was made for.
 */
import type { App } from '../acts'
import { html, useLayoutEffect, useRef } from '../lib/preact-htm.mjs'
import { copy } from '../parts/code'
import { useFocusWhileOpen } from '../parts/dialog'
import { onceDrawn } from '../parts/drawn'
import { useEscape } from '../parts/escape'
import { areListsHidden } from '../parts/sides'
import { askAt, FIELDS, menuFor } from './asking'
import { menuOf, type Entry, type MenuShown } from './entries'
import { placeIn, type Place } from './place'

/** The key for the first character of an entry, as it is typed in pinyin: every entry begins with one of the panel's own words. */
export const LETTERS: Record<string, string> = {
  打: 'd', 断: 'd', 共: 'g', 更: 'g', 复: 'f', 只: 'z', 在: 'z', 转: 'z', 看: 'k', 停: 't', 引: 'y', 移: 'y', 连: 'l', 刷: 's', 设: 's', 清: 'q', 重: 'c', 让: 'r', 用: 'y', 取: 'q', 收: 's', 改: 'g', 不: 'b', 知: 'z', 把: 'b', 每: 'm',
  从: 'c', 交: 'j', 接: 'j', 提: 't', 发: 'f', 换: 'h', 告: 'g', 定: 'd', 下: 'x', 修: 'x', 新: 'x', 上: 's', 删: 's'
}

/** From which entry to which; from none, down leads to the first and up to the last. */
const MOVES: Record<string, (at: number, count: number) => number> = {
  ArrowDown: (at) => at + 1,
  ArrowUp: (at, count) => (at < 0 ? count : at) - 1,
  Home: () => 0,
  End: (_, count) => count - 1
}

/** The menu that is open, if one is; and the ears for whoever asks for one. */
export function Menus({ app }: { app: App }) {
  const now = useRef(app)
  now.current = app
  useLayoutEffect(() => {
    const onAsked = (event: MouseEvent) => {
      const { state, acts } = now.current
      const menu = menuFor(event)
      if (!menu || !menuOf(now.current, menu)) return
      event.preventDefault()
      // A press beside a menu has closed it by now. What asks while one is open is the ⋯ it was opened with, pressed again.
      if (state.menu) acts.closeMenu()
      else acts.openMenu(menu)
    }
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as Element
      if ((event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) || target.closest(FIELDS)) return
      event.preventDefault()
      askAt(target, 'left', true)
    }
    document.addEventListener('contextmenu', onAsked)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('contextmenu', onAsked)
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  const { state: { menu }, acts } = app
  const shown = menu && menuOf(app, menu)
  const isGone = menu !== null && shown === null
  // Once this drawing is done: closing it changes the store, which draws anew.
  useLayoutEffect(() => {
    if (isGone) void Promise.resolve().then(acts.closeMenu)
  }, [isGone])
  if (!menu || !shown) return null

  /** The menu closes first: the focus is back where it was, and what the entry leads to may take it from there. */
  const choose = (entry: Entry) => {
    acts.closeMenu()
    if ('copies' in entry) return acts.copied(copy(entry.copies), entry.isPart)
    entry.act()
    // Where the panel is narrow, the open session lies over the list.
    if (entry.goesTo === 'list' && areListsHidden()) acts.closeSession()
    if (entry.goesTo !== 'box') return
    onceDrawn(() => {
      const box = document.querySelector<HTMLTextAreaElement>('.foot > .msg')
      box?.focus()
      box?.setSelectionRange(box.value.length, box.value.length)
    })
  }
  return html`<${Menu} shown=${shown} place=${menu.place} byKey=${menu.byKey} onClose=${acts.closeMenu} onChoose=${choose} />`
}

function Menu({ shown, place, byKey, onClose, onChoose }: { shown: MenuShown; place: Place; byKey: boolean; onClose: () => void; onChoose: (entry: Entry) => void }) {
  const box = useRef<HTMLElement | null>(null)
  const usable = () => [...box.current!.querySelectorAll<HTMLElement>('[role=menuitem]:not([disabled])')]
  const before = useFocusWhileOpen(() => (byKey ? usable()[0] : box.current))
  useEscape(onClose)
  // After every drawing, as what stands in it may have changed: how large it is, and whether the entry with the focus is
  // still there. The keys are for the menu as long as it has the focus.
  useLayoutEffect(() => {
    const menu = box.current!
    const room = menu.closest('.app')!.getBoundingClientRect()
    const at = { ...place, x: place.x - room.left, top: place.top - room.top, bottom: place.bottom - room.top }
    const { left, top } = placeIn(at, { width: menu.offsetWidth, height: menu.offsetHeight }, room)
    menu.style.left = `${left}px`
    menu.style.top = `${top}px`
    if (!menu.contains(document.activeElement)) menu.focus()
  })
  useLayoutEffect(() => {
    const isOutside = (event: Event) => !box.current?.contains(event.target as Node)
    const onPress = (event: Event) => {
      // The ⋯ it was opened with closes it by itself, when the press has become a click.
      const opener = before.current?.matches('.more') ? before.current : null
      if (isOutside(event) && !opener?.contains(event.target as Node)) onClose()
    }
    // The wheel, and not that something scrolled: an open session scrolls by itself whenever more is said in it.
    const onWheel = (event: Event) => {
      if (isOutside(event)) onClose()
    }
    const view = document.defaultView!
    document.addEventListener('pointerdown', onPress, true)
    document.addEventListener('wheel', onWheel, { capture: true, passive: true })
    view.addEventListener('blur', onClose)
    return () => {
      document.removeEventListener('pointerdown', onPress, true)
      document.removeEventListener('wheel', onWheel, true)
      view.removeEventListener('blur', onClose)
    }
  }, [])

  /** What is done in the menu is for nothing else. */
  const keep = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'Escape') {
      keep(event)
      return onClose()
    }
    const all = usable()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const letter = event.key.toLowerCase()
    const after = [...all.slice(at + 1), ...all.slice(0, at + 1)]
    const next = MOVES[event.key] ? all[MOVES[event.key](at, all.length)] : after.find((one) => LETTERS[one.textContent![0]] === letter)
    next?.focus()
    if (!next && !MOVES[event.key] && event.key !== 'Tab') return
    // Tab leads nowhere from a menu, and not round in a dialog that lies under it either.
    keep(event)
  }
  const point = (event: Event) => {
    const entry = event.currentTarget as HTMLElement
    if (entry !== document.activeElement) entry.focus({ preventScroll: true })
  }
  const line = (entry: Entry) => html`
    <button key=${entry.label} class=${`entry ${entry.danger ? 'danger' : ''}`} role="menuitem" disabled=${Boolean(entry.why)} title=${entry.why} aria-label=${entry.why && `${entry.label}，${entry.why}`}
      onPointerMove=${point} onPointerLeave=${() => box.current?.focus({ preventScroll: true })} onClick=${() => onChoose(entry)}>${entry.label}${entry.saysWhy && html`<div class="entry-why">${entry.why}</div>`}</button>`
  return html`
    <div class="menu" role="menu" aria-label=${shown.label} tabindex="-1" ref=${box} onKeyDown=${onKey} onContextMenu=${keep}>
      ${shown.groups.map((group, nth) => [nth > 0 && html`<div class="line" role="separator"></div>`, group.map(line)])}
    </div>`
}
