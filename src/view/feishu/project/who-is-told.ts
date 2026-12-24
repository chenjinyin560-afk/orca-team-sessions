/**
 * 有变化时，告诉谁: three lines, each turned on with one press and good as it is then: one of this person's sessions, the
 * group of the iteration, an address. Each says itself what it told last. What else can be set is behind 细调.
 */
import { linkToChat, shortNumber } from '../../../feishu/project/links'
import type { Change, HookTried, InIteration, OwnPlace, SessionMode, Sub, SubEdit, Told, What } from '../../../feishu/project/protocol'
import type { App } from '../../acts'
import { html, useEffect, useLayoutEffect, useState, type Child } from '../../lib/preact-htm.mjs'
import { atTime } from '../../logic/time'
import { AgentMark } from '../../parts/agent-marks'
import { Reading } from '../../parts/reading'
import { pressed } from '../../parts/rows'
import { BesideHead } from '../../shell/beside'
import type { ProjectActs } from './acts'
import { Chat, Down, Group, LINE, Link, MenuButton, namesOf, Spin, Toggle, type MenuItem } from './parts'
import { whoIsIn, type ProjectState } from './state'

const WHAT: Record<What, string> = { new: '新指给我的', reopen: '重新打开', state: '状态变了', comment: '新评论', note: '备注改了', made: '新建的缺陷' }
const MODES: Record<SessionMode, { choice: string; about: string }> = {
  tell: { choice: '只提醒我', about: '指给我的缺陷有动静，在待办里提醒我' },
  queue: { choice: '排进会话', about: '指给我的缺陷有动静，排进会话，忙完就看' },
  fix: { choice: '直接开始修（没人看着，用你的额度）', about: '指给我的缺陷一来就开始修，修好等我看' }
}

const isAdminIn = (app: App) => app.state.status.value?.me?.isAdmin === true

type Here = { app: App; acts: ProjectActs; where: InIteration; name: string; told: Told; doing: string[] }

export function ToldBeside({ app, state, acts, id }: { app: App; state: ProjectState; acts: ProjectActs; id: string }) {
  const [space, iteration] = id.split('/')
  const who = whoIsIn(state)
  useLayoutEffect(() => { if (who !== null) void acts.readTold({ space, iteration }) }, [id, who])
  const name = state.iteration?.iteration === iteration ? state.iteration.name : state.iterations.value?.iterations.find((one) => one.id === iteration)?.name ?? ''
  const open = state.told?.iteration === iteration ? state.told : null
  return html`
    <${BesideHead} app=${app} title="有变化时，告诉谁" sub=${html`<span class="title">${name}</span>`} />
    <div class="body">
      ${open ? html`<${Reading} read=${open.told} what="告诉谁" retry=${() => acts.readTold({ space, iteration })}>${(told: Told) => html`<${Lines} app=${app} acts=${acts} where=${{ space, iteration }} name=${name} told=${told} doing=${state.doing} group=${state.defects.value?.iteration === iteration ? state.defects.value.group : null} />`}<//>`
        : html`<div class="muted small mt8" role="status">正在读取……</div>`}
    </div>`
}

function Lines(given: Here & { group: string | null }) {
  const { app, acts, told: { subs, changes, readAt, isAwake, isOver } } = given
  const { now } = app.state
  const own = subs.find(({ kind, isMine }) => kind === 'session' && isMine)
  const others = subs.filter(({ kind, isMine, on }) => kind === 'session' && !isMine && on)
  const of = (kind: Sub['kind']) => {
    const all = subs.filter((sub) => sub.kind === kind)
    return all.length > 0 ? all : [null]
  }
  return html`
    <${MySession} ...${given} sub=${own ?? null} />
    ${of('group').filter((sub) => sub || given.told.groups).map((sub) => html`<${MyGroup} key=${sub?.id ?? 'group'} ...${given} sub=${sub} />`)}
    ${of('webhook').map((sub) => html`<${MyHook} key=${sub?.id ?? 'hook'} ...${given} sub=${sub} />`)}
    ${others.length > 0 && html`<div class="tiny muted inset mt8">${others.map(({ who }) => who.name).join('、')} 的会话也在听，只听指给他们自己的。</div>`}
    <div class="sec">今天的变化<span class="grow"></span><span class="tiny muted feishu-plain">${isOver ? '迭代结束了，不再看' : readAt === null ? '开了以后，5 分钟看一次' : isAwake ? `5 分钟看一次，上次 ${atTime(readAt, now)}` : `没人开着 Orca，停在 ${atTime(readAt, now)}`}</span></div>
    ${changes.length === 0 ? html`<div class="small muted inset">今天还没有变化。谁改了状态、写了评论，会出现在这里。</div>` : changes.map((change) => html`<${ChangeRow} key=${change.id} acts=${acts} change=${change} space=${given.where.space} now=${now} />`)}`
}

const SAID: Record<What, (change: Change) => string> = {
  reopen: () => '退回了', new: ({ waits }) => (waits.length > 0 ? `指给了 ${namesOf(waits)}` : '指派了'), state: ({ to }) => `改成了 ${to}`, comment: () => '评论了', note: () => '改了备注', made: () => '新建了'
}
export const whatHappened = (change: Change): string => SAID[change.what](change)

function ChangeRow({ acts, change, space, now }: { acts: ProjectActs; change: Change; space: string; now: number }) {
  const ref = { space, number: change.number }
  return html`
    <div class="item feishu-change" ...${pressed(() => acts.show(ref, true))}>
      <span class="tiny muted feishu-when">${atTime(change.at, now).split(' ').at(-1)}</span>
      <div class="col grow"><div class="lines2">${change.by?.name ?? '自动规则'} ${whatHappened(change)}：${shortNumber(change.number)} ${change.title}</div></div>
      ${change.isMine && html`<button class="btn sm mid" onClick=${() => acts.handOver(ref)}>交给会话</button>`}
    </div>`
}

/** One line: who it is, what they get, and what was told last. `turn`: on or off; `look`: to where it was told. */
function Line({ acts, isAdmin, now, doing, mark, title, choices, about, sub, kind, turn, set, look, children }: {
  acts: ProjectActs; isAdmin: boolean; now: number; doing: string[]; mark: Child; title: string; choices?: () => (MenuItem | null)[]; about: string; sub: Sub | null; kind: Sub['kind']
  turn: (on: boolean) => void; set: (edit: SubEdit) => void; look?: () => void; children?: Child
}) {
  const [isOpen, setOpen] = useState(false)
  const isOn = Boolean(sub?.on)
  const mayChange = sub === null || sub.isMine || (isAdmin && kind !== 'session')
  const isBusy = doing.includes(`sub ${sub?.id ?? kind}`)
  return html`
    <div class="item plain feishu-line">
      ${mark}
      <div class="col grow">
        <div class="row gap6">
          <div class="row gap4 grow"><span class="t cut" title=${title}>${title}</span>${choices && mayChange && html`<${MenuButton} label="换一个" side="left" items=${choices}><${Down} /><//>`}</div>
          <${Toggle} on=${isOn} label=${title} isBusy=${isBusy} disabled=${!mayChange} onChange=${turn} />
        </div>
        <div class="small muted">${about}</div>
        ${sub && !isOn && kind !== 'session' && mayChange && html`<div class="tiny muted mt4">关着，不再发。<button class="link tiny" disabled=${isBusy} onClick=${() => acts.removeSub(sub.id)}>删掉</button></div>`}
        ${sub && isOn && html`
          <div class="row gap6 tiny muted mt4 wrap">
            ${sub.failed ? html`
              <span class="dangerfg feishu-whole">发不过去，从 ${atTime(sub.failed.since, now)} 起：${sub.failed.why}${sub.failed.missed > 0 ? `。漏了 ${sub.failed.missed} 件` : ''}</span>
              ${mayChange && html`<button class="btn sm" disabled=${doing.includes(`again ${sub.id}`)} onClick=${() => acts.sendAgain(sub.id)}>${doing.includes(`again ${sub.id}`) ? '正在发…' : '现在再发'}</button>`}`
              : sub.last ? html`<span class=${sub.last.isUnsure ? 'feishu-whole' : ''}>${atTime(sub.last.at, now)} ${sub.last.count > 0 ? `说了 ${sub.last.count} 件事` : '试过一条'}${sub.last.isUnsure ? '，飞书没有回话，不知道到了没有，去群里看一眼' : ''}</span>${look && html`<button class="link tiny" onClick=${look}>看一眼</button>`}`
                : html`<span>从现在起。</span>${kind !== 'session' && mayChange && html`<button class="link tiny" disabled=${doing.includes(`try ${sub.id}`)} onClick=${() => acts.trySub(sub.id, '发过去了，去看一眼。')}>先发一条试试</button>`}`}
            <span class="grow"></span>
            ${mayChange ? html`<button class="link tiny" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : '细调'}</button>` : html`<span>${sub.who.name} 开的</span>`}
          </div>
          ${isOpen && html`<${Tune} sub=${sub} set=${set} isBusy=${isBusy} />`}`}
        ${children}
      </div>
    </div>`
}

function Tune({ sub, set, isBusy }: { sub: Sub; set: (edit: SubEdit) => void; isBusy: boolean }) {
  const isSession = sub.kind === 'session'
  const whats = (Object.keys(WHAT) as What[]).filter((what) => what !== 'made' || !isSession)
  const flip = (what: What) => set({ what: sub.what.includes(what) ? sub.what.filter((one) => one !== what) : [...sub.what, what] })
  const one = (name: string, key: 'everyones' | 'merged' | 'quiet') => html`<div class="row gap6 mt8"><span class="small grow">${name}</span><${Toggle} on=${sub[key]} label=${name} isBusy=${isBusy} onChange=${(on: boolean) => set({ [key]: on })} /></div>`
  return html`
    <div class="feishu-tune">
      <div class="row gap6 wrap">${whats.map((what) => html`<button key=${what} class=${`chip ${sub.what.includes(what) ? 'on' : ''}`} aria-pressed=${sub.what.includes(what)} disabled=${isBusy} onClick=${() => flip(what)}>${what === 'new' && !isSession ? '新指给谁' : WHAT[what]}</button>`)}</div>
      ${!isSession && html`
        ${one('所有人的单（关掉就只说指给我的）', 'everyones')}
        ${(sub.kind === 'group' || sub.isFeishu) && one('5 分钟里的合成一条', 'merged')}
        ${one('晚上 10 点到早上 9 点攒着', 'quiet')}`}
    </div>`
}

/** With how many others the session that is chosen is shared, wherever it stands in one's lists; null: that is being asked. */
function useReaders(acts: ProjectActs, at: OwnPlace | null): number | 'failed' | null {
  const [readers, setReaders] = useState<number | 'failed' | null>(null)
  useEffect(() => {
    let isGone = false
    setReaders(null)
    if (at) void acts.ask('feishu.project.readers', { agent: at.agent, sessionId: at.sessionId }).then((answer) => { if (!isGone) setReaders(answer.ok ? answer.value : 'failed') })
    return () => { isGone = true }
  }, [at?.agent, at?.sessionId])
  return readers
}

/** A session is chosen among one's own. One is told of one iteration at a time. */
function MySession({ app, acts, where, name, doing, sub }: Here & { sub: Sub | null }) {
  const [places, setPlaces] = useState<(OwnPlace & { follows?: string })[] | null>(null)
  useEffect(() => { void acts.ask('feishu.project.sessions', where).then((answer) => setPlaces(answer.ok ? answer.value : [])) }, [where.iteration])
  const at = sub?.session ?? places?.find(({ follows }) => !follows) ?? null
  const readers = useReaders(acts, at)
  const count = typeof readers === 'number' ? readers : 0
  /** While nobody can say who reads what goes in there, nothing goes in there by itself. */
  const isKnown = typeof readers === 'number'
  const mode = sub?.mode ?? 'tell'
  const set = (edit: SubEdit) => acts.setSub(where, name, sub?.id ?? null, 'session', edit)
  const given = { acts, isAdmin: false, now: app.state.now, doing, sub, kind: 'session' as const, set }
  if (!at) {
    const about = places === null ? '正在看你有哪些会话……' : sub?.on ? '是在你的另一台电脑上开的，在那边提醒' : '你还没有会话。从一张缺陷点“交给会话”，它就会跟着这个迭代'
    return html`<${Line} ...${given} mark=${html`<span class="tool big"><${Chat} /></span>`} title="我的会话" about=${about} turn=${(on: boolean) => (sub ? set({ on }) : acts.openIteration({ space: where.space, id: where.iteration, name }, { which: 'mine' }))} />`
  }
  const choices = (): (MenuItem | null)[] => [
    ...(Object.keys(MODES) as SessionMode[]).map((one) => ({ label: `${mode === one ? '✓ ' : ''}${MODES[one].choice}`, ...(one !== 'tell' && !isKnown && { why: '还没查到这个会话共享给了谁' }), act: () => set({ on: true, mode: one, session: at }) })),
    (places ?? []).length > 1 ? LINE : null,
    ...(places ?? []).filter(({ sessionId }) => sessionId !== at.sessionId).slice(0, 8).map((place) => ({ label: `换成「${short(place.title)}」${place.readers ? `（共享给 ${place.readers} 人）` : ''}`, ...(place.follows && { why: `它在跟 ${place.follows}` }), act: () => set({ on: true, session: place, ...(place.readers === undefined && { mode: 'tell' as const }) }) }))
  ]
  return html`<${Line} ...${given} mark=${html`<span class="tool big"><${AgentMark} agent=${{ kind: at.agent, name: at.agentName }} /></span>`} title=${`我的会话「${short(at.title)}」`} choices=${choices} about=${MODES[mode].about}
    turn=${(on: boolean) => set(on ? { on: true, session: at, ...(!isKnown && { mode: 'tell' as const }) } : { on: false })}>
      ${count > 0 && html`<div class="tiny warnfg mt4">这个会话共享给了 ${count} 个人，单子送进去，他们也会看到单子的内容。</div>`}
      ${readers === 'failed' && html`<div class="tiny warnfg mt4">没查到这个会话共享给了谁，先只能提醒你，不能自动送进去。</div>`}
    <//>`
}
const short = (title: string) => (title.length > 14 ? `${title.slice(0, 14)}…` : title)

const IN_GROUP = '群里的人都会看到单号、标题和谁在处理，不管他们在飞书项目里有没有权限。'

/** The chat that the iteration has in Feishu, unless another one was chosen among those that the bot is in. Only there when the team has a bot. */
function MyGroup({ app, acts, where, name, told, doing, group, sub }: Here & { group: string | null; sub: Sub | null }) {
  const groups = told.groups ?? []
  const chat = sub?.chat ?? group
  // What a group is called, only a bot that is in it knows.
  const known = groups.find((one) => one.chat === chat)
  const title = known ? `飞书群「${known.name}」` : '这个迭代的飞书群'
  const set = (edit: SubEdit) => acts.setSub(where, name, sub?.id ?? null, 'group', edit)
  const given = { acts, isAdmin: isAdminIn(app), now: app.state.now, doing, sub, kind: 'group' as const, set, mark: html`<span class="tool big"><${Group} /></span>`, title }
  const others = groups.filter((one) => one.chat !== chat)
  const choices = others.length > 0 ? () => others.map((one) => ({ label: `换成 ${one.name}`, act: () => set({ on: true, chat: one.chat }) })) : undefined
  if (groups.length === 0 && !sub) return html`<${Line} ...${given} about="还没有机器人。建一个，在飞书里点一次确认就行" turn=${() => acts.showPage('feishu', 'bots')} />`
  if (!chat) return html`<${Line} ...${given} about=${others.length > 0 ? '这个迭代在飞书里没有绑定群。从旁边的箭头选一个机器人在的群' : '这个迭代在飞书里没有绑定群，机器人也还不在哪个群里'} choices=${choices} turn=${() => (others.length > 0 ? set({ on: true, chat: others[0].chat }) : acts.showPage('feishu', 'bots'))} />`
  return html`
    <${Line} ...${given} choices=${choices} about="有人退回、新指派、关掉时，机器人在群里说一声" look=${() => acts.openLink(linkToChat(chat))} turn=${(on: boolean) => set(on ? { on: true, chat } : { on: false })}>
      ${!sub?.on && html`<div class="tiny muted mt4">${IN_GROUP}</div>`}
    <//>`
}

const FEISHU = /^https:\/\/open\.(feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\/.+/
/** An address is on once something was sent there to try it, and has arrived. */
function MyHook({ app, acts, where, name, doing, sub }: Here & { sub: Sub | null }) {
  const [isOpen, setOpen] = useState(false)
  const [sent, setSent] = useState<{ at: number; text: string } | null>(null)
  const set = (edit: SubEdit) => acts.setSub(where, name, sub!.id, 'webhook', edit)
  const look = async () => {
    const answer = await acts.ask('feishu.project.lastSent', { id: sub!.id })
    setSent(answer.ok ? answer.value : { at: app.state.now, text: answer.text })
  }
  const title = !sub ? '一个网址（webhook）' : sub.isFeishu ? `飞书群的自定义机器人 ${sub.address?.split('/').at(-1) ?? ''}` : sub.address ?? '一个网址'
  return html`
    <${Line} acts=${acts} isAdmin=${isAdminIn(app)} now=${app.state.now} doing=${doing} sub=${sub} kind="webhook" set=${set} title=${title} mark=${html`<span class="tool big"><${Link} /></span>`} look=${() => (sent ? setSent(null) : void look())}
      about=${sub?.isFeishu ? '变化直接出现在那个群里，不用建应用' : '把变化发到一个地址。飞书群的自定义机器人地址也行'} turn=${(on: boolean) => (sub ? set({ on }) : setOpen(!isOpen))}>
      ${sent && html`<pre class="code mt8">${sent.text}</pre><div class="tiny muted">不带备注和评论原话。${!sub?.isFeishu && '每条带签名，对方能核对是我们发的。'}</div>`}
      ${!sub && isOpen && html`<${NewHook} app=${app} acts=${acts} where=${where} name=${name} />`}
    <//>`
}

function NewHook({ app, acts, where, name }: { app: App; acts: ProjectActs; where: InIteration; name: string }) {
  const [address, setAddress] = useState('')
  const [key, setKey] = useState('')
  const [tried, setTried] = useState<Exclude<HookTried, { taken: true }> | 'trying' | null>(null)
  const isTrying = tried === 'trying'
  const isAddress = /^https?:\/\/[^\s/]+\.[^\s]+/.test(address)
  const isFeishu = FEISHU.test(address)
  /** Nothing goes there before this person presses for it, and to one address at a time: it stays as it is meanwhile. */
  const attempt = async (more: { allow?: boolean } = {}) => {
    if (!isAddress || isTrying) return
    setTried('trying')
    const answer = await acts.ask('feishu.project.addHook', { ...where, name, address, ...(key && { key }), ...more })
    if (!answer.ok) return setTried({ taken: false, why: 'other', text: answer.text, host: '' })
    if (!answer.value.taken) return setTried(answer.value)
    acts.tell('ok', isFeishu ? '收到了：群里多了一条。以后有变化就发到那里。' : '收到了。以后有变化就发到那里。')
    await acts.readTold(where)
  }
  return html`
    <div class="mt8">
      <div class="row gap6"><input class="input" aria-label="网址" placeholder="把地址贴在这里" value=${address} disabled=${isTrying} onInput=${(event: Event) => { setAddress((event.target as HTMLInputElement).value.trim()); setTried(null) }} />
        <button class="btn sm" disabled=${!isAddress || isTrying} onClick=${() => attempt()}>试发一条并打开</button></div>
      <div class="small muted mt4">${!address ? '在飞书里：群设置 → 群机器人 → 添加机器人 → 自定义机器人，把它给的地址贴过来。关键词填“缺陷”。' : !isAddress ? '这还不像一个网址' : isFeishu ? `认出来了：飞书群的自定义机器人，按飞书的格式发。${IN_GROUP}` : '一般的地址，发 JSON。收到的人都会看到单号、标题和谁在处理。'}</div>
      ${isTrying && html`<div class="row gap6 small muted mt4" role="status"><${Spin} />正在发一条试的……</div>`}
      ${tried && !isTrying && tried.why === 'sign' && html`
        <div class="small warnfg mt4" role="alert">没收到：这个机器人开了签名。把它的密钥贴进来，再试一次：</div>
        <div class="row gap6 mt4"><input class="input" type="password" autocomplete="off" aria-label="签名密钥" value=${key} onInput=${(event: Event) => setKey((event.target as HTMLInputElement).value.trim())} /><button class="btn" disabled=${!key} onClick=${() => attempt()}>再试</button></div>`}
      ${tried && !isTrying && tried.why !== 'sign' && html`
        <div class="small dangerfg mt4" role="alert">没收到：${tried.text}${tried.why === 'inner' && isAdminIn(app) ? html`<div class="mt4"><button class="btn sm" onClick=${() => attempt({ allow: true })}>把 ${tried.host} 加进名单，再试</button></div>` : ''}</div>`}
    </div>`
}
