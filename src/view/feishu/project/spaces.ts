/** Which spaces of Feishu Project this person looks at. */
import type { Space } from '../../../feishu/project/protocol'
import { html, useEffect, useState } from '../../lib/preact-htm.mjs'
import type { ProjectActs } from './acts'
import { ReadHere } from './not-read'
import type { ProjectState } from './state'

/** Feishu says only in which spaces somebody was lately: any other is found by its name, or by a link into it. `close`: where it lies over the page. */
export function ChooseSpaces({ state, acts, close }: { state: ProjectState; acts: ProjectActs; close?: () => void }) {
  const [typed, setTyped] = useState('')
  const [why, setWhy] = useState('')
  useEffect(() => { void acts.readSpaces() }, [])
  const isBusy = state.doing.includes('add space') || state.doing.includes('spaces')
  const add = async () => {
    setWhy('')
    const failed = await acts.addSpace(typed)
    if (failed) return setWhy(failed)
    setTyped('')
    close?.()
  }
  return html`
    <${ReadHere} state=${state} acts=${acts} read=${state.spaces} what="你去过的空间" retry=${acts.readSpaces}>${({ chosen, others }: { chosen: Space[]; others: Space[] }) => {
      const flip = (space: Space, isOn: boolean) => acts.chooseSpaces(isOn ? chosen.filter(({ key }) => key !== space.key) : [...chosen, space])
      return [...chosen, ...others].map((space) => {
        const isOn = chosen.includes(space)
        return html`<label key=${space.key} class="row gap6 feishu-tick"><input type="checkbox" checked=${isOn} disabled=${isBusy || (isOn && chosen.length === 1)} onChange=${() => flip(space, isOn)} /><span class="cut" title=${space.name}>${space.name}</span></label>`
      })
    }}<//>
    <div class="lbl">没列出来的</div>
    <div class="row gap6"><input class="input" aria-label="空间的名字或链接" placeholder="贴空间的链接，或者写名字" value=${typed} onInput=${(event: Event) => setTyped((event.target as HTMLInputElement).value)} onKeyDown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && typed.trim()) void add() }} />
      <button class="btn sm" disabled=${!typed.trim() || isBusy} onClick=${add}>加上</button></div>
    ${why && html`<div class="small dangerfg mt4" role="alert">${why}</div>`}
    ${close && html`<div class="row mt8"><span class="grow"></span><button class="btn sm" onClick=${close}>好了</button></div>`}`
}
