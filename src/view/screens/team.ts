/** 团队: all sessions that are shared and that this person may see, their own among them; searching them and narrowing the list down. */
import { agentOf } from '../../agents'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { groupTeam, RUNNING, RUNNING_SHOWN, type Group as Grouped } from '../logic/groups'
import { excerpt as around, markedText, wordsIn } from '../logic/markdown'
import { nothingFound } from '../logic/not-there'
import { clearing, OPENING, takingOver } from '../logic/offers'
import { isOnlyRead, type Rec } from '../logic/records'
import { ROLES } from '../logic/share-form'
import { isRunning } from '../logic/states'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { hasNews } from '../news'
import { LeftInList } from '../orca-side/line'
import { Avatar } from '../parts/avatar'
import { DraftMark } from '../parts/draft-mark'
import { useHeldGroups } from '../parts/held-groups'
import { Chat, Funnel } from '../parts/icons'
import { NotDone } from '../parts/not-done'
import { OfferButton } from '../parts/offer-button'
import { SearchBox } from '../parts/search-box'
import { HowItIs, isAway } from '../parts/state-tag'
import { FilterTool, type FilterChoices } from '../parts/tools'
import { contentsOf } from '../places'
import type { Narrowing, State, TeamList } from '../store'
import { Further, Group, Row } from '../ui/list'
import { byItself } from '../parts/reading'
import { Nothing, Problem, Waiting } from '../ui/states'

const meIn = ({ status }: State) => status.value?.me?.id
/** Other words are searched for than those that the list on screen was. */
const isSearching = ({ team, search }: State) => team.reading && team.value !== null && team.value.searched !== search

/** The search box, and beside it what the list can be narrowed down by: they stay while the list scrolls. */
export function TeamHead({ app }: { app: App }) {
  const { state, acts } = app
  return html`<${SearchBox} name="搜索" hint="搜标题、对话、文件名、命令" words=${state.typed} isSearching=${isSearching(state)} onType=${acts.type} onEnter=${acts.searchNow} />
    <${Filters} app=${app} />`
}

/** By whom, of which project and with which agent: of each one, or all of them. */
function Filters({ app }: { app: App }) {
  const { state, acts } = app
  const { narrowing } = state
  /** Those of which this panel has seen a session that is on the server. */
  const agents = new Map([...(narrowing.agent ? [agentOf(narrowing.agent)] : []), ...Object.values(state.records).filter(({ id }) => id !== null).map((rec) => rec.agent)].map(({ kind, name }) => [kind, name]))
  const choice = (title: string, by: keyof Narrowing, all: FilterChoices['all']): FilterChoices => ({ title, value: narrowing[by], all, pick: (id) => acts.narrow({ [by]: id } as Narrowing) })
  return html`
    <${FilterTool} hint="筛选：谁的、哪个项目、哪种 AI" clear=${html`<${OfferButton} offer=${clearing(app)} look="ghost" />`} choices=${[
      choice('谁的', 'ownerId', state.people.map(({ id, name, online }) => ({ id, name: `${id === meIn(state) ? '你' : name}${online ? '（在线）' : ''}` }))),
      choice('项目', 'project', state.projects.map((name) => ({ id: name, name }))),
      choice('哪种 AI', 'agent', [...agents].toSorted(([, a], [, b]) => a.localeCompare(b)).map(([id, name]) => ({ id, name })))
    ]} />`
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
  const facts = [rec.mine ? '你' : rec.owner, rec.project, rec.agent.name].filter(Boolean).join(' · ')
  const onlyRead = isOnlyRead(rec) && html` · <span title=${`${rec.owner} 只让你看。要往里发话，请他在共享设置里选“${ROLES.edit.label}”。`}>只能看</span>`
  const isOpen = state.open === key
  return html`
    <${Row} id=${key} isOn=${isOpen} isNew=${!isOpen && hasNews(rec, state)} title=${rec.title} marks=${html`<${DraftMark} app=${app} rec=${rec} />`} at=${state.showing.includes(key) ? OPENING : ago(rec.updatedAt, state.now)} open=${() => acts.openSession(key)} menu=${menuOn({ kind: 'session', key, where: 'team' }, state.menu)}
      isFaint=${isAway(rec)} lead=${html`<${Avatar} id=${rec.ownerId} name=${rec.owner} isPale online=${!isAway(rec)} />`} sub=${found ? html`<div title=${excerpt}>${found}</div><div>${facts}${onlyRead}</div>` : html`${facts}${onlyRead}`}
      is=${html`<${HowItIs} rec=${rec} />`} quick=${rec.canOpen && html`<${OfferButton} offer=${takingOver(app, rec)} />`}
      below=${!isOpen && state.notShown[key] && html`<${NotDone} what="没有打开" failure=${state.notShown[key]} />`} />`
}
