/** 团队: all sessions that are shared and that this person may see, their own among them; searching them and narrowing the list down. */
import { agentOf } from '../../agents'
import type { App } from '../acts'
import { html, useLayoutEffect, useRef, type Child } from '../lib/preact-htm.mjs'
import { groupTeam, RUNNING, RUNNING_SHOWN, type Group as Grouped } from '../logic/groups'
import { excerpt as around, markedText, wordsIn } from '../logic/markdown'
import { nothingFound } from '../logic/not-there'
import { clearing, OPENING, takingOver } from '../logic/offers'
import { isOnlyRead, titleOf, type Rec } from '../logic/records'
import { ROLES } from '../logic/share-form'
import { isRunning } from '../logic/states'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { hasNews } from '../news'
import { LeftInList } from '../orca-side/line'
import { Avatar } from '../parts/avatar'
import { DraftMark } from '../parts/draft-mark'
import { useHeldGroups } from '../parts/held-groups'
import { Chat, Funnel, NewFolder } from '../parts/icons'
import { NotDone } from '../parts/not-done'
import { OfferButton } from '../parts/offer-button'
import { SearchBox } from '../parts/search-box'
import { HowItIs, isAway } from '../parts/state-tag'
import { TerminalMark } from '../parts/terminal-mark'
import { FilterTool, type FilterChoices } from '../parts/tools'
import { contentsOf } from '../places'
import { NEW, REST, useDrag } from '../shelves/drag'
import { ShelfField, ShelfHead, ShelfNaming, shelvesOf } from '../shelves/list'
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
  const hasShelves = Boolean(state.team.value?.shelves)
  return html`<${SearchBox} name="搜索" hint=${`搜标题、${hasShelves ? '备注、' : ''}对话、文件名、命令`} words=${state.typed} isSearching=${isSearching(state)} onType=${acts.type} onEnter=${acts.searchNow} />
    <${Filters} app=${app} />
    ${hasShelves && !state.search && html`<button class="icon" title="新建分组" aria-label="新建分组" onClick=${() => acts.openShelfField({ kind: 'shelf', id: null, words: '' })}><${NewFolder} /></button>`}`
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
  const shelves = list.searched ? [] : shelvesOf(list, records, state.now)
  const inShelves = new Set(shelves.flatMap(({ keys }) => keys))
  const besides = (all: Rec[]) => all.filter(({ key }) => !inShelves.has(key))
  const next = list.searched ? [{ name: '', keys: listed.map(({ key }) => key) }] : groupTeam(besides(listed), besides(active), state.now)
  const runs = (key: string) => Boolean(records[key]) && isRunning(records[key].state)
  const { box, groups, own } = useHeldGroups(next, contentsOf(state, 'team'), runs, shelves.map(({ id, keys }) => ({ name: id, keys })))
  const shelfOf = (key: string) => shelves.find(({ keys }) => keys.includes(key))?.id ?? null
  const drop = (key: string, into: string) => (into === NEW ? acts.openShelfField({ kind: 'shelf', id: null, key, words: '' }) : acts.putInShelf(key, into === REST ? null : into))
  // A new group stands on top, with its first session under it: the browser would keep the rows below where they were, and those out of sight.
  const [isNaming, first] = [state.shelfField?.kind === 'shelf' && state.shelfField.id === null, own[0]?.name]
  const before = useRef({ isNaming, first })
  useLayoutEffect(() => {
    const isMade = before.current.isNaming && before.current.first !== first
    before.current = { isNaming, first }
    if (isMade) box.current?.closest('.body')?.scrollTo({ top: 0 })
  }, [isNaming, first])
  const { drag, ghost } = useDrag({ box, isOn: list.shelves !== null && !list.searched, shelfOf, drop, placeShelf: (id, onto) => void acts.placeShelf(id, onto) })
  const isEmpty = listed.length === 0 && (Boolean(list.searched) || active.length === 0)
  const [rowDrag, shelfDrag] = [drag && !drag.isShelf ? drag : null, drag?.isShelf ? drag : null]

  const nameOf = (id: string | null) => shelves.find((one) => one.id === id)?.name
  /** The group `id` comes from above `onto`: it would stand under it. */
  const isAbove = (id: string, onto: string) => shelves.findIndex((one) => one.id === id) < shelves.findIndex((one) => one.id === onto)
  const row = (rec: Rec, looks: string) => html`<${SessionRow} key=${rec.key} app=${app} rec=${rec} excerpt=${list.excerpts[rec.key]} sought=${sought} looks=${`${looks} ${rowDrag?.key === rec.key ? 'shelf-gone' : ''}`.trim()} />`
  const strip = (into: string, words: string) => html`<div key=${`drop ${into}`} class=${`shelf-drop shelf-${into} ${rowDrag?.into === into ? 'shelf-into' : ''}`} data-drop=${into}>${words}</div>`

  /** All in one row of siblings: a row that goes to another group is the same row there. */
  const drawnShelf = ({ name: id, keys }: Grouped): Child[] => {
    const looks = rowDrag?.into === id ? 'shelf-into' : shelfDrag?.key === id ? 'shelf-gone' : ''
    // Where the dragged group would stand: a line over this one, or under the last of what is drawn of it.
    const side = shelfDrag?.into === id ? (isAbove(shelfDrag.key, id) ? 'shelf-under' : 'shelf-over') : null
    const isFolded = state.foldedShelves.includes(id)
    const body = isFolded ? [] : keys.length === 0 ? [html`<div key=${`none in ${id}`} class=${`shelf-empty ${side === 'shelf-under' ? side : looks}`} data-shelf=${id}>还没有会话，拖一个进来</div>`] : recs(keys).map((rec, at) => row(rec, `shelf-row ${side === 'shelf-under' && at === keys.length - 1 ? side : looks}`))
    return [
      html`<${ShelfHead} key=${`shelf ${id}`} app=${app} id=${id} name=${nameOf(id)} recs=${recs(keys)} looks=${side === 'shelf-over' || (side && isFolded) ? side : looks} />`,
      ...body
    ]
  }
  const drawn = ({ name, keys }: Grouped) => {
    const shown = name === RUNNING && !state.allRunning ? keys.slice(0, RUNNING_SHOWN) : keys
    return [
      name && html`<${Group} key=${`team ${name}`} title=${name} />`,
      ...recs(shown).map((rec) => row(rec, '')),
      keys.length > shown.length && html`<${Further} key="more" count=${keys.length - shown.length} onPress=${acts.toggleAllRunning} />`
    ]
  }
  return html`
    <div class=${[isOutdated && 'outdated', drag && 'shelf-moving'].filter(Boolean).join(' ')} ref=${box}>${[
      rowDrag && strip(NEW, '拖到这里，新建一个分组'),
      isNaming && html`<${ShelfNaming} key="new shelf" app=${app} />`,
      ...own.filter(({ name }) => nameOf(name) !== undefined).flatMap(drawnShelf),
      rowDrag && shelfOf(rowDrag.key) && strip(REST, `拖到这里，移出“${nameOf(shelfOf(rowDrag.key))}”`),
      ...(isEmpty ? [html`<${NothingFound} key="nothing" app=${app} searched=${list.searched} />`] : groups.flatMap(drawn))
    ]}</div>
    ${rowDrag && records[rowDrag.key] && html`<div class="shelf-ghost" ref=${ghost}><b class="cut">${titleOf(records[rowDrag.key])}</b>${wouldBe(rowDrag.into, nameOf(rowDrag.into), nameOf(shelfOf(rowDrag.key)))}</div>`}
    ${shelfDrag && html`<div class="shelf-ghost" ref=${ghost}><b class="cut">${nameOf(shelfDrag.key)}</b>${shelfDrag.into === null ? '松手就放回原处' : `松手就放到“${nameOf(shelfDrag.into)}”${isAbove(shelfDrag.key, shelfDrag.into) ? '下面' : '上面'}`}</div>`}
    ${state.older.failure && html`<${Problem} what="更早的会话没读到" why=${state.older.failure.text} />`}
    ${(list.isCut || state.older.reading || state.older.failure) && html`<div class="pad mt8"><button class="link small" disabled=${state.older.reading} onClick=${acts.showOlder}>${state.older.reading ? '正在读取…' : '更早的会话'}</button></div>`}`
}

/** What letting go of it here comes to. `from`: the group that it is in. */
function wouldBe(into: string | null, name: string | undefined, from: string | undefined): string {
  if (into === NEW) return '松手就新建一个分组，把它放进去'
  if (into === REST) return `松手就移出“${from}”`
  return name === undefined ? '松手就放回原处' : `松手就放进“${name}”`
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
function SessionRow({ app, rec, excerpt, sought, looks }: { app: App; rec: Rec; excerpt?: string; sought: string[]; looks: string }) {
  const { state, acts } = app
  const { key } = rec
  const found = excerpt && markedText(around(excerpt, sought), sought).map(({ text, hit }) => (hit ? html`<mark>${text}</mark>` : text))
  // Where the groups are not drawn, a row says in which it is.
  const shelf = sought.length > 0 && state.team.value?.shelves?.find(({ id }) => id === rec.shelf)
  const facts = [rec.mine ? '你' : rec.owner, rec.project, rec.agent.name, rec.note && `原名“${rec.title}”`, shelf && `在“${shelf.name}”里`].filter(Boolean).join(' · ')
  const isNamed = state.shelfField?.kind === 'note' && state.shelfField.key === key
  const onlyRead = isOnlyRead(rec) && html` · <span title=${`${rec.owner} 只让你看。要往里发话，请他在共享设置里选“${ROLES.edit.label}”。`}>只能看</span>`
  const isOpen = state.open === key
  return html`
    <${Row} id=${key} isOn=${isOpen} isNew=${!isOpen && hasNews(rec, state)} looks=${looks} title=${titleOf(rec)} marks=${html`<${DraftMark} app=${app} rec=${rec} /><${TerminalMark} rec=${rec} />`} at=${state.showing.includes(key) ? OPENING : ago(rec.updatedAt, state.now)} open=${() => acts.openSession(key)} menu=${menuOn({ kind: 'session', key, where: 'team' }, state.menu)}
      field=${isNamed && html`<${ShelfField} app=${app} label="备注" hint=${`备注，空着就用原名“${rec.title}”`} most=${60} />`} isFaint=${isAway(rec)} lead=${html`<${Avatar} id=${rec.ownerId} name=${rec.owner} isPale online=${!isAway(rec)} />`} sub=${found ? html`<div title=${excerpt}>${found}</div><div>${facts}${onlyRead}</div>` : html`${facts}${onlyRead}`}
      is=${html`<${HowItIs} rec=${rec} />`} quick=${rec.canOpen && html`<${OfferButton} offer=${takingOver(app, rec)} />`}
      below=${!isOpen && state.notShown[key] && html`<${NotDone} what="没有打开" failure=${state.notShown[key]} />`} />`
}
