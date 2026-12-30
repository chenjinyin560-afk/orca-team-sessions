/** The name of a computer in the settings, and the field for another one: what a computer calls itself often says nothing. */
import type { Computer } from '../../protocol'
import type { App } from '../acts'
import { html, useLayoutEffect, useRef } from '../lib/preact-htm.mjs'
import { NAMES_BLOCK } from './state'

/** Only where the server keeps it. This one's name has a word after it that says which it is. */
export const canBeNamed = ({ state }: App, { hostId }: Computer): boolean => hostId !== null && (state.status.value?.blocks?.includes(NAMES_BLOCK) ?? false)
const givenName = ({ name, ownName }: Computer): string => (ownName ? name.replace(/（这台）$/, '') : '')

/** Opens the field, with the name that its owner has given it. */
export const startNaming = ({ acts }: App, computer: Computer): void => acts.nameComputer({ hostId: computer.hostId!, name: givenName(computer) })

export function ComputerName({ app, computer }: { app: App; computer: Computer }) {
  const { state: { computersMore: { naming } }, acts } = app
  const field = useRef<HTMLInputElement | null>(null)
  const isNaming = naming !== null && naming.hostId === computer.hostId
  useLayoutEffect(() => {
    if (isNaming) field.current?.focus()
  }, [isNaming])
  if (!isNaming) return html`<span class="grow anywhere" title=${computer.ownName ? `它自己的名字：${computer.ownName}` : undefined}>${computer.name}</span>`
  const onKey = (event: KeyboardEvent) => {
    if (event.isComposing) return
    if (event.key === 'Enter') acts.saveName()
    if (event.key !== 'Escape') return
    event.stopPropagation()
    acts.nameComputer(null)
  }
  return html`
    <span class="row gap6 grow">
      <input class="input grow" ref=${field} maxlength="40" aria-label="给这台电脑起个名字" placeholder=${`${computer.ownName ?? computer.name.replace(/（这台）$/, '')}，空着就用它`} value=${naming.name} onKeyDown=${onKey}
        onInput=${(event: Event) => acts.nameComputer({ hostId: naming.hostId, name: (event.target as HTMLInputElement).value })} />
      <button class="btn sm pri" disabled=${naming.isSaving} onClick=${acts.saveName}>${naming.isSaving ? '正在保存…' : '保存'}</button>
      <button class="btn sm ghost" onClick=${() => acts.nameComputer(null)}>取消</button>
    </span>`
}
