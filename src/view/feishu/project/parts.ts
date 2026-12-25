/** The small things that the screens of 飞书项目 are made of. */
import type { AtWork, InFeishu } from '../../../feishu/project/protocol'
import { html } from '../../lib/preact-htm.mjs'
import { copy } from '../../parts/code'
import { Picker } from '../../parts/picker'
import { LINE, type MenuItem } from '../../parts/pop'
import { Tag, type Tone } from '../../ui/states'
import type { App } from '../../acts'
import type { ProjectActs } from './acts'

export { Back, Check, Down } from '../../parts/icons'
export { LINE, MenuButton, Pop, type MenuItem } from '../../parts/pop'
export { Toggle } from '../../parts/toggle'

const drawn = (path: string) => () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d=${path} /></svg>`
export const Out = drawn('M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5')
export const Link = drawn('M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1')
export const Chat = drawn('M4 5h16v11H9l-5 4z')
export const Shot = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="M4 17l5-4 4 3 3-2.5 4 3.5" /></svg>`
export const Group = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19c0-3 2.5-5 6-5s6 2 6 5M15.5 14.2c3 .2 5.5 2 5.5 4.8" /><circle cx="9" cy="8" r="3.5" /><circle cx="17" cy="9" r="2.5" /></svg>`
export const Bot = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="8" width="16" height="12" rx="2" /><path d="M12 4v4M9 13v2M15 13v2M2 13v2M22 13v2" /></svg>`

/** What a status means, by what spaces mostly call it: its words have the colour of that. */
export function toneOf(state: string, isDone = false): 'again' | 'todo' | 'test' | 'rest' | 'done' {
  if (/re-?open|重新打开|重开|退回|打回/i.test(state)) return 'again'
  if (isDone || /closed|end\b|关闭|已终止|duplicated|重复/i.test(state)) return 'done'
  if (/fixed|resolved|verif|已修复|已解决|待测|复测/i.test(state)) return 'test'
  return /delay|reject|not present|延期|拒绝|不予|无法复现/i.test(state) ? 'rest' : 'todo'
}
export const State = ({ name, isDone = false }: { name: string; isDone?: boolean }) => html`<span class=${`feishu-state cut ${toneOf(name, isDone)}`}>${name}</span>`

/** Of a priority as of how bad it is: only what comes first has a colour. */
const urgencyOf = (name: string): Tone => (/p0|致命|阻塞|最高|blocker|critical/i.test(name) ? 'danger' : /p1|严重|^高|major/i.test(name) ? 'warn' : 'muted')
export const Priority = ({ name }: { name: string }) => name && html`<${Tag} tone=${urgencyOf(name)}>${name}<//>`

export const isAdminIn = (app: App) => app.state.status.value?.me?.isAdmin === true
export const namesOf = (people: InFeishu[]): string => people.map(({ name }) => name).join('、')
export const Spin = () => html`<span class="spin quiet" aria-hidden="true"></span>`

const AT: Record<AtWork['state'], string> = { working: '正在修', waiting: '停着，等他批准', idle: '停着', closed: '停着' }
/** What an agent is doing about a defect, in one line: 小李 的 Claude 正在修. */
export const whoIsAt = ({ who, isMine, agent, state }: AtWork): string => `${isMine ? '你' : who.name} 的 ${agent.name} ${isMine && state === 'waiting' ? '停着，等你批准' : AT[state]}`

/** What can be done with any link, in every menu that has one. */
export const linkItems = (acts: ProjectActs, link: string): MenuItem[] => [
  { label: '在飞书里打开', act: () => acts.openLink(link) }, LINE, { label: '复制链接', act: () => acts.copied(copy(link), '链接') }
]

export function Choose({ label, value, options, pick, disabled = false }: { label: string; value: string; options: { id: string; name: string }[]; pick: (id: string) => void; disabled?: boolean }) {
  return html`<${Picker} label=${label} value=${value} groups=${[{ title: '', options }]} pick=${pick} disabled=${disabled} />`
}
