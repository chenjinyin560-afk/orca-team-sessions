/** 我的: this person's own sessions on all of their computers, by the place in which each works. Each row is in own-row.ts; how it stands with a computer whose sessions are not there, in mine-computers.ts. */
import type { Computer } from '../../protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { isHere, isThere, knownSince, listedOf, nextOlder, olderOn } from '../logic/own-computers'
import { foundOwn, knownOwn, placesOf, rowsOf } from '../logic/own-view'
import { isRunning } from '../logic/states'
import { dateOf } from '../logic/time'
import { aboutOthers, onlyRead } from '../logic/what-is-listed'
import { useHeldGroups } from '../parts/held-groups'
import { Chat, Funnel } from '../parts/icons'
import { Linked } from '../parts/linked'
import { SearchBox } from '../parts/search-box'
import { contentsOf } from '../places'
import type { OwnKeys } from '../store'
import { Further, Group } from '../ui/list'
import { byItself } from '../parts/reading'
import { Going, Nothing, Problem, Waiting } from '../ui/states'
import { called, NotThere, Unconnected } from './mine-computers'
import { OwnRow } from './own-row'

/** The box over the list, once there is something to look through. */
export function MineHead({ app: { state, acts } }: { app: App }) {
  const { own: { typed, reading, isStopped }, ownView: { words } } = state
  if (listedOf(state).length === 0 || (knownOwn(state).length === 0 && knownSince(state) === null)) return null
  return html`<div class="mt8"><${SearchBox} name="找我的会话" hint="搜标题、工作空间、项目、分支" words=${typed ?? words} isSearching=${words !== '' && reading && !isStopped} onType=${acts.typeOwn} onEnter=${acts.narrowNow} /></div>`
}

export function Mine({ app }: { app: App }) {
  const { state, acts } = app
  const { value: all, failure, reading } = byItself(state.computers)
  if (!all) return failure ? html`<${Problem} what="没读到你的电脑" why=${failure.text}><button class="btn sm" disabled=${reading} onClick=${acts.readMine}>重新读取</button><//>` : html`<${Waiting} what="你的会话" />`
  const here = all.find(isHere)
  const listed = listedOf(state)
  const others = all.filter((one) => !listed.includes(one) || state.mine[one.place]?.failure)
  if (listed.length > 0) return html`<${Places} app=${app} on=${listed} /><${Missing} app=${app} computers=${others} />`
  if (here && !isThere(here)) return html`<${Unconnected} app=${app} computer=${here} /><${Missing} app=${app} computers=${others.filter((one) => one !== here)} />`
  if (all.some((one) => isThere(one) && !state.mine[one.place]?.failure)) return html`<${Waiting} what="你的会话" />`
  return html`<${Missing} app=${app} computers=${all} />`
}

const Missing = ({ app, computers }: { app: App; computers: Computer[] }) => computers.map((one) => html`<${NotThere} key=${one.place} app=${app} computer=${one} />`)

/** `on`: the computers whose sessions are known. */
function Places({ app, on }: { app: App; on: Computer[] }) {
  const { state, acts } = app
  const places = placesOf(foundOwn(state), state)
  const runs = (key: string) => Boolean(state.records[key]) && isRunning(state.records[key].state)
  const { box, groups } = useHeldGroups(places.map(({ id, keys }) => ({ name: id, keys })), contentsOf(state, 'mine'), runs)
  const known = new Map(places.map((one) => [one.id, one]))
  if (places.length === 0 && !state.own.reading && knownSince(state) === null) {
    const { words } = state.ownView
    return html`
      ${words
        ? html`<${Nothing} icon=${html`<${Funnel} />`} title=${`没有找到“${words}”`} act=${html`<button class="btn sm" onClick=${() => acts.typeOwn('')}>清空搜索</button>`}>找的是标题、工作空间、项目、分支和哪种 AI，不找对话里说了什么。<//>`
        : html`<${Nothing} icon=${html`<${Chat} />`} title="这里还没有你的会话">在 Orca 里开一个 AI 会话，它就会按工作空间出现在这里。<//>`}
      <${Lacking} app=${app} on=${on} />`
  }
  return html`
    <div ref=${box}>${groups.filter(({ name }) => known.has(name)).flatMap(({ name: id, keys }) => {
      const { name, whole, note } = known.get(id)!
      const { isFolded, keys: shown, left } = rowsOf({ id, keys }, state)
      return [
        html`<${Group} key=${id} title=${name} whole=${whole} note=${note} count=${keys.length} isFolded=${isFolded} onToggle=${() => acts.toggleOwnPlace(id)} />`,
        ...shown.map((key) => html`<${OwnRow} key=${key} app=${app} rec=${state.records[key]} />`),
        left > 0 && html`<${Further} key=${`more ${id}`} count=${left} onPress=${() => acts.showMoreOf(id)} />`
      ]
    })}</div>
    <${End} app=${app} on=${on} />
    <${Lacking} app=${app} on=${on} />`
}

/** What comes after the last place: how it goes with reading older sessions, or the way to them. Nothing once all of them are there. */
function End({ app, on }: { app: App; on: Computer[] }) {
  const { state, acts } = app
  const { own: { reading, isStopped }, ownView: { words }, now } = state
  const since = knownSince(state)
  const upTo = since === null ? '' : `${words ? '找到' : '列到'} ${dateOf(since, now)}`
  const late = on.filter(({ place }) => olderOn(state, place).asked === 'late')
  if (reading || (late.length > 0 && late.length === on.length)) {
    return html`
      <div class="row gap6 mt8 pad"><${Going}>${words ? '正在找更早的会话' : '正在读取更早的会话'}${upTo && `，已经${upTo}`}<//>
        ${words && !isStopped && html`<button class="link small" onClick=${acts.stopLooking}>不找了</button>`}</div>`
  }
  const isOne = on.length === 1
  const failed = on.filter(({ place }) => olderOn(state, place).failure)
  const isStillReading = on.some(({ place }) => state.mine[place].value!.orca.kind === 'reading')
  return html`
    ${failed.map((one) => html`<${Problem} key=${one.place} what=${isOne ? '更早的会话没读到' : `${called(one)}上更早的会话没读到`} why=${html`<${Linked} app=${app} text=${olderOn(state, one.place).failure!.text} />`}><button class="btn sm" onClick=${acts.readOlderOwn}>重新读取</button><//>`)}
    ${late.map((one) => html`<div key=${`late ${one.place}`} class="mt8 pad"><${Going}>${called(one)}回得慢，读到了会插进来<//></div>`)}
    ${since !== null && nextOlder(state) && !isStillReading && html`<div class="row gap6 mt8 pad small muted"><span>${`${upTo}为止。`}</span><button class="link" onClick=${acts.readOlderOwn}>${words ? '接着往前找' : '更早的会话'}</button></div>`}`
}

/** Why sessions are missing here that there could be. Where there are all, nothing. */
function Lacking({ app, on }: { app: App; on: Computer[] }) {
  const { state, acts } = app
  const listOf = ({ place }: Computer): OwnKeys => state.mine[place].value!
  // Orca tells only of the computer that it runs on.
  const inOrca = onlyRead(listOf(on.find(isHere) ?? on[0]))
  const failed = listOf(on.find(isHere) ?? on[0]).orca.kind === 'failed'
  const others = on.flatMap((one) => aboutOthers(listOf(one), one.place, on.length === 1 ? undefined : called(one)))
  return html`
    ${inOrca && html`<div class="tiny muted mt8 pad" role="status">${inOrca}${failed && html` <button class="link" onClick=${acts.readMine}>重试</button>`}</div>`}
    ${others.map((words) => html`<div key=${words} class="tiny muted mt8 pad">${words}</div>`)}`
}
