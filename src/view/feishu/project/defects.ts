/** The defects of one iteration, in groups, with what this person can do about each. */
import type { AtWork, Defect, DefectRef, Defects } from '../../../feishu/project/protocol'
import { shortNumber } from '../../../feishu/project/links'
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import { ago, inFull } from '../../logic/time'
import { Avatar } from '../../parts/avatar'
import { copy } from '../../parts/code'
import { GroupHead } from '../../parts/group-head'
import { Funnel } from '../../parts/icons'
import { Empty } from '../../parts/reading'
import { pressed } from '../../parts/rows'
import { SearchBox } from '../../parts/search-box'
import type { Needs } from '../../shell/page'
import type { ProjectActs } from './acts'
import { SubLine } from './subscribe'
import { atWorkOn, countsOf, groupsOf } from './listing'
import { NewDefect } from './new-defect'
import { ReadHere } from './not-read'
import { Back, Check, Choose, linkItems, MenuButton, Severity, Spin, State, whoIsAt, type MenuItem } from './parts'
import { idOf, isSignedIn, type By, type ProjectState, type Which } from './state'

type Given = { app: App; state: ProjectState; acts: ProjectActs }

const WHICH: [Which, string][] = [['open', '没关的'], ['mine', '等我的'], ['all', '全部']]
const BY: { id: By; name: string }[] = [{ id: 'state', name: '按状态分组' }, { id: 'waits', name: '按等谁分组' }, { id: 'severity', name: '按严重程度分组' }]

/** Stays over the list: the way back, who is told, and what is looked for. */
export function DefectsHead({ app, state, acts }: Given) {
  const { iteration, defects, view, isMaking } = state
  if (!iteration) return null
  const all = defects.value?.iteration === iteration.iteration ? defects.value : null
  const counts = all && countsOf(all)
  return html`
    <div class="row gap4 mt8">
      <button class="icon" title="全部的迭代" aria-label="全部的迭代" onClick=${acts.closeIteration}><${Back} /></button><span class="strong cut grow" title=${iteration.name}>${iteration.name}</span>
      ${isSignedIn(state) && html`<button class="btn sm" aria-expanded=${isMaking} onClick=${() => acts.setMaking(!isMaking)}>新建</button>`}
    </div>
    ${isSignedIn(state) && html`
      <div class="row gap6 mt8">
        <${SearchBox} name="搜索" hint="搜标题、单号、人" words=${view.find} isSearching=${false} onType=${(find: string) => acts.setView({ find })} onEnter=${() => {}} />
        <button class=${`icon ${view.isNarrowing ? 'on' : ''}`} title="怎么分组" aria-label="怎么分组" aria-expanded=${view.isNarrowing} onClick=${() => acts.setView({ isNarrowing: !view.isNarrowing })}><${Funnel} /></button>
      </div>
      ${view.isNarrowing && html`<div class="filters"><${Choose} label="怎么分组" value=${view.by} options=${BY} pick=${(by: By) => acts.setView({ by })} /></div>`}
      <div class="row gap6 mt8 wrap" role="group" aria-label="看哪些">
        ${WHICH.map(([which, name]) => html`<button key=${which} class=${`chip big ${view.which === which ? 'on' : ''}`} aria-pressed=${view.which === which} onClick=${() => acts.setView({ which })}>${name}${counts && ` ${counts[which]}`}</button>`)}
      </div>`}`
}

export function DefectList({ app, state, acts, needs }: Given & { needs: Pick<Needs<object>, 'ask' | 'openLink' | 'tell'> }) {
  const { iteration, defects, isMaking } = state
  if (!iteration) return null
  // What was read of another iteration is no list of this one.
  const read = defects.value && defects.value.iteration !== iteration.iteration ? { ...defects, value: null } : defects
  return html`
    ${isMaking && html`<${NewDefect} needs=${needs} what=${{ space: iteration.space, iteration: iteration.iteration }} onClose=${() => acts.setMaking(false)}
      onMade=${(made: DefectRef) => { acts.setMaking(false); acts.show(made); void acts.readDefects(true) }} />`}
    <${SubLine} state=${state} acts=${acts} />
    <${ReadHere} state=${state} acts=${acts} read=${read} what="缺陷" retry=${() => acts.readDefects(true)}>${(all: Defects) => html`<${Groups} app=${app} state=${state} acts=${acts} all=${all} />`}<//>`
}

function Groups({ app, state, acts, all }: Given & { all: Defects }) {
  const { view } = state
  const groups = groupsOf(all, view)
  if (groups.length === 0) return html`<${Nothing} state=${state} acts=${acts} all=${all} />`
  let left = view.shown
  const count = groups.reduce((sum, { defects }) => sum + defects.length, 0)
  return html`
    ${groups.flatMap(({ id, title, defects }) => {
      const isFolded = state.folded[id] ?? false
      const shown = isFolded ? [] : defects.slice(0, Math.max(left, 0))
      left -= shown.length
      if (left <= 0 && shown.length === 0 && !isFolded) return []
      return [
        html`<${GroupHead} key=${id} title=${title} count=${defects.length} isFolded=${isFolded} onToggle=${() => acts.toggle(id, isFolded)} />`,
        ...shown.map((one) => html`<${DefectRow} key=${one.number} app=${app} state=${state} acts=${acts} all=${all} one=${one} />`)
      ]
    })}
    ${count > view.shown && html`<button class="btn sm ghost mt8" onClick=${acts.showMore}>再看 ${Math.min(count - view.shown, 60)} 张</button>`}
    ${all.more && html`<div class="tiny muted mt12 inset">这个迭代的单子太多，只列了最近改动的 ${all.defects.length} 张，其余的到飞书里看。</div>`}`
}

function Nothing({ state: { view: { find, which } }, acts, all: { defects, more, space } }: { state: ProjectState; acts: ProjectActs; all: Defects }) {
  const all = html`<div class="mt12"><button class="btn sm" onClick=${() => acts.setView({ find: '', which: 'all' })}>看全部</button></div>`
  if (defects.length === 0) return html`<${Empty} title="这个迭代还没有缺陷">测出问题，就在这里提一张，写进飞书。<div class="mt12"><button class="btn sm" onClick=${() => acts.setMaking(true)}>新建缺陷</button></div><//>`
  if (find) {
    const number = /^#?\s*(\d{7,20})$/.exec(find.trim())?.[1]
    return html`<${Empty} title=${`没有找到“${find}”`}>${more && `单子太多，只在最近改动的 ${defects.length} 张里找过。更早的到飞书里找${number ? '，或者按单号打开' : '，或者写完整的单号'}。`}
      ${number && html`<div class="mt12"><button class="btn sm" onClick=${() => acts.show({ space, number })}>打开 ${number}</button></div>`}${all}<//>`
  }
  if (which === 'open') return html`<${Empty} title="都关了">这个迭代没有没关的缺陷。${all}<//>`
  return html`<${Empty} title="没有等你的">${all}<//>`
}

function DefectRow({ app, state, acts, all, one }: Given & { all: Defects; one: Defect }) {
  const { number, title, isDone, severity, waits, updatedAt, link } = one
  const { now, beside } = app.state
  const ref = { space: all.space, number }
  const first = waits[0]
  const nameOf = (key: string) => (key === all.me.key ? '你' : all.people[key] ?? key)
  const at = atWorkOn(all.work, number)
  const top = beside.at(-1)
  const items = (): (MenuItem | null)[] => [...linkItems(acts, link), { label: '复制单号', act: () => acts.copied(copy(number), `单号 ${number}`) }]
  return html`
    <div class=${`item ${top?.kind === 'defect' && top.id === idOf(ref) ? 'cur' : ''}`} data-key=${`feishu defect ${idOf(ref)}`} ...${pressed(() => acts.show(ref))}>
      ${first && !isDone ? html`<${Avatar} id=${first} name=${all.people[first] ?? first} />` : html`<span class="ava feishu-none"><${Check} /></span>`}
      <div class="col grow">
        <div class="t lines2" title=${title}>${title}</div>
        <div class="facts tiny muted">
          ${state.view.by !== 'state' && html`<${State} name=${one.state} isDone=${isDone} />`}
          <span class="cut" title=${`${number} · ${inFull(updatedAt)}`}>${shortNumber(number)}${severity && html` · <${Severity} name=${severity} />`}${!isDone && waits.length > 0 ? ` · 等 ${waits.map(nameOf).join('、')}` : ''} · ${ago(updatedAt, now)}</span>
        </div>
        ${at?.state === 'working' && html`<${Working} at=${at} />`}
      </div>
      <${MenuButton} label="更多操作" look="icon more" items=${items} />
    </div>`
}
const Working = ({ at }: { at: AtWork }) => html`<div class="facts tiny"><${Spin} /><span class="cut">${whoIsAt(at)}</span></div>`
