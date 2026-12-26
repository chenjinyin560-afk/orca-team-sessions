/**
 * An iteration beside its defects: 订阅, and what happened in it today. What is about this person goes into one of their
 * sessions, a bot tells it to them or to a group, an address gets it. Each is turned on by itself and good as it is then,
 * and says what is wrong with it. What colleagues have is not said.
 */
import { linkToChat, linkToSpace, shortNumber } from '../../../feishu/project/links'
import type { Change, InIteration, NotIn, SessionMode, Sub, SubEdit, Told, What } from '../../../feishu/project/protocol'
import type { App } from '../../acts'
import { html, useEffect, useLayoutEffect, useState, type Child } from '../../lib/preact-htm.mjs'
import { ago, atTime } from '../../logic/time'
import { AgentMark } from '../../parts/agent-marks'
import { Bell } from '../../parts/icons'
import { copy } from '../../parts/code'
import { Picker, type Option } from '../../parts/picker'
import { Reading } from '../../parts/reading'
import { pressed } from '../../parts/rows'
import { DetailHead } from '../../ui/detail'
import type { ProjectActs } from './acts'
import { NewHook } from './new-hook'
import { linkItems, MenuButton, namesOf, Toggle } from './parts'
import { whoIsIn, type Offered, type ProjectState } from './state'

/** One that is chosen, with what it is called: that goes along with what is set up on it. */
export type Named = InIteration & { name: string }
type Given = { app: App; state: ProjectState; acts: ProjectActs }

/** The bell over the defects: whether something is told of the iteration, in a dot, and to whom, for whoever points at it. A press leads to where that is set, and back. */
export function Telling({ app, state, acts }: Given) {
  const { iteration: at } = state
  const who = whoIsIn(state)
  useLayoutEffect(() => { if (at && who !== null) void acts.readTold(at) }, [at?.iteration, who])
  if (!at) return null
  const told = state.told?.iteration === at.iteration ? state.told.told.value : null
  const mine = told?.subs.filter(({ on }) => on) ?? []
  const said = mine.map((sub) => (sub.kind === 'session' ? (sub.session ? `会话「${sub.session.title}」` : '另一台电脑上的会话') : sub.kind === 'group' ? `机器人${told!.bots?.find(({ id }) => id === sub.bot)?.name ?? ''}` : '网址')).join('，')
  const isStuck = mine.some(({ failed, notIn }) => failed !== null || (notIn ?? []).length > 0)
  const words = isStuck ? '变化通知：有没送到的' : said ? `变化通知：${said}` : '变化通知：还没有开'
  const isOpen = app.state.beside.at(-1)?.kind === 'iteration'
  return html`<button class=${`icon ${isOpen ? 'on' : ''}`} title=${words} aria-label=${words} aria-pressed=${isOpen} onClick=${() => (isOpen ? app.acts.closeRight() : acts.showIteration(at))}><${Bell} />${mine.length > 0 && html`<i class=${`unseen in-icon ${isStuck ? 'bad-dot' : ''}`}></i>`}</button>`
}

/** What is told of an iteration, beside its defects. */
export function IterationBeside({ app, state, acts, id }: Given & { id: string }) {
  const [space, iteration] = id.split('/')
  const who = whoIsIn(state)
  const isRead = state.told?.iteration === iteration
  // Its line over the list has read it already; it may be open while the list is of another one.
  useLayoutEffect(() => { if (!isRead && who !== null) void acts.readTold({ space, iteration }) }, [id, who])
  const name = state.iteration?.iteration === iteration ? state.iteration.name : state.iterations.value?.iterations.find((one) => one.id === iteration)?.name ?? '迭代'
  return html`<${IterationPane} app=${app} state=${state} acts=${acts} where=${{ space, iteration, name }} />`
}

function IterationPane({ app, state, acts, where }: Given & { where: Named }) {
  const { spaces = [], iterations = [] } = state.iterations.value ?? {}
  const [space, one] = [spaces.find(({ key }) => key === where.space), iterations.find(({ id }) => id === where.iteration)]
  const open = state.told?.iteration === where.iteration ? state.told : null
  const { chat: group = null, failure } = state.groups[where.iteration] ?? {}
  const items = () => [
    ...(one ? linkItems(acts, one.link) : []), group ? { label: '进群 · 这个迭代的飞书群', act: () => acts.openLink(linkToChat(group)) } : failure && { label: '没读到这个迭代的飞书群，再读一次', act: () => void acts.readGroup(where) },
    space && { label: '在飞书里打开这个空间', act: () => acts.openLink(linkToSpace(space.simple)) }
  ].filter(Boolean)
  return html`
    <${DetailHead} title="变化通知" meta=${[space?.name, where.name].filter(Boolean).join(' · ')} back=${app.acts.closeBeside} close=${app.acts.closeRight} more=${(one || space) && html`<${MenuButton} label="更多操作" items=${items} />`} />
    <div class="body feishu-subscribed">
      ${open ? html`<${Reading} read=${open.told} what="订阅" retry=${() => acts.readTold(where)}>${(told: Told) => html`<${Subscribed} app=${app} state=${state} acts=${acts} where=${where} told=${told} group=${group} isDone=${Boolean(one?.isDone)} />`}<//>`
        : html`<div class="muted small mt8" role="status">正在读取……</div>`}
    </div>`
}

type Here = Given & { where: Named; told: Told; group: string | null }

/** `isDone`: the iteration is over, as this person’s own login says. */
function Subscribed({ isDone, ...given }: Here & { isDone: boolean }) {
  const { app: { state: { now } }, acts, where, told } = given
  const { subs, changes, readAt, isAwake } = told
  const isOver = told.isOver || isDone
  const own = (kind: Sub['kind']) => subs.find((sub) => sub.kind === kind) ?? null
  const hooks = subs.filter(({ kind }) => kind === 'webhook')
  const isOn = subs.some(({ on }) => on)
  // Of one that is over and was never looked at, nobody knows whether something happened.
  const nothing = readAt !== null ? '今天还没有变化。' : isOver ? '' : isOn ? '正在看今天有哪些变化，要一会儿。' : '开了上面的一个，这里才列出今天的变化。'
  return html`
    <div>
      <${MySession} ...${given} sub=${own('session')} />
      <${MyBot} ...${given} sub=${own('group')} />
      ${(hooks.length > 0 ? hooks : [null]).map((sub) => html`<${Hook} key=${sub?.id ?? 'hook'} ...${given} sub=${sub} />`)}
    </div>
    <${Today} when=${isOver ? '迭代结束了，不再看' : readAt === null ? '' : !isOn ? `没有开了，停在 ${atTime(readAt, now)}` : isAwake ? `上次看是 ${atTime(readAt, now)}` : `你的 Orca 没开着时不看，停在 ${atTime(readAt, now)}`} />
    ${changes.length === 0 ? html`<div class="small muted mt4">${nothing}</div>` : changes.map((change) => html`<${ChangeRow} key=${change.id} acts=${acts} change=${change} space=${where.space} now=${now} />`)}`
}

/** When it looks, whoever asks can read: it is the same every day. */
function Today({ when }: { when: string }) {
  const [isOpen, setOpen] = useState(false)
  return html`
    <div class="row gap6 feishu-today"><h3 class="feishu-h">今天的变化</h3><button class="icon feishu-ask" title="什么时候去看" aria-label="什么时候去看" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>?</button><span class="grow"></span><span class="tiny muted">${when}</span></div>
    ${isOpen && html`<div class="small muted">你的 Orca 开着时才去看。关着时发生的，再打开时补上，最多补三天。</div>`}`
}

const SAID: Record<What, (change: Change) => string> = {
  reopen: () => '退回来了', new: ({ waits }) => (waits.length > 0 ? `指给了 ${namesOf(waits)}` : '指派了'), state: ({ to }) => `状态改成“${to}”`, comment: () => '有一条新评论', note: () => '备注改了', made: () => '新建'
}

function ChangeRow({ acts, change, space, now }: { acts: ProjectActs; change: Change; space: string; now: number }) {
  const { number, title, at, by, what } = change
  return html`
    <div class="item feishu-change" ...${pressed(() => acts.show({ space, number }, true))}>
      <span class="tiny muted feishu-when">${atTime(at, now).split(' ').at(-1)}</span>
      <div class="col grow"><div class="lines2">${shortNumber(number)} ${SAID[what](change)}（${by?.name ?? '自动规则'}）</div><div class="small muted cut" title=${title}>${title}</div></div>
    </div>`
}

/**
 * One of the three, with what there is to choose for it once it is on. `turn`: null as long as nothing was chosen that could
 * be turned on; then its switch opens what is to be chosen, and it is on with that. `whenOff`: what there is about it while it is off.
 */
function Line({ title, label = title, about, on, isBusy, turn, whenOff, children }: { title: string; label?: string; about: Child; on: boolean; isBusy: boolean; turn: ((on: boolean) => void) | null; whenOff?: Child; children?: Child }) {
  const [isChoosing, setChoosing] = useState(false)
  const isOpen = on || (turn === null && isChoosing)
  return html`
    <div class="feishu-line">
      <div class="row feishu-named"><div class="grow"><div class="feishu-name">${title}</div><div class="small muted anywhere">${about}</div></div><${Toggle} on=${isOpen} label=${label} isBusy=${isBusy} onChange=${turn ?? setChoosing} /></div>
      ${isOpen ? children : whenOff}
    </div>`
}
const Field = ({ name, children }: { name: string; children?: Child }) => html`<div class="feishu-field"><span class="small muted">${name}</span><div>${children}</div></div>`

const placeId = ({ agent, sessionId }: Offered) => `${agent} ${sessionId}`
const THEN: Record<SessionMode, string> = { tell: '只告诉我，先不动手', fix: '直接开始修，修完停下等我看' }

/** This person has one session on an iteration: another one takes its place. What is about their defects goes into it by itself. */
function MySession({ app, state, acts, where, sub }: Here & { sub: Sub | null }) {
  useEffect(() => { void acts.readSessions() }, [])
  const { value: places, failure } = state.sessions
  const { now } = app.state
  const at = sub?.session ?? null
  const isOn = Boolean(sub?.on)
  const isBusy = state.doing.includes(`sub ${sub?.id ?? 'session'}`)
  const readers = places?.find((one) => at && placeId(one) === placeId(at))?.readers
  const set = (edit: SubEdit) => acts.setSub(where, where.name, sub?.id ?? null, 'session', edit)
  const optionOf = (place: Offered): Option => ({
    id: placeId(place), name: place.title, mark: html`<${AgentMark} agent=${{ kind: place.agent, name: place.agentName }} />`,
    more: [place.agentName, place.project, place.computer, place.usedAt !== undefined && ago(place.usedAt, now), place.readers && `共享给了 ${place.readers} 人`, place.follows && place.follows !== where.name && `也在听「${place.follows}」`].filter(Boolean).join(' · ')
  })
  const pick = (id: string) => {
    const { follows: _, ...session } = places!.find((one) => placeId(one) === id)!
    void set({ on: true, session })
  }
  return html`
    <${Line} title="告诉我的一个会话" on=${isOn} isBusy=${isBusy} turn=${sub && ((on: boolean) => void set({ on }))}
      about=${isOn && !at ? '是在你的另一台电脑上选的，由那边的 Orca 送进去。' : '和我有关的单子有变化时，发进这个会话'}>
      <${Field} name="会话"><${Picker} label="发进哪个会话" hint=${places || failure ? '选一个会话' : '正在看你有哪些会话……'} find="搜会话的标题、项目" none=${failure ? `没读到你的会话：${failure.text}` : '你还没有会话。在 Orca 里开一个，再回来选'} value=${at && placeId(at)} now=${at ? optionOf(at) : undefined} disabled=${isBusy || !(places || failure)}
        groups=${[{ title: '', options: (places ?? []).map(optionOf) }]} pick=${pick} /><//>
      ${isOn && html`
        <${Field} name="收到以后"><${Picker} label="收到以后做什么" value=${sub!.mode} disabled=${isBusy} groups=${[{ title: '', options: (Object.keys(THEN) as SessionMode[]).map((id) => ({ id, name: THEN[id] })) }]} pick=${(mode: SessionMode) => void set({ mode })} /><//>
        ${sub!.mode === 'fix' && html`<div class="small muted">指给我的、退回给我的才修，用你的额度。别的变化只告诉你。</div>`}
        ${readers !== 0 && places && at && html`<div class="small warnfg">${readers ? `这个会话共享给了 ${readers} 个人` : '没查到这个会话共享给了谁'}。单子发进去，能看它的人也看得到单子的内容。</div>`}
        ${(sub!.notIn ?? []).map((one) => html`<${NotThere} key=${one.number} one=${one} isBusy=${state.doing.includes(`settle ${one.number}`)} settle=${(again: boolean) => acts.settle(sub!.id, one.number, again)} />`)}`}
    <//>`
}
const short = (title: string) => (title.length > 14 ? `${title.slice(0, 14)}…` : title)

/** What did not get in, or may have: nothing of that is silent. */
const NotThere = ({ one: { number, title, isUnsure, why }, isBusy, settle }: { one: NotIn; isBusy: boolean; settle: (again: boolean) => void }) => html`
  <div class="note warn" role="status">${shortNumber(number)} ${short(title)}：${isUnsure ? '送到一半断了，不确定在不在会话里，去看一眼。' : `没送进去，过一会儿自己再试。${why}`}
    <div class="row gap12 mt4"><button class="link" disabled=${isBusy} onClick=${() => settle(true)}>${isUnsure ? '没有收到，再送一次' : '现在再送'}</button><button class="link" disabled=${isBusy} onClick=${() => settle(false)}>${isUnsure ? '收到了' : '不送了'}</button></div></div>`

const groupOf = ({ chat, bot }: Pick<Sub, 'chat' | 'bot'>, { groups }: Told) => groups?.find((one) => one.chat === chat && (!bot || one.bot?.id === bot)) ?? groups?.find((one) => one.chat === chat)

const [ALONE, NOT_KNOWN] = ['alone', '它还认不出你。去“机器人”里点开它，用你自己的飞书扫一次']
/** A bot of theirs, and where it says it: to this person alone what is about them, or in a group that it is in, all of it. */
function MyBot({ app, state, acts, where, told, group, sub }: Here & { sub: Sub | null }) {
  const [picked, setPicked] = useState<string | null>(null)
  const bots = told.bots ?? []
  const at = sub?.chat ? groupOf(sub, told) : undefined
  const botId = picked ?? sub?.bot ?? at?.bot?.id ?? null
  const bot = bots.find(({ id }) => id === botId)
  const isBusy = state.doing.includes(`sub ${sub?.id ?? 'group'}`)
  const set = (edit: SubEdit) => acts.setSub(where, where.name, sub?.id ?? null, 'group', edit)
  /** To oneself first: whoever wants it in a group says so. One that does not know them can only speak in a group. */
  const pickBot = (id: string) => {
    setPicked(id)
    if (bots.find((one) => one.id === id)?.isKnown) void set({ on: true, bot: id, chat: null }).then(() => setPicked(null))
  }
  const line = { title: '让机器人发到飞书', on: Boolean(sub?.on), isBusy, turn: sub && ((on: boolean) => void set({ on })) }
  if (bots.length === 0 && !sub) return html`<${Line} ...${line} about="私聊只发和我有关的，群里大家都看得到"><div class="small muted">你还没有机器人。<button class="link inline" onClick=${() => acts.showPage('feishu', 'bots')}>去建一个</button>，在飞书里点一次确认就行。</div><//>`
  const places: Option[] = [
    { id: ALONE, name: '我的私聊', more: '只发关于我的', ...(!bot?.isKnown && { why: NOT_KNOWN }) },
    ...(told.groups ?? []).filter((one) => (one.bot?.id ?? botId) === botId).map((one) => ({ id: one.chat, name: `群「${one.name}」`, more: [one.chat === group && '这个迭代在飞书里绑的群', `${one.people ? `${one.people} 人` : '群里的人'}都看得到单号、标题和谁在处理，没有飞书项目权限的也看得到`].filter(Boolean).join(' · ') }))
  ]
  const to = sub && !picked ? sub.chat ?? ALONE : null
  return html`
    <${Line} ...${line} about=${sub?.chat ? (sub.everyones ? '发到群里，这个迭代的变化都发。' : '发到群里，只发指给我的。') : '私聊只发和我有关的，群里大家都看得到'}>
      <${Field} name="机器人"><${Picker} label="哪个机器人" hint="选一个机器人" value=${botId} disabled=${isBusy} pick=${pickBot} groups=${[{ title: '', options: bots.map((one): Option => ({ id: one.id, name: one.name, ...(!one.isKnown && { more: '认不出你，只能发到群里' }) })) }]} /><//>
      <${Field} name="发到"><${Picker} label="发到哪" hint=${bot ? '选一个地方' : '我的私聊'} value=${to} now=${to !== null && to !== ALONE ? { name: `群「${at?.name ?? '机器人不在的群'}」` } : undefined} disabled=${isBusy || !bot} groups=${[{ title: '', options: places }]}
          pick=${(id: string) => { setPicked(null); void set({ on: true, bot: bot!.id, chat: id === ALONE ? null : id }) }} /><//>
      ${sub && html`<${HowItGoes} app=${app} state=${state} acts=${acts} sub=${sub} set=${set} look=${sub.chat ? () => acts.openLink(linkToChat(sub.chat!)) : undefined} />`}
    <//>`
}

/** An address is on once something was sent there to try it, and has arrived. Before that there is the field for it. */
function Hook({ app, state, acts, where, sub }: Here & { sub: Sub | null }) {
  const [sent, setSent] = useState<{ at: number; text: string } | null>(null)
  if (!sub) return html`<${Line} title="发到一个网址" about="webhook，飞书群的自定义机器人地址也行" on=${false} isBusy=${false} turn=${null}><${NewHook} app=${app} acts=${acts} where=${where} /><//>`
  const set = (edit: SubEdit) => acts.setSub(where, where.name, sub.id, 'webhook', edit)
  const look = async () => {
    if (sent) return setSent(null)
    const answer = await acts.ask('feishu.project.lastSent', { id: sub.id })
    setSent(answer.ok ? answer.value : { at: app.state.now, text: answer.text })
  }
  const copyKey = async () => {
    const answer = await acts.ask('feishu.project.signKey', { id: sub.id })
    if (answer.ok) acts.copied(copy(answer.value ?? ''), '密钥')
    else acts.tell('danger', answer.text)
  }
  const address = sub.isFeishu ? `飞书群的自定义机器人 ${sub.address?.split('/').at(-1) ?? ''}` : sub.address ?? ''
  return html`
    <${Line} title="发到一个网址" label=${`一个网址：${address}`} about=${address} on=${sub.on} isBusy=${state.doing.includes(`sub ${sub.id}`)} turn=${(on: boolean) => void set({ on })}
      whenOff=${html`<div class="small muted"><button class="link" disabled=${state.doing.includes(`sub ${sub.id}`)} onClick=${() => acts.removeSub(sub.id)}>删掉这个网址</button></div>`}>
      <${HowItGoes} app=${app} state=${state} acts=${acts} sub=${sub} set=${set} look=${look} />
      ${sent && html`<div><pre class="code">${sent.text}</pre><div class="small muted mt4">不带备注和评论原话。${!sub.isFeishu && html`每条带签名，对方用密钥能核对是我们发的。<button class="link" onClick=${copyKey}>复制密钥</button>`}</div></div>`}
    <//>`
}

/** Of a bot and an address: what was told last, or why it does not get there; and which changes are told. `look`: to where it was told. */
function HowItGoes({ app, state: { doing }, acts, sub, set, look }: Given & { sub: Sub; set: (edit: SubEdit) => void; look?: () => void }) {
  const [isOpen, setOpen] = useState(false)
  const { now } = app.state
  const { id, failed, last } = sub
  const isBusy = doing.includes(`sub ${id}`)
  const remove = html`<button class="link" disabled=${isBusy} onClick=${() => acts.removeSub(id)}>删掉</button>`
  const isAgain = doing.includes(`again ${id}`)
  return html`
    ${failed && html`<div class="note danger" role="alert">发不过去，从 ${atTime(failed.since, now)} 起：${failed.why}${failed.missed > 0 ? `。漏了 ${failed.missed} 件` : ''} <button class="link" disabled=${isAgain} onClick=${() => acts.sendAgain(id)}>${isAgain ? '正在发…' : '现在再发'}</button></div>`}
    <div class="row gap12 wrap small muted">
      ${!failed && (last
        ? html`<span class="anywhere">${atTime(last.at, now)} ${last.count > 0 ? `说了 ${last.count} 件事` : '试过一条'}${last.isUnsure ? '，飞书没有回话，不知道到了没有，去群里看一眼' : ''}</span>${look && html`<button class="link" onClick=${look}>看一眼</button>`}`
        : html`<span>从现在起。</span><button class="link" disabled=${doing.includes(`try ${id}`)} onClick=${() => acts.trySub(id, '发过去了，去看一眼。')}>先发一条试试</button>`)}
      <span class="grow"></span>
      <button class="link" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : '发哪些变化'}</button>${sub.kind === 'webhook' && remove}
    </div>
    ${isOpen && html`<${Which} sub=${sub} set=${set} isBusy=${isBusy} />`}`
}

const WHAT: Record<What, string> = { new: '新指给谁', reopen: '重新打开', state: '状态变了', comment: '新评论', note: '备注改了', made: '新建的缺陷' }

/** What goes to one person alone is about them, whatever else is set. */
function Which({ sub, set, isBusy }: { sub: Sub; set: (edit: SubEdit) => void; isBusy: boolean }) {
  const flip = (what: What) => set({ what: sub.what.includes(what) ? sub.what.filter((one) => one !== what) : [...sub.what, what] })
  const one = (name: string, key: 'everyones' | 'merged') => html`<div class="row gap6"><span class="small grow">${name}</span><${Toggle} on=${sub[key]} label=${name} isBusy=${isBusy} onChange=${(on: boolean) => set({ [key]: on })} /></div>`
  return html`
    <div class="row gap6 wrap">${(Object.keys(WHAT) as What[]).map((what) => html`<button key=${what} class=${`chip big ${sub.what.includes(what) ? 'on' : ''}`} aria-pressed=${sub.what.includes(what)} disabled=${isBusy} onClick=${() => flip(what)}>${WHAT[what]}</button>`)}</div>
    ${(sub.kind === 'webhook' || sub.chat) && one('所有人的单（关掉就只说指给我的）', 'everyones')}
    ${(sub.kind === 'group' || sub.isFeishu) && one('5 分钟里的合成一条', 'merged')}`
}
