/** 迭代: all of the chosen spaces, those that run first, with how many defects are left in each and how many of them wait for this person. */
import type { Iteration, Iterations, Space } from '../../../feishu/project/protocol'
import type { App } from '../../acts'
import { html, useEffect, useState } from '../../lib/preact-htm.mjs'
import { dateOf } from '../../logic/time'
import { GroupHead } from '../../parts/group-head'
import { Empty } from '../../parts/reading'
import { pressed } from '../../parts/rows'
import { linkToSpace } from '../../../feishu/project/links'
import type { ProjectActs } from './acts'
import { ReadHere } from './not-read'
import { LINE, linkItems, MenuButton, Out, Pop } from './parts'
import type { ProjectState } from './state'

type Given = { app: App; state: ProjectState; acts: ProjectActs }

/** Beside the switch: to the space in Feishu, and which spaces are listed. */
export function SpaceTools({ state, acts }: { state: ProjectState; acts: ProjectActs }) {
  const [isAdding, setAdding] = useState(false)
  const spaces = state.iterations.value?.spaces ?? []
  const items = () => [
    ...spaces.map((space) => ({ label: `在飞书里打开 ${space.name}`, act: () => acts.openLink(linkToSpace(space.simple)) })), LINE,
    { label: '看哪些空间…', act: () => setAdding(true) }
  ]
  return html`
    <span class="feishu-anchor">
      <${MenuButton} label="空间" items=${items}><${Out} /><//>
      ${isAdding && html`<${Pop} label="看哪些空间" side="right" role="dialog" onClose=${() => setAdding(false)}><${ChooseSpaces} state=${state} acts=${acts} /><//>`}
    </span>`
}

/** Feishu says only in which spaces somebody was lately: any other is found by its name, or by a link into it. */
export function ChooseSpaces({ state, acts }: { state: ProjectState; acts: ProjectActs }) {
  const [typed, setTyped] = useState('')
  const [why, setWhy] = useState('')
  useEffect(() => { void acts.readSpaces() }, [])
  const isBusy = state.doing.includes('add space') || state.doing.includes('spaces')
  const add = async () => {
    setWhy('')
    const failed = await acts.addSpace(typed)
    setWhy(failed)
    if (!failed) setTyped('')
  }
  return html`
    <div class="pad">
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
    </div>`
}

export function IterationList({ app, state, acts }: Given) {
  return html`<${ReadHere} state=${state} acts=${acts} read=${state.iterations} what="迭代" retry=${() => acts.readIterations(true)}>${(all: Iterations) => html`<${Groups} app=${app} state=${state} acts=${acts} all=${all} />`}<//>`
}

function Groups({ app, state, acts, all: { iterations, spaces, failed = [] } }: Given & { all: Iterations }) {
  if (spaces.length === 0) return html`<${Empty} title="先选一个空间">飞书项目里你去过的空间，没有找到带迭代和缺陷的。<div class="card mt12"><${ChooseSpaces} state=${state} acts=${acts} /></div><//>`
  if (iterations.length === 0) return html`<${Empty} title="还没有迭代">在飞书项目里建一个，过一分钟回到这里就有了。<//>`
  const group = (title: string, id: string, those: Iteration[], isFirstFolded: boolean) => {
    const isFolded = state.folded[id] ?? isFirstFolded
    return those.length > 0 && [
      html`<${GroupHead} key=${id} title=${title} count=${those.length} isFolded=${isFolded} onToggle=${() => acts.toggle(id, isFolded)} />`,
      ...(isFolded ? [] : those.map((one) => html`<${IterationRow} key=${one.id} one=${one} space=${spaces.length > 1 ? spaces.find(({ key }) => key === one.space)?.name : ''} now=${app.state.now} acts=${acts} />`))
    ]
  }
  return html`${failed.map(({ space, why }) => html`<div key=${space.key} class="note warn mt8" role="alert">没读到「${space.name}」：${why}。</div>`)}${group('进行中', 'iterations open', iterations.filter(({ isDone }) => !isDone), false)}${group('已结束', 'iterations done', iterations.filter(({ isDone }) => isDone), true)}`
}

function IterationRow({ one, space, now, acts }: { one: Iteration; space: string | undefined; now: number; acts: ProjectActs }) {
  const { name, state, isDone, doneOn, open, mine, total } = one
  const about = [doneOn && isDone ? `${dateOf(Date.parse(doneOn), now)}完成` : '', space].filter(Boolean).join(' · ')
  return html`
    <div class="item" data-key=${`iteration ${one.id}`} ...${pressed(() => acts.openIteration(one))}>
      <div class="col grow">
        <div class="row gap6"><span class="t cut grow" title=${name}>${name}</span>${state && html`<span class="chip">${state}</span>`}</div>
        <div class="small">${open > 0 ? html`${open} 张没关${mine > 0 && html` · <b>${mine} 张等你</b>`}` : html`<span class="muted">${isDone ? (total ? `${total} 张缺陷` : '已结束') : total === 0 ? '还没有缺陷' : '都关了'}</span>`}</div>
        ${about && html`<div class="facts tiny muted"><span class="cut">${about}</span></div>`}
      </div>
      <${MenuButton} label="更多操作" look="icon more" items=${() => linkItems(acts, one.link)} />
    </div>`
}
