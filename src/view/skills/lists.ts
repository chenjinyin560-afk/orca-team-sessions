/** The lists of the page 技能, skills and MCP servers in one: what is on this computer, what the team has, and what an administrator looks after; with the search over them, and what can be done with several. */
import type { Suggestion } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, type Child } from '../lib/preact-htm.mjs'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { Avatar } from '../parts/avatar'
import { Check } from '../parts/icons'
import { MenuButton } from '../parts/pop'
import { SearchBox } from '../parts/search-box'
import { keyOfBeside, type Own } from '../shell/page'
import { Switch } from '../shell/switch'
import { Group, Row } from '../ui/list'
import { Hint, Nothing, Problem, Tag, Waiting } from '../ui/states'
import type { SkillsActs } from './acts'
import { withInstalled } from './menus'
import { isAdminIn, isServer, KINDS, kindOf, localOf, teamOf, waitingOf, type Filter, type Local, type Shared, type Side, type SkillsState } from './state'
import { canRemove, giveWord, marksOf, marksOfShared, ofTeam, returnedWords, suggestedWhat, whose, wordFor, type Mark } from './words'

type Mine = Own<SkillsState, SkillsActs>
type Given = { app: App; own: Mine; half: string }

/** How often the page asks again while it is on screen: the worker looks for changes of the files only for so long after it was asked. */
const ASK_EVERY = 60_000
/** What lies in a project is one's own as well. */
const GROUPS = [{ ids: ['own', 'can', 'shared'], name: '你自己的' }, { ids: ['team'], name: '团队的' }, { ids: ['source'], name: '从别处装来的' }]
const FILTERS: { id: Filter; name: string }[] = [{ id: 'all', name: '全部' }, { id: 'skill', name: wordFor('skill') }, { id: 'mcp', name: wordFor('mcp') }]

export const KindSign = ({ kind }: { kind: string }) => (kind === 'mcp'
  ? html`<span class="skills-sign"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" /></svg></span>`
  : html`<span class="skills-sign"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16v4M17 18h4" /></svg></span>`)
/** Under what it does: who shared it, and how it is. Of what the team provides itself one of the marks says whose it is. */
const Below = ({ shared, marks }: { shared?: Shared; marks: Mark[] }) => html`
  ${shared && !shared.isTeams && html`<span class="muted anywhere">${whose(shared)}</span>`}
  ${marks.map(({ text, tone }) => html`<${Tag} key=${text} tone=${tone}>${text}<//>`)}`

// ----- which there are -----

const matches = (find: string, one: { name: string; title?: string; about: string; owner?: string; by?: Local['by'] | Shared['by'] }) => {
  const words = find.trim().toLowerCase()
  return words === '' || [one.name, one.title ?? '', one.about, one.owner ?? '', typeof one.by === 'object' ? one.by?.name ?? '' : ''].some((text) => text.toLowerCase().includes(words))
}
const ofFilter = ({ filter }: SkillsState) => KINDS.filter((kind) => filter === 'all' || filter === kind)
const localsIn = (state: SkillsState): Local[] => ofFilter(state).flatMap((kind) => localOf(state, kind)).filter((one) => matches(state.find, one))
/** What the team provides itself stands first. */
const teamIn = (state: SkillsState): Shared[] => ofFilter(state).flatMap((kind) => teamOf(state, kind)).filter((one) => matches(state.find, one)).toSorted((one, other) => Number(other.isTeams) - Number(one.isTeams))
/** An administrator can take several out of the team at once; for whoever else it is about installing them. What the team provides itself is in no choice. */
const canPick = (one: Shared, isAdmin: boolean) => !one.isTeams && (isAdmin || one.here === 'no')

// ----- over the list -----

export function Head({ own, half }: Given) {
  const { state, acts } = own
  const { find, filter, isPicking, said } = state
  const side = half as Side
  const word = side === 'team' ? '搜团队的：名字、做什么、分享者' : '搜这台电脑上的'
  return html`
    ${side !== 'admin' && html`
      <div class="row gap6 mt8">
        <${SearchBox} name=${word} hint=${word} words=${find} isSearching=${false} onType=${(words: string) => acts.find(words)} onEnter=${() => {}} />
        ${side === 'team' && teamIn(state).some((one) => canPick(one, isAdminIn(state))) && html`<button class="btn" aria-pressed=${isPicking} onClick=${isPicking ? acts.stopPicking : acts.startPicking}>${isPicking ? '不选了' : '选几个'}</button>`}
      </div>
      <div class="mt8"><${Switch} label="技能还是 MCP" small halves=${FILTERS} value=${filter} pick=${acts.narrow} /></div>`}
    ${side === 'local' && html`<${LocalBar} own=${own} />`}
    ${side === 'team' && html`<${TeamBar} own=${own} />`}
    ${said && html`<div role="status"><${Hint} act=${said.way && html`<button class="btn sm" onClick=${() => { acts.unsay(); said.way!.act() }}>${said.way.name}</button>`}>${said.text}<//></div>`}`
}

/** What can be done with those that are chosen, each with how many. `onClose`: where no other button over the list ends the choosing. */
function Bar({ count, onClose, children }: { count: number; onClose?: () => void; children?: Child }) {
  return html`<div class="skills-bar" role="region" aria-label="选了的"><span class="small muted">选了 ${count} 个</span><div class="skills-acts">${children}${onClose && html`<button class="btn sm ghost" onClick=${onClose}>不选了</button>`}</div></div>`
}
const Several = ({ name, of, act, isMain = false }: { name: string; of: unknown[]; act: () => void; isMain?: boolean }) => of.length > 0 && html`<button class=${`btn sm ${isMain ? 'pri' : ''}`} onClick=${act}>${name} ${of.length} 个</button>`

function LocalBar({ own: { state, acts } }: { own: Mine }) {
  const all = KINDS.flatMap((kind) => localOf(state, kind)).filter(({ key }) => state.picked.includes(key))
  if (all.length === 0) return null
  const isAdmin = isAdminIn(state)
  const [update, share, remove] = [all.filter((one) => one.state === 'update'), all.filter((one) => ['none', 'changed', 'returned'].includes(one.state)), all.filter(canRemove)]
  const stop = isAdmin ? all.filter((one) => ['shared', 'changed'].includes(one.state)) : []
  return html`
    <${Bar} count=${all.length} onClose=${acts.stopPicking}>
      <${Several} name="更新" of=${update} act=${() => void acts.updateMany(update.flatMap(({ id }) => id ?? []))} />
      <${Several} name=${giveWord(isAdmin, share.length > 0 && share.every((one) => one.state === 'changed'))} of=${share} act=${() => void acts.shareNow(share.map(({ key }) => key))} isMain />
      <${Several} name="下架" of=${stop} act=${() => acts.takeOff(stop.flatMap(({ id }) => id ?? []))} />
      <${Several} name="卸载" of=${remove} act=${() => void acts.removeMany(remove.map(({ key }) => key))} />
    <//>`
}

function TeamBar({ own: { state, acts } }: { own: Mine }) {
  const { isPicking, picked } = state
  const all = teamIn(state)
  if (isPicking) {
    const chosen = all.filter(({ id }) => picked.includes(id))
    const missing = chosen.filter(({ here }) => here === 'no')
    return html`
      <${Bar} count=${chosen.length}>
        ${isAdminIn(state) && html`<${Several} name="下架" of=${chosen} act=${() => acts.takeOff(chosen.map(({ id }) => id))} />`}
        <${Several} name="安装" of=${missing} act=${() => void acts.installMany(missing.map(({ id }) => id))} isMain />
      <//>`
  }
  const updates = all.filter(({ here }) => here === 'update')
  return updates.length > 1 && html`<div class="skills-bar"><span class="small muted">${updates.length} 个有新版</span><div class="skills-acts"><button class="btn sm" onClick=${() => void acts.updateMany(updates.map(({ id }) => id))}>全部更新</button></div></div>`
}

// ----- the lists -----

export function Body({ app, own, half }: Given) {
  const { state, acts } = own
  useEffect(() => {
    const asking = setInterval(() => acts.heard(), ASK_EVERY)
    return () => clearInterval(asking)
  }, [])
  const reads = [state.skills, state.servers]
  const bad = reads.find(({ failure }) => failure)
  const isNothingRead = reads.every(({ value }) => value === null)
  const problem = bad && html`
    <${Problem} what=${isNothingRead ? '技能列表没读出来' : '没有读全，下面可能是旧的'} why=${bad.failure!.text}><button class="btn sm" disabled=${reads.some(({ reading }) => reading)} onClick=${() => void acts.read()}>重新读取</button><//>`
  if (isNothingRead) return problem || html`<${Waiting} rows=${6} what="技能" />`
  const List = half === 'admin' && isAdminIn(state) ? AdminList : half === 'team' ? TeamList : LocalList
  return html`${problem}<${List} app=${app} own=${own} />`
}

/** Where nothing fits what is looked for, the way back is one press. */
function NotFound({ own: { state: { find }, acts } }: { own: Mine }) {
  return html`<${Nothing} title=${find ? `没有找到“${find}”` : '这一类还没有'} act=${html`<button class="btn sm" onClick=${() => { acts.find(''); acts.narrow('all') }}>看全部</button>`} />`
}

/** Beside a row, to choose it with others. */
const Box = ({ isOn, name, onPress }: { isOn: boolean; name: string; onPress: () => void }) => html`<button class=${`skills-box ${isOn ? 'on' : ''}`} role="checkbox" aria-checked=${isOn} aria-label=${`选中 ${name}`} onClick=${onPress}>${isOn && html`<${Check} />`}</button>`

/** What a row opens, and whether that is what is open now. */
function besideOf(app: App, what: string, id: string) {
  const key = keyOfBeside({ page: 'skills', kind: what, id })
  return { key, isOn: app.state.beside.some((one) => keyOfBeside(one) === key) }
}

function LocalList({ app, own }: { app: App; own: Mine }) {
  const { state, acts } = own
  if (KINDS.every((kind) => localOf(state, kind).length === 0)) {
    return html`<${Nothing} icon=${html`<${KindSign} kind="skill" />`} title="这台电脑上还没有技能" act=${html`<button class="btn sm pri" onClick=${() => acts.show('team')}>去团队里找</button>`}>去“团队”里装一个，或者在 Orca 里让 AI 帮你写一个。<//>`
  }
  const all = localsIn(state)
  if (all.length === 0) return html`<${NotFound} own=${own} />`
  return GROUPS.map(({ ids, name }) => {
    const rows = all.filter(({ group }) => ids.includes(group)).toSorted((one, other) => Number(other.state === 'update') - Number(one.state === 'update') || ids.indexOf(one.group) - ids.indexOf(other.group) || one.name.localeCompare(other.name))
    return rows.length > 0 && html`<${Group} key=${name} title=${name} count=${rows.length} />${rows.map((one) => html`<${LocalRow} key=${one.key} app=${app} own=${own} one=${one} />`)}`
  })
}

function LocalRow({ app, own: { state, acts }, one }: { app: App; own: Mine; one: Local }) {
  const what = `${kindOf(one)} local`
  const { key, isOn } = besideOf(app, what, one.key)
  const shared = one.id ? teamOf(state, kindOf(one)).find(({ id }) => id === one.id) : undefined
  const [title, doing] = [one.title ?? one.name, state.doing[one.key] ?? (one.id && state.doing[one.id])]
  const marks = marksOf(one, shared)
  const from = one.group === 'team' ? shared : undefined
  return html`
    <${Row} id=${key} isOn=${isOn} open=${() => acts.open(what, one.key)} lead=${html`<${KindSign} kind=${kindOf(one)} />`} title=${title}
      sub=${one.about || (isServer(one) ? one.line : '') || undefined}
      below=${(doing || from || marks.length > 0) && html`${doing ? html`<${Tag} isGoingOn>${doing}<//>` : html`<${Below} shared=${from} marks=${marks} />`}${one.state === 'returned' && html`<span class="muted anywhere">${returnedWords(one)}</span>`}`}
      acts=${html`<${Box} isOn=${state.picked.includes(one.key)} name=${title} onPress=${() => acts.pick(one.key)} />`} />`
}

function TeamList({ app, own }: { app: App; own: Mine }) {
  const { state, acts } = own
  if (KINDS.every((kind) => teamOf(state, kind).length === 0)) {
    return html`<${Nothing} icon=${html`<${KindSign} kind="skill" />`} title="团队里还没有技能" act=${html`<button class="btn sm pri" onClick=${() => acts.show('local')}>去本机看看</button>`}>${isAdminIn(state) ? '在“本机”里把自己写的发布给团队，大家就能装。' : '在“本机”里把自己写的提给管理员，发布以后大家就能装。'}<//>`
  }
  const all = teamIn(state)
  return all.length === 0 ? html`<${NotFound} own=${own} />` : all.map((one) => html`<${TeamRow} key=${one.id} app=${app} own=${own} one=${one} />`)
}

/** The one thing to do with it on this computer; nothing where it is there already. */
export function HereButton({ own: { state, acts }, one, look = 'btn sm' }: { own: Mine; one: Shared; look?: string }) {
  const doing = state.doing[one.id]
  if (one.here === 'no') return html`<button class=${look} disabled=${Boolean(doing)} onClick=${() => acts.openInstall(one)}>${doing ?? (isServer(one) ? '添加' : '安装')}</button>`
  if (one.here === 'update') return html`<button class=${look} disabled=${Boolean(doing)} onClick=${() => void acts.updateNow(one.id)}>${doing ?? '更新'}</button>`
  return null
}

function TeamRow({ app, own, one }: { app: App; own: Mine; one: Shared }) {
  const { state, acts } = own
  const what = `${kindOf(one)} team`
  const { key, isOn } = besideOf(app, what, one.id)
  const choice = canPick(one, isAdminIn(state)) && html`<${Box} isOn=${state.picked.includes(one.id)} name=${one.title} onPress=${() => acts.pick(one.id)} />`
  return html`
    <${Row} id=${key} isOn=${isOn} open=${() => acts.open(what, one.id)} lead=${html`<${KindSign} kind=${kindOf(one)} />`} title=${one.title} sub=${one.about || (isServer(one) ? one.line : '') || undefined}
      below=${html`<${Below} shared=${one} marks=${marksOfShared(one)} />`}
      acts=${state.isPicking ? choice : ['no', 'update'].includes(one.here) ? html`<${HereButton} own=${own} one=${one} />` : html`<${Installed} own=${own} one=${one} />`} />`
}

/** That it is here, and behind that the way to be rid of it. */
function Installed({ own, one }: { own: Mine; one: Shared }) {
  const entries = withInstalled(own, one)
  return entries.length === 0 ? html`<span class="small muted">已安装</span>`
    : html`<${MenuButton} label="已安装，点开可以卸载" look="btn sm ghost" items=${() => entries}>已安装 ▾<//>`
}

// ----- what an administrator looks after -----

function AdminList({ app, own }: { app: App; own: Mine }) {
  const { state, acts } = own
  const waiting = KINDS.flatMap((kind) => waitingOf(state, kind))
  const team = KINDS.flatMap((kind) => teamOf(state, kind))
  const ended = [...(state.skills.value?.ended ?? []).map((one) => ({ ...one, kind: 'skill' })), ...(state.servers.value?.ended ?? []).map((one) => ({ ...one, kind: 'mcp' }))]
  return html`
    <${Group} title="等你看的提议" count=${waiting.length} />
    ${waiting.length === 0 ? html`<${Nothing} title="没有等你看的提议">成员在“本机”里把自己的提给你时，会出现在这里。<//>` : waiting.map((one) => html`<${WaitingRow} key=${one.id} app=${app} acts=${acts} one=${one} />`)}
    <${Group} title="团队里的" count=${team.length} />
    ${team.map((one) => {
      const what = `${kindOf(one)} team`
      const { key, isOn } = besideOf(app, what, one.id)
      return html`<${Row} key=${one.id} id=${key} isOn=${isOn} open=${() => acts.open(what, one.id)} lead=${html`<${KindSign} kind=${kindOf(one)} />`} title=${one.title} below=${html`<${Below} shared=${one} marks=${one.isTeams ? [ofTeam] : []} />`} menu=${menuOn({ kind: 'page', page: 'skills', what: `${what} ${one.id}` }, app.state.menu)} />`
    })}
    ${ended.length > 0 && html`
      <${Group} title="下架了的" count=${ended.length} />
      ${ended.map(({ id, title, by, why, at, kind }) => html`
        <div key=${id} class="item plain u-row"><span class="u-lead"><${KindSign} kind=${kind} /></span><div class="u-words"><div class="t">${title}</div><div class="u-sub">${[by, ago(at, app.state.now), why].filter(Boolean).join(' · ')}</div></div>
          <div class="u-acts"><button class="btn sm" disabled=${Boolean(state.doing[id])} onClick=${() => void acts.again(id, title)}>${state.doing[id] ?? '重新放回团队'}</button></div></div>`)}`}`
}

function WaitingRow({ app, acts, one }: { app: App; acts: SkillsActs; one: Suggestion }) {
  const what = 'suggestion admin'
  const { key, isOn } = besideOf(app, what, one.id)
  return html`
    <${Row} id=${key} isOn=${isOn} open=${() => acts.open(what, one.id)} lead=${one.by ? html`<${Avatar} id=${one.by.id} name=${one.by.name} />` : html`<${KindSign} kind=${one.kind} />`} title=${one.title} at=${ago(one.at, app.state.now)}
      sub=${`${one.by ? `${one.by.name} ` : ''}${suggestedWhat(one)}${one.why && `：${one.why}`}`} />`
}
