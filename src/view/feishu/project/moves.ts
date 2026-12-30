/** 改状态: Feishu is asked where this defect can go now. Most often one press does it; only what it insists on is asked for first. */
import type { Ask, DefectPage, FoundPerson, Move } from '../../../feishu/project/protocol'
import { html, useState } from '../../lib/preact-htm.mjs'
import type { ProjectActs } from './acts'
import { Choose, Down, namesOf, Pop, Spin, State } from './parts'
import { isAway, type Moving, type ProjectState } from './state'

/** The most used are in sight, the others behind a press. */
const FIRST = 3

export function StateButton({ state, acts, page }: { state: ProjectState; acts: ProjectActs; page: DefectPage }) {
  const moving = state.moving?.ref.number === page.number ? state.moving : null
  return html`
    <span class="feishu-anchor">
      <button class="btn feishu-statebtn" aria-haspopup="dialog" aria-expanded=${moving !== null} title="改状态" disabled=${isAway(state)} onClick=${() => (moving ? acts.closeMoving() : acts.askMoves({ space: page.space, number: page.number }))}><${State} name=${page.state.name} isDone=${page.isDone} /><${Down} /></button>
      ${moving && html`<${Pop} label="改状态" role="dialog" onClose=${acts.closeMoving}><${Steps} state=${state} acts=${acts} page=${page} moving=${moving} /><//>`}
    </span>`
}

function Steps({ state, acts, page, moving }: { state: ProjectState; acts: ProjectActs; page: DefectPage; moving: Moving }) {
  if (moving.step === 'reading') return html`<div class="row gap6 small muted pad" role="status"><${Spin} />正在问飞书现在能改成哪几个……</div>`
  if (moving.step === 'doing') return html`<div class="row gap6 small muted pad" role="status"><${Spin} />正在改成 ${moving.move.to.name}……</div>`
  if (moving.step === 'failed') return html`<div class="pad" role="alert"><b>${moving.failure.kind === 'unsure' ? '不知道改了没有。' : '没有改。'}</b><div class="small mt4">${moving.failure.text}</div><div class="row gap6 mt8"><button class="btn sm" onClick=${() => { acts.changed(moving.ref); void acts.askMoves(moving.ref) }}>${moving.failure.kind === 'unsure' ? '看现在是什么' : '再试一次'}</button><button class="btn sm ghost" onClick=${acts.closeMoving}>知道了</button></div></div>`
  if (moving.step === 'ended') return html`<${NotMoved} acts=${acts} moving=${moving} />`
  if (moving.step === 'fill') return html`<${Fill} state=${state} acts=${acts} page=${page} moving=${moving} />`
  const { moves: { moves }, isAll } = moving
  if (moves.length === 0) return html`<div class="small muted pad">这个状态已经到头，飞书不让再改。</div>`
  const shown = isAll ? moves : moves.slice(0, FIRST)
  return html`
    <div class="tiny muted pad">现在能改成</div>
    ${shown.map((move: Move) => html`<button key=${move.id} class="entry" onClick=${() => acts.chooseMove(move)}><${State} name=${move.to.name} /></button>`)}
    ${moves.length > shown.length && html`<div class="line"></div><button class="entry muted" onClick=${acts.showAllMoves}>更多 ${moves.length - shown.length} 个</button>`}`
}

/** What Feishu insists on, and what else stands on its form. What cannot be filled in here has to be done there. */
function Fill({ state, acts, page, moving }: { state: ProjectState; acts: ProjectActs; page: DefectPage; moving: Extract<Moving, { step: 'fill' }> }) {
  const { asks, filled, move, isHeld } = moving
  const onlyThere = asks.filter(({ kind, isNeeded }) => kind === 'other' && isNeeded)
  const isMissing = asks.some(({ key, isNeeded }) => isNeeded && !filled[key]?.trim())
  const iterations = (state.iterations.value?.iterations ?? []).filter(({ space, isDone }) => space === page.space && !isDone)
  const people = [...new Map([page.me, ...page.waits, ...page.roles.flatMap((role) => role.people)].map((one) => [one.key, one])).values()]
  return html`
    <div class="pad">
      <div class="row gap6"><${State} name=${page.state.name} /><span class="muted">→</span><${State} name=${move.to.name} /></div>
      ${asks.filter(({ kind }) => kind !== 'other').map((ask) => html`<${OneAsk} key=${ask.key} ask=${ask} value=${filled[ask.key] ?? ''} people=${people} iterations=${iterations} put=${(value: string) => acts.fill(ask.key, value)} acts=${acts} space=${page.space} />`)}
      ${onlyThere.length > 0 && html`<div class="note warn mt8">${onlyThere.map(({ name }) => name).join('、')} 只能在飞书里填。<button class="link" onClick=${() => acts.openLink(page.link)}>到飞书里改</button></div>`}
      ${isHeld && html`<div class="note danger mt8" role="alert"><b>没有改。</b>填的里面像是有密码，单子上谁都看得到。去掉再改，或者 <button class="link" onClick=${() => acts.confirmMove(true)}>不是密码，照原样改</button></div>`}
      <div class="row gap6 mt8"><button class="btn sm ghost" onClick=${acts.chooseAnother}>← 换一个</button><span class="grow"></span><button class="btn sm pri" disabled=${isMissing} onClick=${() => acts.confirmMove()}>改成 ${move.to.name}</button></div>
    </div>`
}

/** Also on the card for a new defect: a space asks for the same kinds of things there. `iterations`: those of the space that go on. */
export function OneAsk({ ask, value, people, iterations, put, acts, space }: {
  ask: Ask; value: string; people: { key: string; name: string }[]; iterations: { id: string; name: string }[]; put: (value: string) => void; acts: Pick<ProjectActs, 'ask'>; space: string
}) {
  const { name, kind, isNeeded, choices = [] } = ask
  const none = { id: '', name: isNeeded ? '选一个' : '不填' }
  return html`
    <div class="lbl">${name}${!isNeeded && html`<span class="muted feishu-plain">（可以不填）</span>`}</div>
    ${kind === 'text' ? html`<input class="input" aria-label=${name} value=${value} onInput=${(event: Event) => put((event.target as HTMLInputElement).value)} />`
      : kind === 'person' ? html`<${Person} label=${name} value=${value} people=${people} none=${none} put=${put} acts=${acts} space=${space} />`
        : html`<${Choose} label=${name} value=${value} options=${[none, ...(kind === 'iteration' ? iterations : choices)]} pick=${put} />`}`
}

/** Whoever has to do with it is in the list; anybody else is looked for by their whole name, as Feishu finds nobody by a part. Of several who are called the same, this person says which. */
export function Person({ label, value, people, none, put, acts, space }: {
  label: string; value: string; people: { key: string; name: string }[]; none: { id: string; name: string }; put: (key: string, name?: string) => void; acts: Pick<ProjectActs, 'ask'>; space: string
}) {
  const [found, setFound] = useState<FoundPerson[]>([])
  const [alike, setAlike] = useState<FoundPerson[]>([])
  const [typed, setTyped] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  const all: FoundPerson[] = [...people, ...found.filter(({ key }) => !people.some((one) => one.key === key))]
  const labelOf = ({ key, name, about }: FoundPerson) => (all.some((one) => one.name === name && one.key !== key) ? `${name}（${about ?? key.slice(-6)}）` : name)
  const choose = ({ key, name }: FoundPerson) => {
    put(key, name)
    setAlike([])
    setTyped(null)
  }
  const look = async () => {
    setAlike([])
    setSaid('正在找……')
    const answer = await acts.ask('feishu.project.people', { space, name: typed!.trim() })
    if (!answer.ok || answer.value.length === 0) return setSaid(answer.ok ? '没有找到。要写全名或者邮箱' : answer.text)
    setFound([...found, ...answer.value.filter(({ key }) => !found.some((one) => one.key === key))])
    setSaid('')
    if (answer.value.length > 1) setAlike(answer.value)
    else choose(answer.value[0])
  }
  const pick = (key: string) => (key === '?' ? setTyped('') : put(key, all.find((one) => one.key === key)?.name))
  if (typed === null) return html`<${Choose} label=${label} value=${value} options=${[none, ...all.map((one) => ({ id: one.key, name: labelOf(one) })), { id: '?', name: '找别人……' }]} pick=${pick} />`
  return html`
    <div class="row gap6"><input class="input" aria-label=${`${label}：姓名或邮箱`} placeholder="姓名或邮箱" value=${typed} onInput=${(event: Event) => { setAlike([]); setTyped((event.target as HTMLInputElement).value) }} onKeyDown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && typed.trim()) void look() }} />
      <button class="btn sm" disabled=${!typed.trim()} onClick=${look}>找</button></div>
    ${said && html`<div class="tiny muted mt4" role="status">${said}</div>`}
    ${alike.length > 0 && html`<div class="tiny muted mt4" role="status">有 ${alike.length} 个人叫这个名字，是哪一个？</div>${alike.map((one) => html`<button key=${one.key} class="entry" onClick=${() => choose(one)}>${labelOf(one)}</button>`)}`}`
}

/** Feishu did not take it: whose turn it is, or who was faster, and what can be done now. */
function NotMoved({ acts, moving: { ref, move, how } }: { acts: ProjectActs; moving: Extract<Moving, { step: 'ended' }> }) {
  const known = html`<button class="btn sm ghost" onClick=${acts.closeMoving}>知道了</button>`
  if (how.outcome === 'raced') {
    return html`
      <div class="pad" role="alert"><b>没有改：${how.by?.name ?? '有人'} 刚刚已经改成了 ${how.to}。</b><div class="small mt4">单子已经不在你打开时的状态，飞书没收你的这一次。</div>
        <div class="row gap6 mt8"><button class="btn sm" onClick=${() => acts.askMoves(ref)}>看现在能改成哪几个</button>${known}</div></div>`
  }
  const { waits, why } = how
  const askThem = () => {
    acts.closeMoving()
    acts.draft(ref, waits[0], `麻烦改成 ${move.to.name}`)
  }
  return html`
    <div class="pad" role="alert"><b>${how.outcome === 'half' ? '填的写进去了，状态没有改。' : '没有改：飞书没让你改。'}</b>
      <div class="small mt4">${waits.length > 0 ? `这张单现在该 ${namesOf(waits)} 动手。请他改，或者找空间管理员。` : '请空间管理员看一下这个状态谁能改。'}</div><div class="tiny muted mt4">飞书说：${why}</div>
      <div class="row gap6 mt8 wrap">${waits.length > 0 && html`<button class="btn sm" onClick=${askThem}>在评论里请他改</button>`}${known}</div></div>`
}
