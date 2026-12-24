/** 我的: this person's own sessions on all of their computers, or on the one that is chosen, of every agent that the plugin reads or Orca lists: the newest first, and older ones as one goes on. Each row is in own-row.ts, what stands over them in mine-head.ts and mine-computers.ts. */
import type { Computer } from '../../protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { isHere, isThere, knownSince, listedOf, lookedAt, nextOlder, olderOn } from '../logic/own-computers'
import { drawn, foundOwn, groupsOf, hadThemselves, knownForGood, knownOwn } from '../logic/own-view'
import { isOnlyListed } from '../logic/records'
import { ABOUT_RUNS, aboutOthers, notShared, onlyRead, readHere } from '../logic/what-is-listed'
import { GroupHead } from '../parts/group-head'
import { useHeldGroups } from '../parts/held-groups'
import { Linked } from '../parts/linked'
import { Empty, NotRead, Reading } from '../parts/reading'
import { contentsOf } from '../places'
import { unread, type OwnKeys } from '../store'
import { called, Computers, NotThere, Unconnected } from './mine-computers'
import { OwnRow } from './own-row'

export function Mine({ app }: { app: App }) {
  const { state, acts } = app
  return html`<${Reading} read=${state.computers} what="你的电脑" retry=${acts.readMine}>${(all: Computer[]) => html`<${Computers} app=${app} all=${all} /><${OnComputers} app=${app} all=${all} />`}<//>`
}

function OnComputers({ app, all }: { app: App; all: Computer[] }) {
  const { state, acts } = app
  const shown = lookedAt(state)
  if (shown.length > 1) {
    return html`
      ${shown.map((computer) => html`<${NotThere} key=${computer.place} app=${app} computer=${computer} />`)}
      ${listedOf(state).length > 0 && html`<${OwnSessions} app=${app} on=${listedOf(state)} hasOthers=${true} />`}`
  }
  const [chosen] = shown
  if (!chosen) return null
  if (!isThere(chosen)) return html`<${Unconnected} app=${app} computer=${chosen} />`
  return html`<${Reading} read=${state.mine[chosen.place] ?? unread()} what="这台电脑上的会话" retry=${acts.readMine}>${() => html`<${OwnSessions} app=${app} on=${[chosen]} hasOthers=${all.length > 1} />`}<//>`
}

/** `on`: the computers whose sessions are known. */
function OwnSessions({ app, on, hasOthers }: { app: App; on: Computer[]; hasOthers: boolean }) {
  const { state, acts } = app
  const known = knownOwn(state)
  const { box, groups } = useHeldGroups(groupsOf(foundOwn(state), state), contentsOf(state, 'mine'))
  const { groups: shown, left } = drawn(groups, state)
  const listOf = ({ place }: Computer): OwnKeys => state.mine[place].value!
  const isOne = lookedAt(state).length === 1
  const tiny = (words: string) => words && html`<div key=${words} class="tiny muted" style="padding:0 4px 4px">${words}</div>`
  // Orca tells only of the computer that it runs on.
  const here = on.find(isHere)
  const inOrca = html`<${OnlyRead} list=${listOf(here ?? on[0])} retry=${acts.readMine} />`
  const others = on.flatMap((one) => aboutOthers(listOf(one), one.place, isOne ? undefined : called(one))).map(tiny)
  if (known.length === 0 && knownSince(state) === null) {
    if (!isOne) return html`${inOrca}${others}${on.length === lookedAt(state).filter(isThere).length && html`<${Empty} title="你的电脑上都没有会话">会话在别的电脑上？点上面的“＋ 添加电脑”。<//>`}`
    const list = listOf(on[0])
    const wasLookedFor = list.orca.kind === 'listed'
    return html`
      <${Empty} title=${`${on[0].name}上没有${list.isOld && !wasLookedFor ? ` ${readHere(list)} 的` : ''}会话`}>
        ${wasLookedFor ? html`<div>Orca 在这台电脑上也没有找到任何 AI 工具（Claude、Codex、Gemini 等）的会话。</div>` : inOrca}${others}
        会话在别的电脑上？${hasOthers ? '在上面换一台电脑。' : '点上面的“＋ 添加电脑”。'}
      <//>`
  }
  const rows = (keys: string[]) => keys.map((key) => html`<${OwnRow} key=${key} app=${app} rec=${state.records[key]} />`)
  return html`
    ${inOrca}
    ${here && listOf(here).isAlone && tiny('团队服务器还没答，哪些已经共享，这里暂时看不出来。')}
    ${others}
    ${on.some((one) => !isHere(one)) && tiny('你别的电脑上没共享的会话，标题、文件夹、分支会经过团队服务器转一下，不保存；内容点开才转。')}
    ${here && notShared(hadThemselves(foundOwn(state, knownForGood(state))).filter(isOnlyListed), listOf(here)).map(tiny)}
    <div ref=${box}>${shown.flatMap(({ id, name, count, isFolded, keys }) => [
      name && html`<${GroupHead} key=${id} title=${name} ...${ABOUT_RUNS[name] ? { count: `${count} 个`, tone: 'runs' } : { count }} isFolded=${isFolded} onToggle=${() => acts.toggleGroup(id)} />`,
      !isFolded && ABOUT_RUNS[name] && html`<div key=${`about ${id}`} class="tiny muted" style="padding:4px">${ABOUT_RUNS[name]}</div>`,
      ...rows(keys)
    ])}</div>
    ${groups.length === 0 && !state.own.reading && html`<${NothingFound} app=${app} />`}
    <${End} app=${app} on=${on} left=${left} />`
}

function NothingFound({ app: { state: { ownView: { words } }, acts } }: { app: App }) {
  return html`
    <${Empty} title=${words ? `没有找到“${words}”` : '没有符合筛选的会话'}>
      ${words && '找的是标题、分支、项目、工作区和工具的名字，不找对话里说了什么。'}
      <div class="mt12"><button class="btn sm" onClick=${acts.showAllOwn}>看全部</button></div>
    <//>`
}

/** What comes after the last row that is drawn: the next ones, how it goes with reading them, or that there are none. */
function End({ app, on, left }: { app: App; on: Computer[]; left: number }) {
  const { state, acts } = app
  const { reading } = state.own
  const more = html`<button class="btn sm ghost mt8" onClick=${() => acts.showMoreOwn(true)}>显示更多</button>`
  if (left > 0) return more
  const late = on.filter(({ place }) => olderOn(state, place).asked === 'late')
  if (reading || (late.length > 0 && late.length === on.length)) return html`<div class="row gap6 small muted mt12" role="status"><span class="spin quiet"></span>正在读取更早的会话…</div>`
  const isOne = lookedAt(state).length === 1
  const failed = on.flatMap((one) => {
    const { failure } = olderOn(state, one.place)
    return failure ? [html`<${NotRead} key=${one.place} what=${isOne ? '更早的会话' : `${called(one)}上更早的会话`} failure=${failure} why=${html`<${Linked} app=${app} text=${failure.text} />`} retry=${() => acts.showMoreOwn(true)} />`] : []
  })
  const slow = late.map((one) => html`<div key=${`late ${one.place}`} class="row gap6 small muted mt12" role="status"><span class="spin quiet"></span>${called(one)}回得慢，先列出别的电脑上的。它那里更早的会话，读到了会插进来。</div>`)
  if (failed.length + slow.length > 0) return html`${failed}${slow}${nextOlder(state) && more}`
  if (on.some(({ place }) => state.mine[place].value!.orca.kind === 'reading')) return null
  return knownSince(state) === null ? html`<div class="tiny muted mt12">没有更早的了</div>` : more
}

/** Why only the sessions that the plugin reads itself are here, and a way to try again when asking Orca did not work. */
function OnlyRead({ list, retry }: { list: OwnKeys; retry: () => void }) {
  const words = onlyRead(list)
  return words && html`<div class="small muted mt4" role="status" style="padding:0 4px">${words}${list.orca.kind === 'failed' && html` <button class="link" onClick=${retry}>重试</button>`}</div>`
}
