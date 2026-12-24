/** The dialogs about skills. Each is only there for something that one press must not do by itself: a password in what is shared, a program that will run here, something of this person's in the way, words in their name. */
import type { BeforeInstalling, Finding, How, Kind, PutIn, TeamServer, TeamSkill } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState, type Child } from '../lib/preact-htm.mjs'
import { Choice, Dialog, Tick } from '../parts/dialog'
import type { Own } from '../shell/page'
import type { ManyAbout, ShareAbout, SkillsActs } from './acts'
import { Changes, FileList } from './files'
import { CardsToShare, ManyServer } from './server-dialogs'
import { isAdminIn, teamOf, type SkillsState } from './state'
import { Where } from './where'
import { howWords } from './words'

type Mine = Own<SkillsState, SkillsActs>
type Given = { app: App; own: Mine; about: unknown }

export const Cancel = ({ app, name = '取消' }: { app: App; name?: string }) => html`<button class="btn" onClick=${app.acts.closeDialog}>${name}</button>`
/** What the thing in front of this person is, where that is not in the title. */
export const Under = ({ children }: { children?: Child }) => html`<div class="small muted">${children}</div>`
/** It was taken back or ended while the dialog was open. */
export const NotThere = ({ app }: { app: App }) => html`<${Dialog} title="已经不在了" onClose=${app.acts.closeDialog} foot=${html`<button class="btn pri" onClick=${app.acts.closeDialog}>好了</button>`}>它下架了，或者收回了。<//>`

/** Reads what has to be seen first, anew when the choice is another one. */
function useLook(acts: SkillsActs, id: string, how: How): { look: BeforeInstalling | null; trouble: string } {
  const [state, setState] = useState<{ look: BeforeInstalling | null; trouble: string }>({ look: null, trouble: '' })
  useEffect(() => {
    let isStill = true
    setState({ look: null, trouble: '' }) // of another choice nothing holds
    const asked = how.where === 'once' ? { ...how, where: 'everywhere' as const } : how
    void acts.ask('skills.look', { id, how: asked }).then((answer) => { if (isStill) setState(answer.ok ? { look: answer.value, trouble: '' } : { look: null, trouble: answer.text }) })
    return () => { isStill = false }
  }, [id, JSON.stringify(how)])
  return state
}

const seenOf = ({ clashes }: BeforeInstalling) => Object.fromEntries(clashes.map(({ place, clash }) => [place, clash.mark]))
const inTheWay = (look: BeforeInstalling | null) => look?.clashes.filter(({ clash }) => clash.state === 'other' || clash.state === 'changed') ?? []

// ----- installing one -----

export function Install({ app, own, about }: Given) {
  const { id, how: first, from } = about as { id: string; how: How; from?: { agent?: string; workspaceId?: string } }
  const { state, acts } = own
  const one = teamOf(state, 'skill').find((each) => each.id === id) as TeamSkill | undefined
  const [how, setHow] = useState<How>(first)
  const [isChoosing, setChoosing] = useState(Boolean(from))
  /** What it is called when this person keeps both. */
  const [other, setOther] = useState('')
  const { look, trouble } = useLook(acts, id, how)
  const isOnce = how.where === 'once'
  const clashes = isOnce ? [] : inTheWay(look)
  const isClash = clashes.length > 0
  useEffect(() => {
    let isStill = true
    setOther('')
    if (isClash && one) void acts.freeName(id, one.name, how).then((name) => { if (isStill) setOther(name) })
    return () => { isStill = false }
  }, [id, isClash, JSON.stringify(how)])
  if (!one) return html`<${NotThere} app=${app} />`
  const blocked = isOnce ? [] : look?.clashes.filter(({ clash }) => clash.state === 'blocked') ?? []
  const runs = look?.files.filter((file) => file.runs) ?? []
  // What is more than words, and no program that anybody would know as one: all of it is there to be read.
  const isOdd = Boolean(look?.runs) && runs.length === 0
  const doing = state.doing[id]
  const cannot = !look || Boolean(doing) || blocked.length > 0
  const go = async (as = '') => {
    if (isOnce) {
      app.acts.closeDialog()
      return acts.useNow({ kind: 'skill', id, once: one.fingerprint }, one)
    }
    if (await acts.install(one, { how, ...(as ? { as } : { ...(isClash && { replaces: true }), seen: look ? seenOf(look) : undefined }) })) app.acts.closeDialog()
  }
  const buttons = isClash
    ? html`<${Cancel} app=${app} name="不装" /><button class="btn" disabled=${cannot || !other} onClick=${() => void go(other)}>两个都留</button><button class="btn pri" disabled=${cannot} onClick=${() => void go()}>${doing ?? '换掉'}</button>`
    : html`<${Cancel} app=${app} /><button class="btn pri" disabled=${cannot} onClick=${() => void go()}>${doing ?? (isOnce ? '用这一次' : '安装')}</button>`
  return html`
    <${Dialog} title=${`安装 ${one.title}`} onClose=${app.acts.closeDialog} foot=${buttons}>
      <${Under}>${one.owner} 的，第 ${one.version} 版<//>
      ${trouble && html`<div class="note danger mt8" role="alert">${trouble}</div>`}
      ${blocked.map(({ place, name, clash }) => html`<div key=${place} class="note danger mt8">${blocked.length > 1 || place !== 'local' ? `${name}：` : ''}${clash.why}。</div>`)}
      ${isClash && html`
        <div class="note warn mt8"><b>你已经有一个叫 ${one.name} 的，内容不一样。</b>
          <div class="small mono anywhere">${clashes.map(({ clash }) => clash.folders.join('、')).join('；')}</div>
          <div class="small">换掉：用 ${one.owner} 的，你那份存到旁边，找得回来。</div>
          ${other && html`<div class="small">两个都留：${one.owner} 的叫 ${other}。</div>`}</div>`}
      ${!isOnce && look?.others.map(({ text }, nth) => html`<div key=${nth} class="note plain mt8">${text}</div>`)}
      ${isOdd && html`<div class="note warn mt8">装以前看一眼：${look!.runs}。</div><div class="mt4"><${FileList} files=${look!.files} /></div>`}
      ${(runs.length > 0 || one.runsAtOnce || one.asksNothingFor) && html`
        <div class="mt8">装上以后，AI 会直接在你的电脑上运行${runs.length > 0 ? `这 ${runs.length} 个` : '它写的命令'}，不再问你：</div>
        ${runs.length > 0 && html`<div class="mt4"><${FileList} files=${runs} /></div>`}
        ${one.runsAtOnce && html`<div class="small mt4">SKILL.md 里有一打开就执行的命令，点开它看一眼：</div><div class="mt4"><${FileList} files=${look?.files.filter(({ path }) => path === 'SKILL.md') ?? []} /></div>`}
        ${one.asksNothingFor && html`<div class="small mt4 anywhere">用这些工具时不会问你：${one.asksNothingFor}</div>`}`}
      ${!look && !trouble && html`<div class="small muted mt8" role="status">正在读里面的文件……</div>`}
      ${one.needed ? html`<div class="small muted mt8">团队定的，人人都要有：装给全部 AI、所有项目。</div>` : html`
        <button class="fold mt8" aria-expanded=${isChoosing} onClick=${() => setChoosing(!isChoosing)}>${isChoosing ? '▾' : '▸'} 装到：${howWords(how, state.choices.value)}</button>
        ${isChoosing && html`<${Where} own=${own} kind="skill" value=${how} onPick=${setHow} first=${from} />`}`}
    <//>`
}

// ----- a newer version -----

export function Update({ app, own, about }: Given) {
  const { id } = about as { id: string }
  const { state, acts } = own
  const one = teamOf(state, 'skill').find((each) => each.id === id) as TeamSkill | undefined
  const isEdited = state.skills.value?.local.some((each) => each.id === id && (each.isEdited || each.state === 'edited')) ?? false
  const [keep, setKeep] = useState<'mine' | 'new'>(isEdited ? 'mine' : 'new')
  const [isSeen, setSeen] = useState(false)
  const { look, trouble } = useLook(acts, id, acts.howNow())
  if (!one) return html`<${NotThere} app=${app} />`
  const isNew = keep === 'new' || one.needed
  const isToBeSeen = Boolean(look?.runs)
  // What everybody is to have goes to its new version; their own changes are not lost.
  const mayKeep = isEdited && !one.needed
  const doing = state.doing[id]
  const go = async () => {
    if (keep === 'mine' && !one.needed) await acts.leave(one)
    else if (!await acts.update(one, isEdited)) return
    app.acts.closeDialog()
  }
  return html`
    <${Dialog} title=${`${one.title} 有新版`} onClose=${app.acts.closeDialog}
      foot=${html`<${Cancel} app=${app} name="先不换" /><button class="btn pri" disabled=${!look || Boolean(doing) || (isNew && isToBeSeen && !isSeen)} onClick=${() => void go()}>${doing ?? (isNew ? '更新' : '留着我的')}</button>`}>
      <${Under}>${one.owner} · ${look?.from ? `第 ${look.from} 版 → ` : ''}第 ${one.version} 版<//>
      ${(look?.notes ?? []).filter(({ note }) => note).map(({ version, note }) => html`<div key=${version} class="skills-quote">“${note}”</div>`)}
      ${trouble && html`<div class="note danger mt8" role="alert">${trouble}</div>`}
      ${look && html`<${Changes} changes=${look.changes} />`}
      ${look && look.changes.length === 0 && html`<div class="small muted mt8">和你这份一样。</div>`}
      ${isEdited && !mayKeep && html`<div class="note plain mt8">你改过这一份。它会存到旁边，找得回来；想让大家都用你的改法，提给管理员。</div>`}
      ${mayKeep && html`
        <div role="radiogroup" aria-label="你改过这一份">
          <${Choice} on=${keep === 'mine'} title="留着我的" about="你改过这一份" onPick=${() => setKeep('mine')} />
          <${Choice} on=${keep === 'new'} title="换成新版" about="我的那份存到旁边，找得回来" onPick=${() => setKeep('new')} />
        </div>`}
      ${isToBeSeen && isNew && html`<div class="note warn mt8">${look!.runs}。</div><${Tick} on=${isSeen} title="改过的地方我看过了" onChange=${setSeen} />`}
    <//>`
}

// ----- several at once -----

export function Many({ app, own, about }: Given) {
  const { kind, ids, done } = about as ManyAbout
  const { state, acts } = own
  const [how, setHow] = useState<How>(acts.howNow())
  const [isChoosing, setChoosing] = useState(false)
  /** How each is to go in, once it was looked at; one that is not here is not ready. */
  const [ready, setReady] = useState<Record<string, () => Promise<boolean>>>({})
  const [isGoing, setGoing] = useState(false)
  const all = ids.map((id) => teamOf(state, kind).find((one) => one.id === id)).filter((one) => one !== undefined && one.here === 'no')
  const word = kind === 'mcp' ? '添加' : '安装'
  const isReady = Object.keys(ready).filter((id) => all.some((one) => one!.id === id))
  const go = async () => {
    setGoing(true)
    for (const id of isReady) await ready[id]()
    setGoing(false)
    if (isReady.length === all.length) app.acts.closeDialog()
  }
  const settle = (id: string) => (install: (() => Promise<boolean>) | null) => setReady((now) => {
    const { [id]: _, ...rest } = now
    return install ? { ...rest, [id]: install } : rest
  })
  return html`
    <${Dialog} title=${done.length > 0 ? `还有 ${all.length} 个要你看一下` : `${all.length} 个要你看一下`} filled=${isReady.length > 0} onClose=${app.acts.closeDialog}
      foot=${html`<${Cancel} app=${app} name=${all.length === 0 ? '好了' : `跳过这 ${all.length - isReady.length} 个`} /><button class="btn pri" disabled=${isReady.length === 0 || isGoing} onClick=${() => void go()}>${isGoing ? `正在${word}…` : `${word}${isReady.length > 0 ? `这 ${isReady.length} 个` : ''}`}</button>`}>
      ${done.length > 0 && html`<${Under}>已经装好了：<span class="mono anywhere">${done.join('、')}</span><//>`}
      <button class="fold mt8" aria-expanded=${isChoosing} onClick=${() => setChoosing(!isChoosing)}>${isChoosing ? '▾' : '▸'} 都装到：${howWords(how, state.choices.value)}</button>
      ${isChoosing && html`<${Where} own=${own} kind=${kind} value=${how} onPick=${setHow} />`}
      ${all.map((one) => (kind === 'mcp'
        ? html`<${ManyServer} key=${one!.id} own=${own} one=${one as TeamServer} how=${how} onReady=${settle(one!.id)} />`
        : html`<${ManySkill} key=${one!.id} own=${own} one=${one as TeamSkill} how=${how} onReady=${settle(one!.id)} />`))}
    <//>`
}

/** One of several: what will run, looked at in its row, and whether it goes somewhere else than the others. */
function ManySkill({ own, one, how: forAll, onReady }: { own: Mine; one: TeamSkill; how: How; onReady: (install: (() => Promise<boolean>) | null) => void }) {
  const { acts } = own
  const [how, setHow] = useState<How | null>(null)
  const [isOpen, setOpen] = useState(false)
  const [isSeen, setSeen] = useState(false)
  const chosen = how ?? forAll
  const { look, trouble } = useLook(acts, one.id, chosen)
  const clashes = inTheWay(look)
  const blocked = look?.clashes.find(({ clash }) => clash.state === 'blocked')
  const isBlocked = Boolean(trouble || blocked)
  useEffect(() => { onReady(isSeen && look && !isBlocked ? () => acts.install(one, { how: chosen, ...(clashes.length > 0 && { replaces: true }), seen: seenOf(look) }) : null) }, [isSeen, look, isBlocked, JSON.stringify(chosen)])
  const why = trouble || (look ? `${look.toSee || '看一眼里面的文件'}${clashes.length > 0 ? '，会换掉，你那份存到旁边' : ''}` : '正在读里面的文件……')
  return html`
    <div class="skills-doubt">
      <div class="row gap6"><div class="col grow"><span class="mono cut">${one.name}</span><span class=${`small ${isBlocked ? 'dangerfg' : isSeen ? 'muted' : 'warnfg'}`}>${isSeen && !isBlocked ? '看过了' : why}</span></div>
        <button class="btn sm" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '收起' : '看一下'}</button></div>
      ${isOpen && html`
        <div class="mt4">
          ${look && html`<${FileList} files=${look.files.filter(({ runs, path }) => runs || path === 'SKILL.md')} />`}
          <${Tick} on=${isSeen} title="看过了，装上它" onChange=${setSeen} />
          <button class="fold" aria-expanded=${how !== null} onClick=${() => setHow(how ? null : forAll)}>${how ? '▾ 和大家一样' : '▸ 这一个装到别处'}</button>
          ${how && html`<${Where} own=${own} kind="skill" value=${how} onPick=${setHow} />`}
        </div>`}
    </div>`
}

// ----- sharing: what has to be looked at -----

export function Share({ app, own, about }: Given) {
  const { kind, doubts, done, isUpdate } = about as ShareAbout
  if (kind === 'mcp') return html`<${CardsToShare} app=${app} own=${own} keys=${doubts.map(({ key }) => key)} isUpdate=${isUpdate} />`
  return html`<${Doubts} app=${app} own=${own} doubts=${doubts} done=${done} isUpdate=${isUpdate} />`
}

type Settled = Record<string, 'fine' | 'with' | undefined>

/** For an administrator, those in which something was found; for anybody else, all of them, as they are to say why. */
function Doubts({ app, own: { state, acts }, doubts, done, isUpdate }: { app: App; own: Mine } & Omit<ShareAbout, 'kind'>) {
  const isAdmin = isAdminIn(state)
  const [why, setWhy] = useState('')
  const [settled, setSettled] = useState<Settled>({})
  const [looking, setLooking] = useState('')
  const [isGoing, setGoing] = useState(false)
  const [wrong, setWrong] = useState<Record<string, string>>({})
  const [left, setLeft] = useState(doubts)
  const others = (one: ShareAbout['doubts'][number]) => one.findings.filter(({ kind }) => kind === 'with')
  const isStopped = ({ findings }: ShareAbout['doubts'][number]) => findings.some(({ kind }) => kind === 'stop')
  /** Whether somebody needs another skill for it is their own affair: it is shared without that as well. */
  const isReady = (one: ShareAbout['doubts'][number]) => !isStopped(one) && (!one.findings.some(({ kind }) => kind === 'ask') || settled[one.key] === 'fine')
  const ready = left.filter(isReady)
  const go = async () => {
    setGoing(true)
    const [shared, failed, sent] = [[] as string[], {} as Record<string, string>, [] as PutIn[]]
    for (const one of ready) {
      const answer = await acts.ask('skills.share', { key: one.key, why: why.trim(), settled: one.findings.flatMap(({ kind, mark }) => (kind === 'ask' && mark ? [mark] : [])) })
      if (!answer.ok) {
        failed[one.key] = answer.text
        continue
      }
      shared.push(one.key)
      sent.push(answer.value)
      if (settled[`with ${one.key}`] !== 'with') continue
      for (const { other } of others(one)) {
        const key = state.skills.value?.local.find(({ name }) => name === other)?.key
        const also = key ? await acts.ask('skills.share', { key, why: why.trim() || `${one.name} 要用到它` }) : null
        if (also && !also.ok) acts.tell('warn', `${other} 没有一起${isAdmin ? '发布' : '提'}：${also.text}`)
      }
    }
    setGoing(false)
    setWrong(failed)
    const still = left.filter(({ key }) => !shared.includes(key))
    setLeft(still)
    if (Object.keys(failed).length > 0) return
    app.acts.closeDialog()
    acts.saidOf(sent, isUpdate, still.length)
  }
  const [own, borrowed] = [done.filter(({ from }) => !from), done.filter(({ from }) => from)]
  const named = (words: string, all: { name: string }[]) => all.length > 0 && html`<div class="skills-checkline start"><span class="okfg">✓</span><span class="grow">${words}<span class="mono small anywhere">${all.map(({ name }) => name).join('、')}</span></span></div>`
  const [first] = left
  return html`
    <${Dialog} title=${done.length > 0 ? `还有 ${left.length} 个没发布，要你看一下` : left.length === 1 ? (isAdmin ? `发布 ${first.name}` : `把 ${first.name} 提给管理员`) : isAdmin ? `${left.length} 个要你看一下` : `把这 ${left.length} 个提给管理员`} filled=${why.trim() !== ''} onClose=${app.acts.closeDialog}
      foot=${html`<${Cancel} app=${app} name=${done.length === 0 ? '取消' : left.length === 1 ? `跳过 ${first.name}` : `跳过这 ${left.length} 个`} /><button class="btn pri" disabled=${ready.length === 0 || isGoing || (!isAdmin && !why.trim())} onClick=${() => void go()}>${isGoing ? '正在送…' : `${isAdmin ? (isUpdate ? '发布新版' : '发布') : '提给管理员'}${left.length > 1 && ready.length > 0 ? `这 ${ready.length} 个` : ''}`}</button>`}>
      ${done.length > 0 && html`<div class="lbl">已经发布了</div>${named('', own)}${named('不是你写的，写明了从哪来：', borrowed)}<div class="lbl">还没有</div>`}
      ${left.map((one) => html`<${Doubt} key=${one.key} acts=${acts} one=${one} isOpen=${looking === one.key} isFine=${settled[one.key] === 'fine'} isWith=${settled[`with ${one.key}`] === 'with'} wrong=${wrong[one.key]}
        onOpen=${() => setLooking(looking === one.key ? '' : one.key)} onFine=${() => { setSettled({ ...settled, [one.key]: settled[one.key] ? undefined : 'fine' }); setLooking('') }} onWith=${() => setSettled({ ...settled, [`with ${one.key}`]: settled[`with ${one.key}`] ? undefined : 'with' })} />`)}
      ${!isAdmin && html`
        <label class="lbl" for="skills-why">${isUpdate ? '改了什么，为什么' : '为什么要放进团队'}</label>
        <input id="skills-why" class="input" value=${why} placeholder="例如：每周都要做一次，现在每个人的做法不一样" onInput=${(event: Event) => setWhy((event.target as HTMLInputElement).value)} />`}
      ${ready.length > 0 && html`<div class="small muted mt12">${isAdmin ? '全团队都能看到里面的每个文件，装上以后会在他们的电脑上运行。' : '管理员看得到里面的每个文件。他发布以后，全团队都能装；退回的话会告诉你原因。'}</div>`}
    <//>`
}

function Doubt({ acts, one: { key, name, findings }, isOpen, isFine, isWith, wrong, onOpen, onFine, onWith }: {
  acts: SkillsActs; one: ShareAbout['doubts'][number]; isOpen: boolean; isFine: boolean; isWith: boolean; wrong?: string; onOpen: () => void; onFine: () => void; onWith: () => void
}) {
  const [stops, asks, others, notes] = (['stop', 'ask', 'with', 'note'] as const).map((kind) => findings.filter((one) => one.kind === kind))
  const lines = [...stops, ...asks].filter(({ file }) => file)
  const [main] = [...stops, ...asks]
  const text = !main ? '' : asks.length > 1 && main.kind === 'ask' ? `${main.text}，另外还有 ${asks.length - 1} 处` : main.text
  const isFineAsItIs = !main && others.length === 0
  const more = (finding: Finding, nth: number) => html`
    <div key=${nth} class="mt4"><div class="tiny muted">${finding.file}${finding.line ? ` 第 ${finding.line} 行` : ''}${finding.shown ? '，值已经遮住' : ''}</div>${finding.shown && html`<div class="code">${finding.shown}</div>`}
      <button class="btn sm" onClick=${() => void acts.showFolder(key, finding.file)}>打开文件夹</button></div>`
  return html`
    <div class="skills-doubt">
      ${isFineAsItIs && html`<div class="row gap6"><div class="col grow"><span class="mono cut">${name}</span><span class="small muted">查过了，没有密码</span></div></div>`}
      ${main && html`<div class="row gap6"><div class="col grow"><span class="mono cut">${name}</span><span class=${`small anywhere ${stops.length > 0 ? 'dangerfg' : isFine ? 'muted' : 'warnfg'}`}>${isFine ? '你说是例子，照样送' : text}</span></div>
        ${lines.length > 0 && html`<button class="btn sm" aria-expanded=${isOpen} onClick=${onOpen}>看一下</button>`}</div>`}
      ${others.length > 0 && html`<div class="row gap6"><div class="col grow">${!main && html`<span class="mono cut">${name}</span>`}<span class=${`small ${isWith ? 'muted' : 'warnfg'}`}>${isWith ? `和 ${others.map(({ other }) => other).join('、')} 一起送` : others.map((one) => one.text).join('，')}</span></div><button class="btn sm" onClick=${onWith}>${isWith ? '撤销' : '一起送'}</button></div>`}
      ${wrong && html`<div class="small dangerfg anywhere" role="alert">${wrong}</div>`}
      ${isOpen && html`<div class="mt4">${lines.map(more)}${stops.length === 0 && asks.length > 0 && html`<div class="mt8"><button class="btn sm" onClick=${onFine}>${isFine ? '还是不送' : '是例子，照样送'}</button></div>`}${stops.length > 0 && html`<div class="small muted mt4">改掉以后再按一次。</div>`}</div>`}
      ${notes.map(({ text: words }, nth) => html`<div key=${nth} class="tiny muted anywhere">${words}</div>`)}
    </div>`
}

// ----- taking it back, and saying that it does not work -----

export function TakeBack({ app, own: { acts }, about }: Given) {
  const { id, name, users, kind } = about as { id: string; name: string; users: { id: string; name: string }[]; kind: Kind }
  const [why, setWhy] = useState('')
  const [state, setState] = useState<{ step: 'ask' | 'doing' | 'done'; text: string; taken: { name: string; computer: string; isDone: boolean }[] }>({ step: 'ask', text: '', taken: [] })
  // Computers that are connected do it at once, and say so one after the other.
  useEffect(() => {
    if (state.step !== 'done' || state.taken.every(({ isDone }) => isDone)) return
    const looking = setInterval(() => void acts.ask('skills.withdrawn', { id }).then((answer) => { if (answer.ok) setState((now) => ({ ...now, taken: answer.value.taken ?? [] })) }), 3_000)
    return () => clearInterval(looking)
  }, [state.step, state.taken.filter(({ isDone }) => isDone).length])
  const go = async () => {
    setState({ step: 'doing', text: '', taken: [] })
    const answer = await acts.ask('skills.withdraw', { id, why: why.trim() })
    setState(answer.ok ? { step: 'done', text: '', taken: answer.value.taken ?? [] } : { step: 'ask', text: answer.text, taken: [] })
  }
  if (state.step === 'done') {
    const done = state.taken.filter(({ isDone }) => isDone).length
    const close = () => { app.acts.closeDialog(); app.acts.closeAllBeside() }
    return html`
      <${Dialog} title=${`收回了 ${name}`} onClose=${close} foot=${html`<button class="btn pri" onClick=${close}>好了</button>`}>
        <div class="strong">${state.taken.length === 0 ? '没有人装着，只从团队里拿掉了' : `${state.taken.length} 台电脑里，${done} 台已经移走`}</div>
        ${state.taken.map(({ name: who, computer, isDone }, nth) => html`<div key=${nth} class="skills-checkline"><span class=${isDone ? 'okfg' : 'muted'}>${isDone ? '✓' : '○'}</span><span class="grow cut">${who} 的 ${computer}</span><span class="small muted">${isDone ? '已移走，告诉他了' : '没连上，连上就移走'}</span></div>`)}
        <div class="small muted mt8">已经开着的对话可能读过它了，请大家关掉重开。它以前做过什么，收不回来。${kind === 'mcp' ? '填过的密钥请各自换掉。自己粘贴进 Orca 的，要本人去移除，他会收到通知。' : ''}</div>
      <//>`
  }
  return html`
    <${Dialog} title=${`收回 ${name}？`} filled=${why.trim() !== ''} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} /><button class="btn pri danger" disabled=${!why.trim() || state.step === 'doing'} onClick=${() => void go()}>${state.step === 'doing' ? '正在收回…' : '收回'}</button>`}>
      <div>${users.length > 0 ? `从 ${users.map((one) => one.name).join('、')} 的电脑上移走，移走不删，每个人都会收到原因。` : '没有人装着，只从团队里拿掉。'}</div>
      <label class="lbl" for="skills-why">为什么收回</label>
      <input id="skills-why" class="input" value=${why} onInput=${(event: Event) => setWhy((event.target as HTMLInputElement).value)} placeholder="例如：第 2 版会清错库" />
      ${state.text && html`<div class="note danger mt8" role="alert">没有收回：${state.text}</div>`}
    <//>`
}

/** Words in this person's name: they stand here before they go. */
export function TellTrouble({ app, own: { state, acts }, about }: Given) {
  const { id } = about as { id: string }
  const one = [...teamOf(state, 'skill'), ...teamOf(state, 'mcp')].find((each) => each.id === id)
  const [words, setWords] = useState('')
  const [isGoing, setGoing] = useState(false)
  if (!one) return html`<${NotThere} app=${app} />`
  const go = async () => {
    setGoing(true)
    if (await acts.trouble(one, words.trim())) return app.acts.closeDialog()
    setGoing(false)
  }
  return html`
    <${Dialog} title="告诉管理员" filled=${words.trim() !== ''} onClose=${app.acts.closeDialog} foot=${html`<${Cancel} app=${app} /><button class="btn pri" disabled=${!words.trim() || isGoing} onClick=${() => void go()}>告诉他</button>`}>
      <${Under}>${one.title} 不好用${one.ownerId ? `。${one.owner} 也会看到` : ''}<//>
      <textarea class="input mt8" aria-label="哪里不好用" value=${words} placeholder="例如：第 2 步停了，在 Windows 上找不到命令" onInput=${(event: Event) => setWords((event.target as HTMLTextAreaElement).value)}></textarea>
    <//>`
}
