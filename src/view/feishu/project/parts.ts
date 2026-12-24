/** The small things that the screens of 飞书项目 are made of. */
import type { AtWork, InFeishu } from '../../../feishu/project/protocol'
import { html, useLayoutEffect, useRef, useState, type Child } from '../../lib/preact-htm.mjs'
import { copy } from '../../parts/code'
import { useEscape } from '../../parts/escape'
import type { ProjectActs } from './acts'

const drawn = (path: string) => () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d=${path} /></svg>`
export const Down = drawn('M6 9l6 6 6-6')
export const Back = drawn('M15 6l-6 6 6 6')
export const Check = drawn('M5 12.5l4.5 4.5L19 7')
export const Out = drawn('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5')
export const Link = drawn('M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1')
export const Chat = drawn('M4 5h16v11H9l-5 4z')
export const Shot = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M4 17l5-4 4 3 3-2.5 4 3.5" /></svg>`
export const Group = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19c0-3 2.5-5 6-5s6 2 6 5M15.5 14.2c3 .2 5.5 2 5.5 4.8" /><circle cx="9" cy="8" r="3.5" /><circle cx="17" cy="9" r="2.5" /></svg>`

/** What a status means, by what spaces mostly call it: its colour says it before it is read. */
export function toneOf(state: string, isDone = false): 'again' | 'todo' | 'test' | 'rest' | 'done' {
  if (/re-?open|重新打开|重开|退回|打回/i.test(state)) return 'again'
  if (isDone || /closed|end\b|关闭|已终止|duplicated|重复/i.test(state)) return 'done'
  if (/fixed|resolved|verif|已修复|已解决|待测|复测/i.test(state)) return 'test'
  return /delay|reject|not present|延期|拒绝|不予|无法复现/i.test(state) ? 'rest' : 'todo'
}
export const State = ({ name, isDone = false }: { name: string; isDone?: boolean }) => html`<span class=${`feishu-state ${toneOf(name, isDone)}`}><i></i>${name}</span>`

const isFatal = (severity: string) => /致命|阻塞|blocker|critical/i.test(severity)
export const Severity = ({ name }: { name: string }) => html`<span class=${isFatal(name) ? 'dangerfg strong' : /^严重|major/i.test(name) ? 'warnfg' : ''}>${name}</span>`

export const namesOf = (people: InFeishu[]): string => people.map(({ name }) => name).join('、')
export const Spin = () => html`<span class="spin quiet" aria-hidden="true"></span>`

const AT: Record<AtWork['state'], string> = { working: '正在修', waiting: '停着，等他批准', idle: '停着', closed: '停着' }
/** What an agent is doing about a defect, in one line: 小李 的 Claude 正在修. */
export const whoIsAt = ({ who, isMine, agent, state }: AtWork): string => `${isMine ? '你' : who.name} 的 ${agent.name} ${isMine && state === 'waiting' ? '停着，等你批准' : AT[state]}`

/** Something that is on or off, and is so as soon as it is pressed. */
export function Toggle({ on, label, isBusy = false, disabled = false, onChange }: { on: boolean; label: string; isBusy?: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return html`<button class=${`feishu-toggle ${on ? 'on' : ''}`} role="switch" aria-checked=${on} aria-label=${label} aria-busy=${isBusy} disabled=${disabled || isBusy} onClick=${() => onChange(!on)}><i></i></button>`
}

/** `mark` and `more`: behind the label, what tells it from others that are called alike, as the mark of an agent and where it works. */
export type MenuItem = { label: string; act: () => void; why?: string; danger?: boolean; mark?: Child; more?: string; isLine?: undefined } | { isLine: true }
export const LINE: MenuItem = { isLine: true }
/** With more than so many of a kind, a menu can be searched; and it draws so many at most, the others are found by their names. */
const [SEARCHED_FROM, MOST_DRAWN] = [8, 40]

/** Between what lies over the page and the edge of its half. */
const EDGE = 8
/** Lies over the page beside what it was opened from, until something else is pressed or Escape. */
export function Pop({ label, side = 'left', role = 'menu', onClose, children }: { label: string; side?: 'left' | 'right'; role?: 'menu' | 'dialog'; onClose: () => void; children?: Child }) {
  const box = useRef<HTMLElement | null>(null)
  useEscape(onClose)
  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const outside = (event: Event) => {
      if (!box.current?.parentElement?.contains(event.target as Node)) onClose()
    }
    document.addEventListener('pointerdown', outside)
    box.current?.querySelector<HTMLElement>('button:not([disabled]), input, select')?.focus()
    // Where there is little room under it, it stands above; and it stays within its half of the panel, which cuts off what goes over its edge.
    const { bottom, height, left, right } = box.current!.getBoundingClientRect()
    const half = (box.current!.closest('.pane') ?? document.documentElement).getBoundingClientRect()
    const over = Math.min(right - (half.right - EDGE), left - (half.left + EDGE))
    if (over > 0) box.current!.style.marginLeft = `${-over}px`
    if (bottom > document.defaultView!.innerHeight && height < box.current!.parentElement!.getBoundingClientRect().top) box.current!.classList.add('above')
    return () => {
      document.removeEventListener('pointerdown', outside)
      if (before?.isConnected) before.focus()
    }
  }, [])
  const onKey = (event: KeyboardEvent) => {
    if (role !== 'menu' || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return
    const all = [...box.current!.querySelectorAll<HTMLElement>('button:not([disabled])')]
    const at = all.indexOf(document.activeElement as HTMLElement)
    all.at(at < 0 && event.key === 'ArrowUp' ? -1 : (at + (event.key === 'ArrowDown' ? 1 : -1)) % all.length)?.focus()
    event.preventDefault()
    event.stopPropagation() // the list under it has arrow keys of its own
  }
  return html`<div class=${`menu feishu-pop ${side === 'right' ? 'at-right' : ''}`} role=${role} aria-label=${label} ref=${box} onKeyDown=${onKey}>${children}</div>`
}

/** What stands in a menu, one under the other. Those with something behind their label are the ones that there can be many of. */
function Entries({ items, close }: { items: MenuItem[]; close: () => void }) {
  const [words, setWords] = useState('')
  const many = items.filter((one) => !one.isLine && one.more !== undefined)
  const wanted = words.trim().toLowerCase().split(/\s+/)
  const found = many.filter((one) => !one.isLine && wanted.every((word) => `${one.label} ${one.more}`.toLowerCase().includes(word)))
  const drawn = new Set(found.slice(0, MOST_DRAWN))
  const press = (one: MenuItem) => {
    if (one.isLine || one.why) return
    close()
    one.act()
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.isComposing && found[0]) press(found[0])
  }
  return html`
    ${many.length > SEARCHED_FROM && html`<input class="input feishu-find" type="search" aria-label="在这些里搜" placeholder="搜名字、项目" value=${words} onInput=${(event: Event) => setWords((event.target as HTMLInputElement).value)} onKeyDown=${onKey} />`}
    ${items.map((one, at) => (one.isLine ? html`<div key=${at} class="line"></div>` : (one.more === undefined || drawn.has(one)) && html`
      <button key=${at} class=${`entry ${one.danger ? 'danger' : ''} ${one.more === undefined ? '' : 'feishu-one'}`} role="menuitem" disabled=${Boolean(one.why)} title=${one.why ?? (one.more === undefined ? undefined : one.label)} onClick=${() => press(one)}>
        ${one.more === undefined ? one.label : html`<span class="cut">${one.label}</span><span class="tiny muted">${one.mark && html`<span class="tool">${one.mark}</span>`}<span class="cut">${one.more}</span></span>`}</button>`))}
    ${words && found.length === 0 ? html`<div class="pad small muted">没有找到</div>` : found.length > MOST_DRAWN && html`<div class="pad small muted">还有 ${found.length - MOST_DRAWN} 个，搜名字就能找到</div>`}`
}

/** A button with a menu. `items` are made when it is opened. */
export function MenuButton({ label, look = 'icon', side = 'right', items, disabled = false, children }: { label: string; look?: string; side?: 'left' | 'right'; items: () => (MenuItem | null | false)[]; disabled?: boolean; children?: Child }) {
  const [isOpen, setOpen] = useState(false)
  const close = () => setOpen(false)
  const press = (event: Event) => {
    event.stopPropagation() // the row that it stands in is not pressed
    setOpen(!isOpen)
  }
  return html`
    <span class="feishu-anchor" onClick=${(event: Event) => event.stopPropagation()}>
      <button class=${look} title=${label} aria-label=${label} aria-haspopup="menu" aria-expanded=${isOpen} disabled=${disabled} onClick=${press}>${children ?? html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>`}</button>
      ${isOpen && html`<${Pop} label=${label} side=${side} onClose=${close}><${Entries} items=${items().filter((one) => one !== null && one !== false)} close=${close} /><//>`}
    </span>`
}

/** What can be done with any link, in every menu that has one. */
export const linkItems = (acts: ProjectActs, link: string): MenuItem[] => [
  { label: '在飞书里打开', act: () => acts.openLink(link) }, LINE, { label: '复制链接', act: () => acts.copied(copy(link), '链接') }
]

/** Feishu does not answer: what was read before stays, and nothing can be changed. */
export function NotReached({ since, onRetry }: { since: string; onRetry: () => void }) {
  return html`<div class="note warn mt8" role="alert"><b>连不上飞书项目。</b>${since ? `下面是 ${since} 读到的，` : ''}现在改不了。 <button class="link" onClick=${onRetry}>再试一次</button></div>`
}

export function Choose({ label, value, options, pick, disabled = false }: { label: string; value: string; options: { id: string; name: string }[]; pick: (id: string) => void; disabled?: boolean }) {
  return html`
    <select class="input wide" aria-label=${label} value=${value} disabled=${disabled} onChange=${(event: Event) => pick((event.target as HTMLSelectElement).value)}>
      ${options.map(({ id, name }) => html`<option key=${id} value=${id} selected=${id === value}>${name}</option>`)}
    </select>`
}
