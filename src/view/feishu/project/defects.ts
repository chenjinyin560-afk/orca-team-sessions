/** 飞书 → 项目: which space and which iteration, what of it is looked for, and its defects, each with what tells it from the others. */
import type { AtWork, Defect, DefectRef, Defects, Iteration, Iterations, Space } from '../../../feishu/project/protocol'
import { shortNumber } from '../../../feishu/project/links'
import type { App } from '../../acts'
import { html, useLayoutEffect, useState } from '../../lib/preact-htm.mjs'
import { ago, inFull } from '../../logic/time'
import { Avatar } from '../../parts/avatar'
import { copy } from '../../parts/code'
import { Picker, type Options } from '../../parts/picker'
import { FilterTool, SearchTool } from '../../parts/tools'
import type { Needs } from '../../shell/page'
import { Group, Row } from '../../ui/list'
import { Hint, Nothing } from '../../ui/states'
import type { ProjectActs } from './acts'
import { atWorkOn, defectsIn, handlersOf, OPEN } from './listing'
import { NewDefect } from './new-defect'
import { ReadHere, WhenRead } from './not-read'
import { Check, linkItems, Priority, Spin, State, whoIsAt, type MenuItem } from './parts'
import { ChooseSpaces } from './spaces'
import { idOf, isSignedIn, unsentOn, type ProjectState } from './state'
import { Telling } from './subscribe'

type Given = { app: App; state: ProjectState; acts: ProjectActs }

/** How often what is on screen is read again. */
const AGAIN = 20_000

/** The defects that were read, where they are those of the iteration that is chosen. */
const readOf = ({ iteration, defects }: ProjectState): Defects | null => (defects.value?.iteration === iteration?.iteration ? defects.value : null)

/** Beside the switch of the page: what is looked for, which of them are listed, what is told of the iteration, and a new defect. */
export function DefectsTools({ app, state, acts }: Given) {
  const { iteration, iterations, view, isMaking } = state
  if (!isSignedIn(state) || !iterations.value || !iteration) return null
  const read = readOf(state)
  const clear = html`<button class="btn sm ghost" onClick=${() => acts.setView({ who: '', state: '' })}>清除筛选</button>`
  return html`
    <${SearchTool} name="搜缺陷" hint="搜单号、标题或人" words=${view.find} onType=${(find: string) => acts.setView({ find })} />
    <${FilterTool} hint="筛选：处理人、状态" clear=${clear} choices=${[
      { title: '处理人', value: view.who || undefined, all: peopleIn(read), pick: (who = '') => acts.setView({ who }) },
      { title: '状态', value: view.state || undefined, all: [{ id: OPEN, name: '没关的' }, ...statesIn(read)], pick: (state = '') => acts.setView({ state }) }
    ]} />
    <${Telling} app=${app} state=${state} acts=${acts} />
    <button class="btn pri" aria-expanded=${isMaking} onClick=${() => acts.setMaking(!isMaking)}>新建</button>`
}

/** Stays over the list: which iteration, and how many of its defects are not closed. Another space is chosen in the same place. */
export function DefectsHead({ app, state, acts }: Given) {
  const { space, iteration, iterations, defects, work } = state
  const all = iterations.value
  if (!isSignedIn(state) || !all) return null
  const read = readOf(state)
  const now = app.state.now
  const at = iteration ? read?.at : all.at
  return html`
    <div class="row gap8 feishu-where">
      <${Picker} label="迭代" quiet=${iteration?.name ?? '选一个迭代'} find="搜迭代" none="这个空间里还没有迭代" value=${iteration?.iteration ?? null} groups=${iterationsIn(all, space)}
        pick=${(id: string) => acts.pickIteration(all.iterations.find((one) => one.id === id)!)}
        last=${{ name: `换一个空间…${spaceIn(all, space)}`, Fill: ({ back, close }: { back: () => void; close: () => void }) => html`<${OtherSpace} state=${state} acts=${acts} all=${all} back=${back} close=${close} />` }} />
      <span class="small muted cut" title=${at ? `${ago(at, now)}看过飞书` : undefined}>${read && `${read.defects.filter(({ isDone }) => !isDone).length} 张没关`}${read && work.isCut && ' · 没读到同事谁在修'}</span>
      <${WhenRead} read=${iteration ? defects : iterations} at=${at} now=${now} isQuiet />
    </div>`
}
const spaceIn = ({ spaces }: Iterations, space: string | null): string => {
  const name = spaces.find(({ key }) => key === space)?.name
  return name ? `（现在是 ${name}）` : ''
}

/** The spaces that this person looks at; a press on one leads back to its iterations. */
function OtherSpace({ state, acts, all, back, close }: Omit<Given, 'app'> & { all: Iterations; back: () => void; close: () => void }) {
  const [isMore, setMore] = useState(false)
  if (isMore) return html`<${ChooseSpaces} state=${state} acts=${acts} close=${close} />`
  const take = (key: string) => {
    if (key !== state.space) acts.pickSpace(key)
    back()
  }
  return html`
    ${all.spaces.map(({ key, name }) => html`<button key=${key} class="pick-one" aria-pressed=${key === state.space} onClick=${() => take(key)}><span class="pick-tick">${key === state.space && html`<${Check} />`}</span><span class="grow anywhere">${name}</span></button>`)}
    <div class="line"></div><button class="pick-one pick-last" onClick=${() => setMore(true)}>看别的空间…</button>`
}

/** Those that go on first, and how much there is to do in each. */
function iterationsIn({ iterations }: Iterations, space: string | null): Options[] {
  const here = iterations.filter((one) => one.space === space)
  // Not every space counts them: then nobody can tell one in which all are closed from one that never had any.
  const without = (total: number | null) => (total === null ? '没有没关的' : total === 0 ? '还没有缺陷' : '都关了')
  const optionOf = ({ id, name, open, mine, total, isDone }: Iteration) => ({ id, name, more: open > 0 ? `${open} 张没关${mine > 0 ? ` · ${mine} 张等你` : ''}` : isDone ? undefined : without(total) })
  const [running, over] = [here.filter(({ isDone }) => !isDone), here.filter(({ isDone }) => isDone)]
  return [{ title: '进行中', options: running.map(optionOf) }, { title: '已结束', options: over.map(optionOf) }].filter(({ options }) => options.length > 0)
}

/** Whoever has something to do with one of them, oneself first. */
function peopleIn(all: Defects | null): { id: string; name: string }[] {
  if (!all) return []
  const keys = [...new Set(all.defects.flatMap(handlersOf))]
  return [{ id: all.me.key, name: `${all.me.name}（我）` }, ...keys.filter((key) => key !== all.me.key).map((key) => ({ id: key, name: all.people[key] ?? key })).toSorted((one, other) => one.name.localeCompare(other.name, 'zh'))]
}
const statesIn = (all: Defects | null) => (all ? all.states.filter((state) => all.defects.some((one) => one.state === state)).map((state) => ({ id: state, name: state })) : [])

export function DefectList({ app, state, acts, needs }: Given & { needs: Pick<Needs<object>, 'ask' | 'askWithLast' | 'openLink' | 'tell'> }) {
  const { iteration, iterations, defects, isMaking } = state
  // Feishu tells nobody here what changes in it: for as long as somebody looks at the list, it is asked again by itself, and with it the defect that is open.
  useLayoutEffect(() => {
    if (!iteration) return
    let isAsking = false
    const again = setInterval(() => {
      if (isAsking || document.visibilityState !== 'visible' || document.documentElement.clientWidth === 0) return
      isAsking = true
      void Promise.all([acts.readDefects(true), acts.readOpen()]).finally(() => { isAsking = false })
    }, AGAIN)
    return () => clearInterval(again)
  }, [iteration?.iteration])
  if (!iteration) return html`<${ReadHere} state=${state} acts=${acts} read=${iterations} what="迭代" retry=${() => acts.readIterations(true)}>${(all: Iterations) => html`<${NoIteration} state=${state} acts=${acts} all=${all} />`}<//>`
  // What was read of another iteration is no list of this one.
  const read = defects.value && defects.value.iteration !== iteration.iteration ? { ...defects, value: null } : defects
  return html`
    <${NotAllSpaces} all=${iterations.value} />
    ${isMaking && html`<${Making} key=${iteration.iteration} state=${state} acts=${acts} needs=${needs} where=${iteration} />`}
    <${ReadHere} state=${state} acts=${acts} read=${read} what="缺陷" retry=${() => acts.readDefects(true)}>${(all: Defects) => html`<${Shown} app=${app} state=${state} acts=${acts} all=${all} />`}<//>`
}

/** 新建 on the iteration. Until it is made, what was typed is kept as what is written on a defect is: its title as the comment, its 备注 as what is to go under one. */
function Making({ state, acts, needs, where: { space, iteration } }: Omit<Given, 'app'> & { needs: Pick<Needs<object>, 'ask' | 'askWithLast' | 'openLink' | 'tell'>; where: { space: string; iteration: string } }) {
  const ref = { space, number: `new ${iteration}` }
  const [isRead, setRead] = useState(false)
  useLayoutEffect(() => {
    void acts.readUnsent(ref).then(() => setRead(true))
    return acts.keepNow
  }, [])
  if (!isRead) return null
  const { text: title, addition: note } = unsentOn(state, ref.number)
  const onType = (key: 'title' | 'note', words: string) => (key === 'title' ? acts.type : acts.typeAddition)(ref, words)
  const onMade = (made: DefectRef) => {
    onType('title', '')
    onType('note', '')
    acts.setMaking(false)
    acts.show(made)
    void acts.readDefects(true)
  }
  return html`<${NewDefect} needs=${needs} what=${{ space, iteration, ...(title && { title }), ...(note && { note }) }} onClose=${() => acts.setMaking(false)} onMade=${onMade} onType=${onType} />`
}

const NotAllSpaces = ({ all }: { all: Iterations | null }) => (all?.failed ?? []).map(({ space, why }: { space: Space; why: string }) => html`<${Hint} key=${space.key} tone="warn">没读到「${space.name}」：${why}。<//>`)

function NoIteration({ state, acts, all }: { state: ProjectState; acts: ProjectActs; all: Iterations }) {
  if (all.spaces.length === 0) return html`<${Nothing} title="先选一个空间">飞书项目里你去过的空间，没有找到带迭代和缺陷的。<div class="card mt12"><${ChooseSpaces} state=${state} acts=${acts} /></div><//>`
  return html`<${NotAllSpaces} all=${all} /><${Nothing} title="还没有迭代">在飞书项目里建一个，过一分钟回到这里就有了。<//>`
}

/** By whose turn it is: one's own first, as that is what somebody comes here for. Those that are closed are folded until they are looked for. */
const CLOSED = '已关闭'
function byTurn({ me }: Defects, those: Defect[]): { name: string; those: Defect[] }[] {
  const turnOf = (one: Defect): string => {
    const handlers = handlersOf(one)
    return one.isDone ? CLOSED : handlers.includes(me.key) ? '等你处理' : handlers.length > 0 ? '别人在处理' : '还没指给谁'
  }
  const turns = Map.groupBy(those, turnOf)
  return ['等你处理', '别人在处理', '还没指给谁', CLOSED].flatMap((name) => (turns.has(name) ? [{ name, those: turns.get(name)! }] : []))
}

function Shown({ app, state, acts, all }: Given & { all: Defects }) {
  const { view } = state
  const [folded, setFolded] = useState<Record<string, boolean>>({})
  const those = defectsIn(all, view)
  if (those.length === 0) return html`<${None} state=${state} acts=${acts} all=${all} />`
  const isFolded = (name: string) => folded[name] ?? (name === CLOSED && view.find === '' && view.state === '' && those.some(({ isDone }) => !isDone))
  let room = view.shown
  let left = 0
  const drawn = byTurn(all, those).flatMap(({ name, those: here }) => {
    const shown = isFolded(name) ? [] : here.slice(0, room)
    room -= shown.length
    if (!isFolded(name)) left += here.length - shown.length
    return [
      html`<${Group} key=${name} title=${name} count=${here.length} isFolded=${isFolded(name)} onToggle=${() => setFolded({ ...folded, [name]: !isFolded(name) })} />`,
      ...shown.map((one) => html`<${DefectRow} key=${one.number} app=${app} acts=${acts} all=${all} one=${one} at=${atWorkOn(state.work.those, one.number)} />`)
    ]
  })
  return html`
    <div>${drawn}</div>
    ${left > 0 && html`<button class="u-further" onClick=${acts.showMore}>再看 ${Math.min(left, 60)} 张</button>`}
    ${all.more && html`<div class="tiny muted mt12 inset">这个迭代的单子太多，只列了最近改动的 ${all.defects.length} 张，其余的到飞书里看。</div>`}`
}

function None({ state: { view }, acts, all: { defects, more, space } }: { state: ProjectState; acts: ProjectActs; all: Defects }) {
  if (defects.length === 0) return html`<${Nothing} title="这个迭代还没有缺陷" act=${html`<button class="btn sm" onClick=${() => acts.setMaking(true)}>新建缺陷</button>`}>测出问题，就在这里提一张，写进飞书。<//>`
  const clear = html`<button class="btn sm" onClick=${() => acts.setView({ find: '', who: '', state: '' })}>清除筛选</button>`
  const number = /^#?\s*(\d{7,20})$/.exec(view.find.trim())?.[1]
  return html`
    <${Nothing} title=${view.find ? `没有找到“${view.find}”` : '没有符合条件的缺陷'} act=${html`${number && html`<button class="btn sm" onClick=${() => acts.show({ space, number })}>打开 ${number}</button>`}${clear}`}>
      ${view.find && more && `单子太多，只在最近改动的 ${defects.length} 张里找过。更早的到飞书里找${number ? '，或者按单号打开' : '，或者写完整的单号'}。`}<//>`
}

function DefectRow({ app, acts, all, one, at }: { app: App; acts: ProjectActs; all: Defects; one: Defect; at?: AtWork }) {
  const { number, title, state, isDone, priority, severity, updatedAt, link } = one
  const ref = { space: all.space, number }
  const handlers = handlersOf(one)
  const [first, ...others] = handlers
  const nameOf = (key: string) => (key === all.me.key ? '我' : all.people[key] ?? key)
  const top = app.state.beside.at(-1)
  const items = (): (MenuItem | null)[] => [...linkItems(acts, link), { label: '复制单号', act: () => acts.copied(copy(number), `单号 ${number}`) }]
  return html`
    <${Row} id=${`feishu defect ${idOf(ref)}`} title=${title} isFaint=${isDone} isOn=${top?.kind === 'defect' && top.id === idOf(ref)} open=${() => acts.show(ref)} items=${items}
      sub=${html`<span class="feishu-cells"><${State} name=${state} isDone=${isDone} /><${Priority} name=${priority || severity} />
        <span class="feishu-who">${first && html`<${Avatar} id=${first} name=${all.people[first] ?? first} size=${16} /><span class="cut">${nameOf(first)}${others.length > 0 && ` 等 ${handlers.length} 人`}</span>`}</span>
        <span class="feishu-no" title=${`${number} · ${inFull(updatedAt)}`}>${shortNumber(number)}</span></span>`}
      below=${at?.state === 'working' && html`<${Working} at=${at} />`} />`
}
const Working = ({ at }: { at: AtWork }) => html`<span class="row gap4 muted"><${Spin} /><span class="cut">${whoIsAt(at)}</span></span>`
