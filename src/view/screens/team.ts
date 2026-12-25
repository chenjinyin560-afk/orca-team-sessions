/** 团队: all sessions that are shared and that this person may see, their own among them; searching them and narrowing the list down. */
import { agentOf } from '../../agents'
import type { App } from '../acts'
import { html, useState } from '../lib/preact-htm.mjs'
import { groupTeam, RUNNING, RUNNING_SHOWN, type Group as Grouped } from '../logic/groups'
import { excerpt as around, markedText, wordsIn } from '../logic/markdown'
import { nothingFound } from '../logic/not-there'
import { clearing, OPENING } from '../logic/offers'
import { isOnlyRead, type Rec } from '../logic/records'
import { ROLES } from '../logic/share-form'
import { isRunning } from '../logic/states'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { hasNews } from '../news'
import { LeftInList } from '../orca-side/line'
import { AgentMark } from '../parts/agent-marks'
import { Avatar } from '../parts/avatar'
import { DraftMark } from '../parts/draft-mark'
import { useHeldGroups } from '../parts/held-groups'
import { Chat, Check, Funnel } from '../parts/icons'
import { NotDone } from '../parts/not-done'
import { OfferButton } from '../parts/offer-button'
import { Pop } from '../parts/pop'
import { SearchBox } from '../parts/search-box'
import { HowItIs } from '../parts/state-tag'
import { contentsOf } from '../places'
import type { Narrowing, State, TeamList } from '../store'
import { Further, Group, Row } from '../ui/list'
import { byItself } from '../parts/reading'
import { Nothing, Problem, Tag, Waiting } from '../ui/states'

const meIn = ({ status }: State) => status.value?.me?.id
/** Other words are searched for than those that the list on screen was. */
const isSearching = ({ team, search }: State) => team.reading && team.value !== null && team.value.searched !== search

/** The search box, beside it what the list can be narrowed down by, and under it who is there: they stay while the list scrolls. */
export function TeamHead({ app }: { app: App }) {
  const { state, acts } = app
  return html`
    <div class="row gap6 mt8">
      <${SearchBox} name="搜索" hint="搜标题、对话、文件名、命令" words=${state.typed} isSearching=${isSearching(state)} onType=${acts.type} onEnter=${acts.searchNow} />
      <${Filters} app=${app} />
    </div>
    <${WhoIsThere} app=${app} />`
}

/** So many faces have room in the narrowest panel, and the number of the others behind them. */
const FACES = 6

/**
 * The colleagues who are there now; where none is, there is nothing. What somebody is at is not said, as this person may
 * not see all of that. A press on one is the same as to choose them under 筛选, which is why the one that is chosen is always among them.
 */
function WhoIsThere({ app: { state, acts } }: { app: App }) {
  const there = state.people.filter(({ id, online }) => online && id !== meIn(state))
  if (there.length === 0) return null
  const { ownerId } = state.narrowing
  const [first, chosen] = [there.slice(0, FACES), there.slice(FACES).find(({ id }) => id === ownerId)]
  const shown = chosen ? [...first.slice(0, -1), chosen] : first
  const others = there.filter((one) => !shown.includes(one))
  return html`
    <div class="row u-faces" role="group" aria-label="谁在线">
      ${shown.map(({ id, name }) => html`
        <button key=${id} class=${`icon ${id === ownerId ? 'on' : ''}`} aria-pressed=${id === ownerId} aria-label=${`${name}，在线。只看他的会话`} onClick=${() => acts.narrow({ ownerId: id === ownerId ? undefined : id })}>
          <${Avatar} id=${id} name=${name} size=${20} online isPale /></button>`)}
      ${others.length > 0 && html`<span class="tiny muted" title=${`${others.map(({ name }) => name).join('、')}（在线）`}>+${others.length}</span>`}
    </div>`
}

type Choices = { title: string; by: 'ownerId' | 'project' | 'agent'; all: { id: string; name: string }[] }
/** By whom, of which project and with which agent: of each one, or all of them. */
function Filters({ app }: { app: App }) {
  const { state, acts } = app
  const { narrowing } = state
  const [isOpen, setOpen] = useState(false)
  /** Those of which this panel has seen a session that is on the server. */
  const agents = new Map([...(narrowing.agent ? [agentOf(narrowing.agent)] : []), ...Object.values(state.records).filter(({ id }) => id !== null).map((rec) => rec.agent)].map(({ kind, name }) => [kind, name]))
  const choices: Choices[] = [
    { title: '谁的', by: 'ownerId', all: state.people.map(({ id, name }) => ({ id, name: id === meIn(state) ? '你' : name })) },
    { title: '项目', by: 'project', all: state.projects.map((name) => ({ id: name, name })) },
    { title: '哪种 AI', by: 'agent', all: [...agents].toSorted(([, a], [, b]) => a.localeCompare(b)).map(([id, name]) => ({ id, name })) }
  ]
  const count = choices.filter(({ by }) => narrowing[by]).length
  return html`
    <span class="pick-anchor">
      <button class=${`btn sm ${count > 0 ? '' : 'ghost'}`} aria-haspopup="dialog" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}><${Funnel} /> ${count > 0 ? `筛选 ${count}` : '筛选'}</button>
      ${isOpen && html`
        <${Pop} label="筛选" side="right" role="dialog" onClose=${() => setOpen(false)}>
          ${choices.filter(({ all }) => all.length > 0).map(({ title, by, all }) => html`
            <div key=${by} role="group" aria-label=${title}><div class="pick-title tiny muted">${title}</div>
              ${all.map(({ id, name }) => html`
                <button key=${id} class="pick-one" aria-pressed=${narrowing[by] === id} title=${name} onClick=${() => acts.narrow({ [by]: narrowing[by] === id ? undefined : id } as Narrowing)}>
                  <span class="pick-tick">${narrowing[by] === id && html`<${Check} />`}</span><span class="cut grow">${name}</span></button>`)}
            </div>`)}
          ${count > 0 && html`<div class="pad"><${OfferButton} offer=${clearing(app)} look="ghost" /></div>`}
        <//>`}
    </span>`
}

export function Team({ app }: { app: App }) {
  const { state, acts } = app
  const { value, reading, failure } = byItself(state.team)
  const again = html`<button class="btn sm" disabled=${reading} onClick=${acts.readTeam}>${reading ? '正在读取…' : '重新读取'}</button>`
  if (!value) return failure ? html`<${Problem} what="没读到团队的会话" why=${failure.text}>${again}<//>` : html`<${Waiting} what=${state.isServerSlow ? '团队的会话，团队服务器没有答，正在重试' : '团队的会话'} />`
  return html`${failure && html`<${Problem} what="团队的会话没更新到，下面是上次读到的" why=${failure.text}>${again}<//>`}<${LeftInList} app=${app} /><${Sessions} app=${app} list=${value} />`
}

function Sessions({ app, list }: { app: App; list: TeamList }) {
  const { state, acts } = app
  const { records } = state
  const recs = (keys: string[]) => keys.map((key) => records[key]).filter(Boolean)
  const [listed, active] = [recs(list.listed), recs(list.active)]
  /** The rows are still those of the question before: of other words, another person, another project. */
  const isOutdated = state.search !== list.searched || state.narrowing !== list.narrowed
  const sought = wordsIn(list.searched)
  const next = list.searched ? [{ name: '', keys: listed.map(({ key }) => key) }] : groupTeam(listed, active, state.now)
  const { box, groups } = useHeldGroups(next, contentsOf(state, 'team'), (key) => Boolean(records[key]) && isRunning(records[key].state))
  const isEmpty = listed.length === 0 && (Boolean(list.searched) || active.length === 0)

  /** All in one row of siblings: a row that goes to another group is the same row there. */
  const drawn = ({ name, keys }: Grouped) => {
    const shown = name === RUNNING && !state.allRunning ? keys.slice(0, RUNNING_SHOWN) : keys
    return [
      name && html`<${Group} key=${`team ${name}`} title=${name} />`,
      ...recs(shown).map((rec) => html`<${SessionRow} key=${rec.key} app=${app} rec=${rec} excerpt=${list.excerpts[rec.key]} sought=${sought} />`),
      keys.length > shown.length && html`<${Further} key="more" count=${keys.length - shown.length} onPress=${acts.toggleAllRunning} />`
    ]
  }
  return html`
    <div class=${isOutdated ? 'outdated' : ''} ref=${box}>${isEmpty ? html`<${NothingFound} app=${app} searched=${list.searched} />` : groups.flatMap(drawn)}</div>
    ${state.older.failure && html`<${Problem} what="更早的会话没读到" why=${state.older.failure.text} />`}
    ${(list.isCut || state.older.reading || state.older.failure) && html`<div class="pad mt8"><button class="link small" disabled=${state.older.reading} onClick=${acts.showOlder}>${state.older.reading ? '正在读取…' : '更早的会话'}</button></div>`}`
}

function NothingFound({ app: { state, acts }, searched }: { app: App; searched: string }) {
  if (searched || Object.keys(state.narrowing).length > 0) {
    const person = state.people.find(({ id }) => id === state.narrowing.ownerId)
    const { title, text } = nothingFound(searched, state.narrowing, person ? { name: person.name, isMe: person.id === meIn(state) } : null)
    return html`<${Nothing} icon=${html`<${Funnel} />`} title=${title} act=${html`<button class="btn sm" onClick=${acts.clearAll}>清除搜索和筛选</button>`}>${text}<//>`
  }
  if (state.people.length <= 1 && state.status.value?.me?.isAdmin) {
    return html`<${Nothing} icon=${html`<${Chat} />`} title="团队里还只有你" act=${html`<button class="btn sm pri" onClick=${acts.inviteColleague}>邀请同事</button>`}>同事进来以后，他们共享的会话会出现在这里。<//>`
  }
  return html`
    <${Nothing} icon=${html`<${Chat} />`} title="还没有人共享会话" act=${html`<button class="btn sm" onClick=${() => acts.showTab('mine')}>去“我的”</button>`}>
      谁把会话共享给团队，就会出现在这里。你也可以把自己的共享出去。<//>`
}

/** One session that somebody may see. */
function SessionRow({ app, rec, excerpt, sought }: { app: App; rec: Rec; excerpt?: string; sought: string[] }) {
  const { state, acts } = app
  const { key } = rec
  const found = excerpt && markedText(around(excerpt, sought), sought).map(({ text, hit }) => (hit ? html`<mark>${text}</mark>` : text))
  const facts = html`${[rec.mine ? '你' : rec.owner, rec.project].filter(Boolean).join(' · ')} · <span class="tool mid"><${AgentMark} agent=${rec.agent} /></span> ${rec.agent.name}`
  const isOpen = state.open === key
  return html`
    <${Row} id=${key} isOn=${isOpen} isNew=${!isOpen && hasNews(rec, state)} title=${rec.title} marks=${html`<${DraftMark} app=${app} rec=${rec} />`} at=${state.showing.includes(key) ? OPENING : ago(rec.updatedAt, state.now)} open=${() => acts.openSession(key)} menu=${menuOn({ kind: 'session', key, where: 'team' }, state.menu)}
      lead=${html`<${Avatar} id=${rec.ownerId} name=${rec.owner} isPale />`} sub=${found ? html`<div title=${excerpt}>${found}</div><div>${facts}</div>` : facts}
      tags=${html`<${HowItIs} rec=${rec} />${isOnlyRead(rec) && html`<${Tag} title=${`${rec.owner} 只让你看。要往里发话，请他在共享设置里选“${ROLES.edit.label}”。`}>只能看<//>`}`}
      below=${!isOpen && state.notShown[key] && html`<${NotDone} what="没有打开" failure=${state.notShown[key]} />`} />`
}
