/** The two lists of the page 技能, of skills and of MCP servers alike: what is on this computer, and what the team shares; with the box over them, and the choosing of many. */
import type { Kind, Rest, Suggestion, TeamSkill } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState, type Child } from '../lib/preact-htm.mjs'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { Avatar } from '../parts/avatar'
import { GroupHead } from '../parts/group-head'
import { Chevron, Cross } from '../parts/icons'
import { Empty, Reading } from '../parts/reading'
import { pressed } from '../parts/rows'
import { SearchBox } from '../parts/search-box'
import { keyOfBeside, type Own } from '../shell/page'
import { Switch } from '../shell/switch'
import type { SkillsActs } from './acts'
import { adminsIn, isAdminIn, isServer, kindOf, localOf, teamOf, waitingOf, type Local, type Shared, type SkillsState } from './state'
import { SplitButton, Where } from './where'
import { canRemove, deciders, factsOf, giveWord, hereMark, howWords, markOf, people, suggestedWhat, whose, wordIn } from './words'

type Mine = Own<SkillsState, SkillsActs>
type Given = { app: App; own: Mine; half: string }

/** How often the page asks again while it is on screen: the worker looks for changes of the files only for so long after it was asked. */
const ASK_EVERY = 60_000
/** Both are one's own: what lies in a project says so in its row. */
const GROUPS = [{ ids: ['own', 'can'], name: '你自己的' }, { ids: ['shared'], name: '你写的，团队在用' }, { ids: ['team'], name: '团队的' }, { ids: ['source'], name: '从别处装来的' }]

/** Under it stands for whom and where all that were chosen go, as under the row of one. */
const MANY = 'many'

const Moon = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" /></svg>`
const Check = () => html`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg>`
const Tag = ({ mark }: { mark: { text: string; tone: string } | null }) => mark && html`<span class=${`skills-tag ${mark.tone}`}>${mark.text}</span>`

// ----- over the list -----

/** Beside 技能 | MCP: this computer or the team, each with how many there are. */
export function Tools({ own: { state, acts }, half }: Given) {
  const kind = kindOf(half)
  const count = (all: unknown[], isRead: boolean) => (isRead ? ` ${all.length}` : '')
  const isRead = (kind === 'mcp' ? state.servers : state.skills).value !== null
  return html`<${Switch} label="本机还是团队" value=${state.side} pick=${acts.show} halves=${[{ id: 'local', name: `本机${count(localOf(state, kind), isRead)}` }, { id: 'team', name: `团队${count(teamOf(state, kind), isRead)}` }]} />`
}

const isLocal = (one: Local | Shared): one is Local => 'group' in one
const idOf = (one: Local | Shared) => (isLocal(one) ? one.key : one.id)
/** Of the team, what is here already or one's own needs no installing; an administrator can end several at once. What the team provides itself is in no choice: everybody has it. */
const canPick = (one: Local | Shared, isAdmin: boolean) => (isLocal(one) ? one.state !== 'taken' : !one.isTeams && (isAdmin || one.here === 'no'))
/** Without what the team provides itself: that stands over them, in both lists. */
const withoutTeams = (all: Local[], team: Shared[]) => all.filter(({ id }) => !team.some((one) => one.isTeams && one.id === id))

export function Head({ own: { state, acts }, half }: Given) {
  const kind = kindOf(half)
  const { side, find, picking, picked, said } = state
  const can = (side === 'local' ? withoutTeams(localOf(state, kind), teamOf(state, kind)) : teamOf(state, kind)).filter((one) => canPick(one, isAdminIn(state)) && matches(find)(one)).map(idOf)
  return html`
    ${kind === 'mcp' && html`<div class="tiny muted inset mt4">让 AI 连上别的系统用的工具</div>`}
    ${picking ? html`
      <div class="row gap6 mt8 skills-picking">
        <button class="icon" title="退出选择" aria-label="退出选择" onClick=${acts.stopPicking}><${Cross} /></button>
        <span class="grow">已选择 ${picked.length} 个</span>
        <button class="link small" disabled=${picked.length === can.length} onClick=${() => acts.pickAll(can)}>选择全部 ${can.length} 个</button>
        <button class="link small" disabled=${picked.length === 0} onClick=${() => acts.pickAll([])}>清除</button>
      </div>` : html`
      <div class="row gap6 mt8">
        <${SearchBox} name=${`搜${wordIn(kind)}`} hint=${`搜${wordIn(kind)}`} words=${find} isSearching=${false} onType=${(words: string) => acts.find(words)} onEnter=${() => {}} />
        ${can.length > 0 && html`<button class="btn" onClick=${acts.startPicking}>选择</button>`}
      </div>`}
    ${said && html`
      <div class="note info skills-said" role="status"><span class="grow">${said.text}</span>
        ${said.ways.map(({ name, act }) => html`<button key=${name} class="link" onClick=${() => { acts.unsay(); act() }}>${name}</button>`)}</div>`}`
}

const matches = (find: string) => (one: { name: string; title?: string; about: string; owner?: string; by?: Local['by'] | Shared['by'] }) => {
  const words = find.trim().toLowerCase()
  return words === '' || [one.name, one.title ?? '', one.about, one.owner ?? '', typeof one.by === 'object' ? one.by?.name ?? '' : ''].some((text) => text.toLowerCase().includes(words))
}

// ----- the lists -----

export function Body({ app, own, half }: Given) {
  const { state, acts } = own
  const kind = kindOf(half)
  useEffect(() => {
    const asking = setInterval(() => acts.heard(), ASK_EVERY)
    return () => clearInterval(asking)
  }, [half])
  const isMcp = kind === 'mcp'
  return html`
    <${Reading} read=${isMcp ? state.servers : state.skills} what=${`这台电脑上的${wordIn(kind)}`} retry=${isMcp ? acts.readServers : acts.readSkills}>${() => (
      state.side === 'local' ? html`<${LocalList} app=${app} own=${own} kind=${kind} />` : html`<${TeamList} app=${app} own=${own} kind=${kind} />`
    )}<//>
    ${state.picking && html`<${PickBar} own=${own} kind=${kind} />`}`
}

const Nothing = ({ own: { state: { find }, acts } }: { own: Mine }) => html`<${Empty} title=${`没有找到“${find}”`}><div class="mt12"><button class="btn sm" onClick=${() => acts.find('')}>看全部</button></div><//>`

function LocalList({ app, own, kind }: { app: App; own: Mine; kind: Kind }) {
  const { state, acts } = own
  const team = teamOf(state, kind)
  const all = withoutTeams(localOf(state, kind), team)
  const provided = !state.picking && html`<${TeamsOwn} app=${app} own=${own} kind=${kind} />`
  const rest = (kind === 'mcp' ? state.servers.value?.rest : state.skills.value?.rest) ?? []
  const found = all.filter(matches(state.find))
  const updates = all.filter((one) => one.state === 'update')
  if (all.length === 0) {
    return html`
      ${provided}
      <${Empty} title=${`这台电脑上还没有${wordIn(kind)}`}>团队的在“团队”里，装一个就能用。<div class="mt12"><button class="btn sm" onClick=${() => acts.show('team')}>看团队的</button></div><//>
      <${RestLine} own=${own} rest=${rest} kind=${kind} />`
  }
  if (found.length === 0) return html`<${Nothing} own=${own} />`
  return html`
    ${provided}
    ${kind === 'skill' && updates.length > 0 && !state.picking && !state.find && html`<div class="note info row gap6 mt4 skills-over"><span class="grow">${updates.length} 个有新版</span><button class="btn sm" onClick=${acts.updateAll}>全部更新</button></div>`}
    ${GROUPS.flatMap(({ ids, name }) => {
      // Of one's own, those that lie at home come before those in projects, which can be many.
      const rows = found.filter(({ group }) => ids.includes(group)).toSorted((one, other) => ids.indexOf(one.group) - ids.indexOf(other.group) || Number(other.state === 'update') - Number(one.state === 'update') || one.name.localeCompare(other.name))
      const id = `${kind} ${name}`
      const isFolded = state.folded.includes(id) && !state.find
      return rows.length === 0 ? [] : [html`<${GroupHead} key=${id} title=${name} count=${rows.length} isFolded=${isFolded} onToggle=${() => acts.toggleGroup(id)} />`, ...(isFolded ? [] : rows.map((one) => html`<${LocalRow} key=${one.key} app=${app} own=${own} one=${one} kind=${kind} />`))]
    })}
    ${!state.picking && !state.find && html`<${RestLine} own=${own} rest=${rest} kind=${kind} />`}`
}

/** What everybody has anyway takes one small line, and is told when somebody asks. */
function RestLine({ own: { state, acts }, rest, kind }: { own: Mine; rest: Rest[]; kind: Kind }) {
  if (rest.length === 0) return null
  const words = kind === 'skill' ? '是 Orca 和插件自带的，大家都有' : rest.every(({ why }) => why.startsWith('跟着你的 Claude 账号走')) ? '跟着你的 Claude 账号走，同事在自己的账号里接' : '给不了别人'
  return html`
    <div class="small muted inset mt12">另有 ${rest.length} 个${words} · <button class="link small" aria-expanded=${state.isRestOpen} onClick=${acts.toggleRest}>${state.isRestOpen ? '收起' : '看'}</button>
      ${state.isRestOpen && html`<div class="mt4">${rest.map(({ name, about, why }, nth) => html`<div key=${nth} class="anywhere"><span class="mono">${name}</span>　${kind === 'mcp' ? why : about || why}</div>`)}</div>`}
    </div>`
}

function Box({ isOn }: { isOn: boolean }) {
  return html`<span class=${`skills-box ${isOn ? 'on' : ''}`} aria-hidden="true">${isOn && html`<${Check} />`}</span>`
}

function LocalRow({ app, own, one, kind }: { app: App; own: Mine; one: Local; kind: Kind }) {
  const { state, acts } = own
  const { picking, picked, choosing, doing } = state
  const isOn = picked.includes(one.key)
  const beside = { page: 'skills' as const, kind: `${kind} local`, id: one.key }
  const isCurrent = app.state.beside.some((each) => keyOfBeside(each) === keyOfBeside(beside))
  const press = () => (picking ? canPick(one, false) && acts.pick(one.key) : acts.open(kind, 'local', one.key))
  const mark = markOf(one, teamOf(state, kind).find(({ id }) => id === one.id), deciders(adminsIn(state)))
  const isMoving = choosing?.id === one.key && choosing.isMoving
  return html`
    <div class=${`item ${isOn || isCurrent ? 'cur' : ''}`} data-key=${keyOfBeside(beside)} aria-pressed=${picking ? isOn : undefined} ...${pressed(press)} ...${menuOn({ kind: 'page', page: 'skills', what: `${kind} local ${one.key}` }, app.state.menu)}>
      ${picking && html`<${Box} isOn=${isOn} />`}
      <div class="col grow">
        <div class="row gap6"><span class="t cut grow">${one.title ?? one.name}</span>${doing[one.key] || (one.id && doing[one.id]) ? html`<span class="skills-tag">${doing[one.key] ?? doing[one.id!]}</span>` : html`<${Tag} mark=${mark} />`}</div>
        <div class="small muted cut">${one.about || (isServer(one) ? one.line : '')}</div>
        <div class="tiny muted cut" title=${factsOf(one, true)}>${one.state === 'taken' ? one.why : factsOf(one, true)}</div>
      </div>
      ${!picking && html`<${More} />`}
    </div>
    ${isMoving && html`<${Moving} own=${own} one=${one} kind=${kind} />`}`
}

/** 改装法: for whom and where one that is installed is to be from now on. */
function Moving({ own, one, kind }: { own: Mine; one: Local; kind: Kind }) {
  const { acts } = own
  const [now, setNow] = useState(one.how ?? acts.howNow())
  return html`<div class="skills-under"><${Where} own=${own} kind=${kind} value=${now} onPick=${setNow} button="就这样" onGo=${() => void acts.rearrange(one, now)} isMoving=${true} /></div>`
}

/** What the team provides itself: everybody has it, and it goes to its new version by itself. */
function TeamsOwn({ app, own, kind }: { app: App; own: Mine; kind: Kind }) {
  const { state, acts } = own
  const all = teamOf(state, kind).filter((one) => one.isTeams && matches(state.find)(one))
  if (all.length === 0) return null
  const isFolded = state.folded.includes('teams own') && !state.find
  return html`
    <${GroupHead} title="团队自带" count=${all.length} isFolded=${isFolded} onToggle=${() => acts.toggleGroup('teams own')} />
    ${!isFolded && all.map((one) => {
      const beside = { page: 'skills' as const, kind: `${kind} team`, id: one.id }
      const isNewer = isAdminIn(state) && waitingOf(state, kind).some(({ isTeams, name }) => isTeams && name === one.name)
      const mark = isNewer ? { text: '有新的一版等你发布', tone: 'warn' } : one.here === 'no' ? { text: '还没装上', tone: 'warn' } : one.here === 'edited' ? { text: '你改过', tone: '' } : { text: '人人都有', tone: 'ok' }
      const isCurrent = app.state.beside.some((each) => keyOfBeside(each) === keyOfBeside(beside))
      return html`
        <div key=${one.id} class=${`item ${isCurrent ? 'cur' : ''}`} data-key=${keyOfBeside(beside)} ...${pressed(() => acts.open(kind, 'team', one.id))} ...${menuOn({ kind: 'page', page: 'skills', what: `${kind} team ${one.id}` }, app.state.menu)}>
          <span class="tool big"><${Moon} /></span>
          <div class="col grow"><div class="row gap6"><span class="t cut grow">${one.title}</span><${Tag} mark=${mark} /></div><div class="small muted cut">${one.about}</div><div class="tiny muted cut">第 ${one.version} 版 · ${one.publisher && `${one.publisher} `}${ago(one.at, app.state.now)}发布</div></div>
          <span class="muted mid"><${Chevron} /></span>
        </div>`
    })}`
}

function TeamList({ app, own, kind }: { app: App; own: Mine; kind: Kind }) {
  const { state, acts } = own
  const all = teamOf(state, kind).filter(({ isTeams }) => !isTeams)
  const isAdmin = isAdminIn(state)
  const isPlain = !state.picking && !state.find
  const waiting = state.picking ? [] : waitingOf(state, kind).filter(matchesSuggested(state.find))
  const found = all.filter((one) => matches(state.find)(one) && (!state.picking || canPick(one, isAdmin)))
  const provided = !state.picking && html`<${TeamsOwn} app=${app} own=${own} kind=${kind} />`
  if (all.length + waiting.length === 0 && !state.find) {
    return html`${provided}<${Empty} title=${`大家还没有放${wordIn(kind)}进来`}>${isAdmin ? '在“本机”里选一个你自己的，按“发布给团队”，全团队就都能装。' : '在“本机”里选一个你自己的，提给管理员。他发布以后，全团队就都能装。'}<div class="mt12"><button class="btn sm" onClick=${() => acts.show('local')}>看本机的</button></div><//>`
  }
  if (found.length + waiting.length === 0) return html`${provided}<${Nothing} own=${own} />`
  const isFolded = (id: string) => state.folded.includes(id)
  return html`
    ${provided}
    ${waiting.length > 0 && html`
      <${GroupHead} title=${isAdmin ? '等你看' : `等 ${deciders(adminsIn(state))} 看`} count=${waiting.length} isFolded=${isFolded('waiting')} onToggle=${() => acts.toggleGroup('waiting')} />
      ${!isFolded('waiting') && waiting.map((one) => html`<${SuggestionRow} key=${one.id} app=${app} one=${one} />`)}`}
    ${isPlain && all.length > 0 && html`<${GroupHead} title="大家在用的" count=${all.length} isFolded=${isFolded(`all ${kind}`)} onToggle=${() => acts.toggleGroup(`all ${kind}`)} />`}
    ${(!isPlain || !isFolded(`all ${kind}`)) && found.map((one, nth) => html`<${TeamRow} key=${one.id} app=${app} own=${own} one=${one} kind=${kind} isFirst=${nth === 0} />`)}`
}

const matchesSuggested = (find: string) => ({ name, title, about, by }: Suggestion) => matches(find)({ name, title, about, owner: by?.name ?? '' })

function SuggestionRow({ app, one }: { app: App; one: Suggestion }) {
  const beside = { page: 'skills' as const, kind: 'suggestion team', id: one.id }
  const isCurrent = app.state.beside.some((each) => keyOfBeside(each) === keyOfBeside(beside))
  return html`
    <div class=${`item ${isCurrent ? 'cur' : ''}`} data-key=${keyOfBeside(beside)} ...${pressed(() => app.acts.openBeside(beside))}>
      ${one.by ? html`<${Avatar} id=${one.by.id} name=${one.by.name} />` : html`<span class="tool big"><${Moon} /></span>`}
      <div class="col grow"><div class="t cut">${one.title}</div><div class="small muted cut">${one.by && `${one.by.name} `}${suggestedWhat(one)}${one.why && `：${one.why}`}</div></div>
      <span class="muted mid"><${Chevron} /></span>
    </div>`
}

function TeamRow({ app, own, one, kind, isFirst }: { app: App; own: Mine; one: Shared; kind: Kind; isFirst: boolean }) {
  const { state, acts } = own
  const { picking, picked } = state
  const beside = { page: 'skills' as const, kind: `${kind} team`, id: one.id }
  const isCurrent = app.state.beside.some((each) => keyOfBeside(each) === keyOfBeside(beside))
  const isOn = picked.includes(one.id)
  const press = () => (picking ? canPick(one, isAdminIn(state)) && acts.pick(one.id) : acts.open(kind, 'team', one.id))
  const mark = hereMark(one)
  const install = () => (isServer(one) ? app.acts.openPageDialog('skills', 'addServer', { id: one.id, how: acts.howNow() }) : void acts.installNow(one as TeamSkill))
  const button: Child = mark ? html`<${Tag} mark=${mark} />` : !picking && html`<${SplitButton} own=${own} id=${one.id} name=${one.name} words=${kind === 'mcp' ? '添加' : '安装'} onPress=${install} />`
  return html`
    <div class=${`item ${isFirst ? 'first' : ''} ${isOn || isCurrent ? 'cur' : ''}`} data-key=${keyOfBeside(beside)} aria-pressed=${picking ? isOn : undefined} ...${pressed(press)} ...${menuOn({ kind: 'page', page: 'skills', what: `${kind} team ${one.id}` }, app.state.menu)}>
      ${picking && html`<${Box} isOn=${isOn} />`}
      <${Avatar} id=${one.ownerId} name=${one.owner} />
      <div class="col grow">
        <div class="row gap6"><span class="t cut grow">${one.title}</span>${button}</div>
        <div class="small muted cut">${one.about || (isServer(one) ? one.line : '')}</div>
        <div class="tiny muted cut">${[whose(one), one.needed && '人人都要有', one.lacking?.length ? `还有 ${one.lacking.length} 人没有` : !one.needed && people(one.users)].filter(Boolean).join(' · ')}</div>
      </div>
      ${!picking && html`<${More} />`}
    </div>
    ${state.choosing?.id === one.id && html`<div class="skills-under"><${Where} own=${own} kind=${kind} value=${acts.howNow()} onPick=${acts.setHow} button=${kind === 'mcp' ? '添加' : '安装'} onGo=${() => { acts.choose(one.id); install() }} /></div>`}`
}

/** While rows are chosen: what can be done with them, and with how many. It stays at the end of the page while that scrolls. */
function PickBar({ own, kind }: { own: Mine; kind: Kind }) {
  const { state, acts } = own
  const { side, picked } = state
  if (side === 'team') {
    const isOpen = state.choosing?.id === MANY
    const chosen = teamOf(state, kind).filter(({ id }) => picked.includes(id))
    const missing = chosen.filter(({ here }) => here === 'no').map(({ id }) => id)
    return html`
      <div class="skills-pickbar">
        ${isOpen && html`<${Where} own=${own} kind=${kind} value=${acts.howNow()} onPick=${acts.setHow} />`}
        <div class="row gap6">
          <button class="fold cut" aria-expanded=${isOpen} onClick=${() => acts.choose(MANY)}>${isOpen ? '▾' : '▸'} 装到：${howWords(acts.howNow(), state.choices.value)}</button>
          <span class="grow"></span>
          ${isAdminIn(state) && chosen.length > 0 && html`<button class="btn" onClick=${() => acts.takeOff(picked)}>下架 ${chosen.length} 个</button>`}
          <button class="btn pri" disabled=${missing.length === 0} onClick=${() => void acts.installMany(kind, missing)}>${kind === 'mcp' ? '添加' : '安装'}${missing.length > 0 ? ` ${missing.length} 个` : ''}</button>
        </div>
      </div>`
  }
  const all = localOf(state, kind).filter(({ key }) => picked.includes(key))
  const isAdmin = isAdminIn(state)
  const share = all.filter((one) => ['none', 'changed', 'returned'].includes(one.state))
  const stop = isAdmin ? all.filter((one) => ['shared', 'changed'].includes(one.state)) : []
  const update = all.filter((one) => one.state === 'update')
  const remove = all.filter((one) => canRemove(one, teamOf(state, kind)))
  const count = (rows: unknown[]) => (rows.length > 0 ? ` ${rows.length} 个` : '')
  return html`
    <div class="skills-pickbar">
      <div class="row gap6 wrap">
        ${stop.length > 0 && html`<button class="btn" onClick=${() => acts.takeOff(stop.flatMap(({ id }) => id ?? []))}>下架${count(stop)}</button>`}
        ${remove.length > 0 && html`<button class="btn" onClick=${async () => { acts.stopPicking(); for (const one of remove) await acts.remove(one) }}>移除${count(remove)}</button>`}
        <span class="grow"></span>
        ${update.length > 0 && html`<button class="btn" onClick=${async () => { acts.stopPicking(); for (const one of update) await acts.updateNow(one) }}>更新${count(update)}</button>`}
        <button class="btn pri" disabled=${share.length === 0} onClick=${() => void acts.shareNow(kind, share.map(({ key }) => key))}>${giveWord(isAdmin, share.length > 0 && share.every((one) => one.state === 'changed'))}${count(share)}</button>
      </div>
    </div>`
}
