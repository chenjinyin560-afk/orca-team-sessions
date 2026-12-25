/**
 * 订阅 of an iteration: in one line over its defects, and beside them where it is set: one of this person's sessions, a group of the iteration by a bot, an address.
 * Each is turned on by itself and good as it is then, and says how it is now: what goes where, and what becomes of it
 * there. What colleagues have is not said.
 */
import { linkToChat, shortNumber } from '../../../feishu/project/links'
import type { Change, HookTried, InIteration, NotIn, OwnPlace, SessionMode, Sub, SubEdit, Told, What } from '../../../feishu/project/protocol'
import type { App } from '../../acts'
import { html, useEffect, useLayoutEffect, useState, type Child } from '../../lib/preact-htm.mjs'
import { ago, atTime } from '../../logic/time'
import { AgentMark } from '../../parts/agent-marks'
import { copy } from '../../parts/code'
import { Picker, type Option } from '../../parts/picker'
import { Reading } from '../../parts/reading'
import { pressed } from '../../parts/rows'
import { BesideHead } from '../../shell/beside'
import type { ProjectActs } from './acts'
import { Chat, Group, Link, namesOf, Spin, Toggle } from './parts'
import { whoIsIn, type ProjectState } from './state'

const WHAT: Record<What, string> = { new: '新指给我的', reopen: '重新打开', state: '状态变了', comment: '新评论', note: '备注改了', made: '新建的缺陷' }
const MODES: Record<SessionMode, { name: string; about: string }> = {
  tell: { name: '只告诉我', about: '发进会话，AI 只说一句是什么情况，不动手。' },
  fix: { name: '直接开始修', about: '指给我的、退回给我的，会话马上开始改，用你的额度，改完停下等你看。别的变化只告诉你。' }
}

const isAdminIn = (app: App) => app.state.status.value?.me?.isAdmin === true

type Here = { app: App; acts: ProjectActs; where: InIteration; name: string; told: Told; doing: string[] }

/** Over the defects of an iteration, in one line: what is subscribed to it by this person. A press leads to where that is set. */
export function SubLine({ state, acts }: { state: ProjectState; acts: ProjectActs }) {
  const { iteration: at } = state
  const who = whoIsIn(state)
  useLayoutEffect(() => { if (at && who !== null) void acts.readTold(at) }, [at?.iteration, who])
  if (!at) return null
  const told = state.told?.iteration === at.iteration ? state.told.told.value : null
  const mine = told?.subs.filter(({ on }) => on) ?? []
  const said = mine.map((sub) => (sub.kind === 'session' ? (sub.session ? `会话「${sub.session.title}」` : '另一台电脑上的会话') : sub.kind === 'group' ? `机器人${told!.bots?.find(({ id }) => id === sub.bot)?.name ?? ''}` : '网址')).join('，')
  const isStuck = mine.some(({ failed, notIn }) => failed !== null || (notIn ?? []).length > 0)
  return html`
    <button class="feishu-subline" onClick=${() => acts.showIteration(at)}><span class="muted">订阅</span><span class="grow cut">${told ? said || '还没有，点这里选一个会话或机器人来接' : '正在读取……'}</span>
      ${isStuck && html`<span class="dangerfg">有没送到的</span>`}<span class="feishu-to-change">${said ? '改' : '去选'}</span></button>`
}

/** An iteration, beside its defects: 订阅, and what happened in it today. */
export function IterationBeside({ app, state, acts, id }: { app: App; state: ProjectState; acts: ProjectActs; id: string }) {
  const [space, iteration] = id.split('/')
  const who = whoIsIn(state)
  const open = state.told?.iteration === iteration ? state.told : null
  // Its line over the list has read it already; it may be open while the list is of another one.
  useLayoutEffect(() => { if (!open && who !== null) void acts.readTold({ space, iteration }) }, [id, who])
  const one = state.iterations.value?.iterations.find((each) => each.id === iteration)
  const name = state.iteration?.iteration === iteration ? state.iteration.name : one?.name ?? '迭代'
  const inSpace = state.iterations.value?.spaces.find(({ key }) => key === space)?.name
  return html`
    <${BesideHead} app=${app} title=${name} sub=${inSpace} />
    <div class="body feishu-subscribed">
      ${open ? html`<${Reading} read=${open.told} what="订阅" retry=${() => acts.readTold({ space, iteration })}>${(told: Told) => html`<${Lines} app=${app} acts=${acts} where=${{ space, iteration }} name=${name} told=${told} doing=${state.doing} group=${state.defects.value?.iteration === iteration ? state.defects.value.group : null} />`}<//>`
        : html`<div class="muted small mt8" role="status">正在读取……</div>`}
    </div>`
}

function Lines(given: Here & { group: string | null }) {
  const { app, acts, told: { subs, changes, readAt, isAwake, isOver } } = given
  const { now } = app.state
  const own = (kind: Sub['kind']) => subs.find((sub) => sub.kind === kind) ?? null
  const hooks = subs.filter(({ kind }) => kind === 'webhook')
  return html`
    <div class="sec">订阅这个迭代</div>
    <${MySession} ...${given} sub=${own('session')} />
    <${MyBot} ...${given} sub=${own('group')} />
    ${(hooks.length > 0 ? hooks : [null]).map((sub) => html`<${MyHook} key=${sub?.id ?? 'hook'} ...${given} sub=${sub} />`)}
    <div class="sec">今天的变化<span class="grow"></span><span class="tiny muted feishu-plain">${isOver ? '迭代结束了，不再看' : readAt === null ? '有人订阅了才看' : isAwake ? `上次看是 ${atTime(readAt, now)}` : `没人开着 Orca，停在 ${atTime(readAt, now)}`}</span></div>
    ${changes.length === 0 ? html`<div class="small muted inset">今天还没有变化。</div>` : changes.map((change) => html`<${ChangeRow} key=${change.id} acts=${acts} change=${change} space=${given.where.space} now=${now} />`)}`
}

const SAID: Record<What, (change: Change) => string> = {
  reopen: () => '退回了', new: ({ waits }) => (waits.length > 0 ? `指给了 ${namesOf(waits)}` : '指派了'), state: ({ to }) => `改成了 ${to}`, comment: () => '评论了', note: () => '改了备注', made: () => '新建了'
}
const whatHappened = (change: Change): string => SAID[change.what](change)

function ChangeRow({ acts, change, space, now }: { acts: ProjectActs; change: Change; space: string; now: number }) {
  const ref = { space, number: change.number }
  return html`
    <div class="item feishu-change" ...${pressed(() => acts.show(ref, true))}>
      <span class="tiny muted feishu-when">${atTime(change.at, now).split(' ').at(-1)}</span>
      <div class="col grow"><div class="lines2">${change.by?.name ?? '自动规则'} ${whatHappened(change)}：${shortNumber(change.number)} ${change.title}</div></div>
    </div>`
}

/** One line: who it is, what they get, and what was told last. `turn`: on or off, where there is something to turn; `look`: to where it was told. */
function Line({ acts, now, doing, mark, title, about, sub, kind, turn, set, look, children }: {
  acts: ProjectActs; now: number; doing: string[]; mark: Child; title: string; about: Child; sub: Sub | null; kind: Sub['kind']
  turn?: ((on: boolean) => void) | null; set: (edit: SubEdit) => void; look?: () => void; children?: Child
}) {
  const [isOpen, setOpen] = useState(false)
  const isOn = Boolean(sub?.on)
  const isBusy = doing.includes(`sub ${sub?.id ?? kind}`)
  return html`
    <div class="item plain feishu-line">
      ${mark}
      <div class="col grow">
        <div class="row gap6">
          <span class="t cut grow" title=${title}>${title}</span>
          ${turn && html`<${Toggle} on=${isOn} label=${title} isBusy=${isBusy} onChange=${turn} />`}
        </div>
        <div class="small muted">${about}</div>
        ${sub && !isOn && kind !== 'session' && html`<div class="tiny muted mt4">关着，不再发。<button class="link tiny" disabled=${isBusy} onClick=${() => acts.removeSub(sub.id)}>删掉</button></div>`}
        ${sub && isOn && html`
          <div class="row gap6 tiny muted mt4 wrap">
            ${sub.failed ? html`
              <span class="dangerfg feishu-whole">发不过去，从 ${atTime(sub.failed.since, now)} 起：${sub.failed.why}${sub.failed.missed > 0 ? `。漏了 ${sub.failed.missed} 件` : ''}</span>
              <button class="btn sm" disabled=${doing.includes(`again ${sub.id}`)} onClick=${() => acts.sendAgain(sub.id)}>${doing.includes(`again ${sub.id}`) ? '正在发…' : '现在再发'}</button>`
              : sub.last ? html`<span class=${sub.last.isUnsure ? 'feishu-whole' : ''}>${atTime(sub.last.at, now)} ${sub.last.count > 0 ? `说了 ${sub.last.count} 件事` : '试过一条'}${sub.last.isUnsure ? '，飞书没有回话，不知道到了没有，去群里看一眼' : ''}</span>${look && html`<button class="link tiny" onClick=${look}>看一眼</button>`}`
                : html`<span>从现在起。</span>${kind !== 'session' && html`<button class="link tiny" disabled=${doing.includes(`try ${sub.id}`)} onClick=${() => acts.trySub(sub.id, '发过去了，去看一眼。')}>先发一条试试</button>`}`}
            <span class="grow"></span>
            <button class="link tiny" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : '细调'}</button>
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
  const one = (name: string, key: 'everyones' | 'merged') => html`<div class="row gap6 mt8"><span class="small grow">${name}</span><${Toggle} on=${sub[key]} label=${name} isBusy=${isBusy} onChange=${(on: boolean) => set({ [key]: on })} /></div>`
  return html`
    <div class="feishu-tune">
      <div class="row gap6 wrap">${whats.map((what) => html`<button key=${what} class=${`chip ${sub.what.includes(what) ? 'on' : ''}`} aria-pressed=${sub.what.includes(what)} disabled=${isBusy} onClick=${() => flip(what)}>${what === 'new' && !isSession ? '新指给谁' : WHAT[what]}</button>`)}</div>
      ${!isSession && html`
        ${one('所有人的单（关掉就只说指给我的）', 'everyones')}
        ${(sub.kind === 'group' || sub.isFeishu) && one('5 分钟里的合成一条', 'merged')}`}
    </div>`
}

type Offered = OwnPlace & { follows?: string }
const idOf = ({ agent, sessionId }: OwnPlace) => `${agent} ${sessionId}`

/** This person has one session on an iteration: another one takes its place. What is about their defects goes into it by itself. */
function MySession({ app, acts, where, name, doing, sub }: Here & { sub: Sub | null }) {
  const [places, setPlaces] = useState<Offered[] | null>(null)
  useEffect(() => { void acts.ask('feishu.project.sessions').then((answer) => setPlaces(answer.ok ? answer.value : [])) }, [where.iteration])
  const { now } = app.state
  const at = sub?.session ?? null
  const isOn = Boolean(sub?.on)
  const isBusy = doing.includes(`sub ${sub?.id ?? 'session'}`)
  const mode = sub?.mode ?? 'tell'
  const readers = places?.find((one) => at && idOf(one) === idOf(at))?.readers
  const set = (edit: SubEdit) => acts.setSub(where, name, sub?.id ?? null, 'session', edit)
  const optionOf = (place: Offered): Option => ({
    id: idOf(place), name: place.title, mark: html`<${AgentMark} agent=${{ kind: place.agent, name: place.agentName }} />`,
    more: [place.agentName, place.project, place.computer, place.usedAt !== undefined && ago(place.usedAt, now), place.readers && `共享给了 ${place.readers} 人`, place.follows && place.follows !== name && `也在听「${place.follows}」`].filter(Boolean).join(' · ')
  })
  const title = at && `「${short(at.title)}」`
  return html`
    <div class="item plain feishu-line">
      <span class="tool big">${at ? html`<${AgentMark} agent=${{ kind: at.agent, name: at.agentName }} />` : html`<${Chat} />`}</span>
      <div class="col grow">
        <div class="row gap6"><span class="t grow">我的一个会话</span>${sub && html`<${Toggle} on=${isOn} label="我的一个会话" isBusy=${isBusy} onChange=${(on: boolean) => set({ on })} />`}</div>
        <div class="small muted">${isOn ? (title ? html`关于我的缺陷 → 会话${title}，${MODES[mode].name}` : '是在你的另一台电脑上选的，由那边的 Orca 送进去') : sub ? '关着。这个迭代里关于我的缺陷有变化，不会发进会话' : '选一个会话。以后这个迭代里关于我的缺陷有变化，自动发进去'}</div>
        <div class="mt4"><${Picker} label="发进哪个会话" hint=${places === null ? '正在看你有哪些会话……' : '选一个会话'} find="搜会话的标题、项目" none="你还没有会话。在 Orca 里开一个，再回来选" value=${at && idOf(at)} now=${at ? optionOf(at) : undefined} disabled=${isBusy || places === null}
          groups=${[{ title: '', options: (places ?? []).map(optionOf) }]} pick=${(id: string) => { const { follows: _, ...session } = places!.find((one) => idOf(one) === id)!; void set({ on: true, session }) }} /></div>
        ${isOn && html`
          <div class="row gap6 mt4 wrap" role="group" aria-label="收到以后">${(Object.keys(MODES) as SessionMode[]).map((one) => html`<button key=${one} class=${`chip big ${mode === one ? 'on' : ''}`} aria-pressed=${mode === one} disabled=${isBusy} onClick=${() => mode !== one && set({ mode: one })}>${MODES[one].name}</button>`)}</div>
          <div class="tiny muted mt4">${MODES[mode].about}会话在忙就等它停下，一次一张；关着就先打开。</div>
          ${readers !== 0 && places && at && html`<div class="tiny warnfg mt4">${readers ? `这个会话共享给了 ${readers} 个人` : '没查到这个会话共享给了谁'}。单子发进去，能看它的人也看得到单子的内容。</div>`}
          ${(sub!.notIn ?? []).map((one) => html`<${NotThere} key=${one.number} one=${one} isBusy=${doing.includes(`settle ${one.number}`)} settle=${(again: boolean) => acts.settle(sub!.id, one.number, again)} />`)}`}
      </div>
    </div>`
}
const short = (title: string) => (title.length > 14 ? `${title.slice(0, 14)}…` : title)

/** What did not get in, or may have: nothing of that is silent. */
const NotThere = ({ one: { number, title, isUnsure, why }, isBusy, settle }: { one: NotIn; isBusy: boolean; settle: (again: boolean) => void }) => html`
  <div class="note warn mt4" role="status">${shortNumber(number)} ${short(title)}：${isUnsure ? '送到一半断了，不确定在不在会话里，去看一眼。' : `没送进去，过一会儿自己再试。${why}`}
    <div class="row gap12 mt4"><button class="link" disabled=${isBusy} onClick=${() => settle(true)}>${isUnsure ? '没有收到，再送一次' : '现在再送'}</button><button class="link" disabled=${isBusy} onClick=${() => settle(false)}>${isUnsure ? '收到了' : '不送了'}</button></div></div>`

const IN_GROUP = '群里的人都会看到单号、标题和谁在处理，不管他们在飞书项目里有没有权限。'

const groupOf = ({ chat, bot }: Pick<Sub, 'chat' | 'bot'>, { groups }: Told) => groups?.find((one) => one.chat === chat && (!bot || one.bot?.id === bot)) ?? groups?.find((one) => one.chat === chat)

const [ALONE, NOT_KNOWN] = ['alone', '它还认不出你。在“账号”登录飞书，或者在飞书里跟它说一句话']
/** A bot of theirs, and where it says it: to this person alone what is about them, or in a group that it is in, all of it. */
function MyBot({ app, acts, where, name, told, doing, group, sub }: Here & { group: string | null; sub: Sub | null }) {
  const [picked, setPicked] = useState<string | null>(null)
  const bots = told.bots ?? []
  const at = sub?.chat ? groupOf(sub, told) : undefined
  const botId = picked ?? sub?.bot ?? at?.bot?.id ?? null
  const bot = bots.find(({ id }) => id === botId)
  const isBusy = doing.includes(`sub ${sub?.id ?? 'group'}`)
  const set = (edit: SubEdit) => acts.setSub(where, name, sub?.id ?? null, 'group', edit)
  const groups = (told.groups ?? []).filter((one) => (one.bot?.id ?? botId) === botId)
  /** To oneself first: whoever wants it in a group says so. One that does not know them can only speak in a group. */
  const pickBot = (id: string) => {
    setPicked(id)
    if (bots.find((one) => one.id === id)?.isKnown) void set({ on: true, bot: id, chat: null }).then(() => setPicked(null))
  }
  const about = !sub ? '选一个机器人，它把变化发到你和它的私聊，或者一个群'
    : !sub.on ? '关着，不再发'
      : sub.chat ? `${sub.everyones ? '这个迭代的变化' : '指给我的缺陷'} → 飞书群「${at?.name ?? '机器人不在的群'}」` : `关于我的缺陷 → 和「${bot?.name ?? '机器人'}」的私聊`
  const given = { acts, now: app.state.now, doing, sub, kind: 'group' as const, set, mark: html`<span class="tool big"><${Group} /></span>`, title: '一个机器人' }
  if (bots.length === 0 && !sub) return html`<${Line} ...${given} about=${html`你还没有机器人。<button class="link inline" onClick=${() => acts.showPage('feishu', 'bots')}>去建一个</button>，在飞书里点一次确认就行`} />`
  const places: Option[] = [
    { id: ALONE, name: '我和它的私聊', more: '只发关于我的', ...(!bot?.isKnown && { why: NOT_KNOWN }) },
    ...groups.map((one) => ({ id: one.chat, name: `飞书群「${one.name}」`, more: [one.chat === group && '这个迭代在飞书里绑的群', one.people && `${one.people} 人`].filter(Boolean).join(' · ') }))
  ]
  return html`
    <${Line} ...${given} about=${about} look=${sub?.chat ? () => acts.openLink(linkToChat(sub.chat!)) : undefined} turn=${sub && ((on: boolean) => set({ on }))}>
      <div class="row gap6 mt4 feishu-to">
        <${Picker} label="哪个机器人" hint="选一个机器人" value=${botId} disabled=${isBusy} pick=${pickBot} groups=${[{ title: '', options: bots.map((one): Option => ({ id: one.id, name: one.name, ...(!one.isKnown && { more: '认不出你，只能发到群里' }) })) }]} />
        ${bot && html`<${Picker} label="发到哪" hint="发到哪" value=${sub && !picked ? sub.chat ?? ALONE : null} disabled=${isBusy} groups=${[{ title: '', options: places }]}
          pick=${(id: string) => { setPicked(null); void set({ on: true, bot: bot.id, chat: id === ALONE ? null : id }) }} />`}
      </div>
      ${sub?.chat && html`<div class="tiny muted mt4">${IN_GROUP}</div>`}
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
  const copyKey = async () => {
    const answer = await acts.ask('feishu.project.signKey', { id: sub!.id })
    if (answer.ok) acts.copied(copy(answer.value ?? ''), '密钥')
    else acts.tell('danger', answer.text)
  }
  const title = !sub ? '一个网址（webhook）' : sub.isFeishu ? `飞书群的自定义机器人 ${sub.address?.split('/').at(-1) ?? ''}` : sub.address ?? '一个网址'
  return html`
    <${Line} acts=${acts} now=${app.state.now} doing=${doing} sub=${sub} kind="webhook" set=${set} title=${title} mark=${html`<span class="tool big"><${Link} /></span>`} look=${() => (sent ? setSent(null) : void look())}
      about=${sub?.isFeishu ? '变化直接出现在那个群里，不用建应用' : '把变化发到一个地址。飞书群的自定义机器人地址也行'} turn=${(on: boolean) => (sub ? set({ on }) : setOpen(!isOpen))}>
      ${sent && html`<pre class="code mt8">${sent.text}</pre><div class="tiny muted">不带备注和评论原话。${sub && !sub.isFeishu && html`每条带签名，对方用密钥能核对是我们发的。<button class="link tiny" onClick=${copyKey}>复制密钥</button>`}</div>`}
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
