/** 改处理人、优先级、严重程度, in the place where it stands: Feishu is asked how it is now and what it can be, and when it says no, who can do it. */
import type { Changeable, Changed, Choices, DefectPage, DefectRef } from '../../../feishu/project/protocol'
import type { Failure } from '../../../protocol'
import { html, useEffect, useState } from '../../lib/preact-htm.mjs'
import type { ProjectActs } from './acts'
import { Person } from './moves'
import { Choose, namesOf, Spin } from './parts'

type Step =
  | { is: 'reading' }
  | { is: 'choose' | 'doing'; choices: Choices; to: { id: string; name: string }[] }
  | { is: 'ended'; choices: Choices; wanted: string; how: Exclude<Changed, { outcome: 'changed' }> }
  | { is: 'failed'; failure: Failure }

/** As the page calls them. What the space in Feishu calls them (`Choices.name`), as 经办人, is for what is read there. */
const CALLED: Record<Changeable, string> = { severity: '严重程度', priority: '优先级', fixer: '处理人' }
const isSame = (one: { id: string }[], other: { id: string }[]) => one.length === other.length && one.every(({ id }) => other.some((two) => two.id === id))
const wordsOf = (those: { name: string }[]) => those.map(({ name }) => name).join('、')

export function Change({ acts, page, what, close }: { acts: ProjectActs; page: DefectPage; what: Changeable; close: () => void }) {
  const ref: DefectRef = { space: page.space, number: page.number }
  const [step, setStep] = useState<Step>({ is: 'reading' })
  const read = async () => {
    setStep({ is: 'reading' })
    // What it was the last time is there at once. Whoever presses by that changes it only where it is so still: see `raced`.
    const answer = await acts.askWithLast('feishu.project.choices', { ...ref, what }, (last) => setStep((step) => (step.is === 'reading' ? { is: 'choose', choices: last, to: last.now } : step)))
    setStep((step) => {
      if (step.is !== 'reading' && step.is !== 'choose') return step // pressed meanwhile
      if (!answer.ok) return { is: 'failed', failure: answer }
      const { now, options, isPerson } = answer.value
      const isKept = step.is === 'choose' && !isSame(step.to, step.choices.now) && (isPerson || step.to.every(({ id }) => options.some((one) => one.id === id)))
      return { is: 'choose', choices: answer.value, to: isKept ? step.to : now }
    })
  }
  useEffect(() => { void read() }, [what])

  if (step.is === 'reading') return html`<div class="row gap6 small muted" role="status"><${Spin} />正在问飞书现在是什么、能改成什么……</div>`
  if (step.is === 'failed') {
    return html`<div class="note danger" role="alert"><b>${step.failure.kind === 'unsure' ? '不知道改了没有。' : '没有改。'}</b>${step.failure.text} <button class="link" onClick=${read}>${step.failure.kind === 'unsure' ? '看现在是什么' : '再试一次'}</button> <button class="link" onClick=${close}>不改了</button></div>`
  }
  if (step.is === 'ended') return html`<${NotChanged} acts=${acts} defect=${ref} step=${step} again=${read} close=${close} />`

  const { choices, to } = step
  const isDoing = step.is === 'doing'
  const pick = (those: Choices['now']) => setStep({ is: 'choose', choices, to: those })
  const go = async () => {
    setStep({ is: 'doing', choices, to })
    const answer = await acts.ask('feishu.project.change', { ...ref, what, from: choices.now.map(({ id }) => id), to: to.map(({ id }) => id) })
    acts.changed(ref)
    if (!answer.ok) return setStep({ is: 'failed', failure: answer })
    if (answer.value.outcome !== 'changed') return setStep({ is: 'ended', choices, wanted: wordsOf(to), how: answer.value })
    const { now, waits } = answer.value
    acts.tell('ok', `${CALLED[what]}改成了 ${now}${waits.length > 0 ? `，现在等 ${namesOf(waits)}` : ''}。`)
    close()
  }
  return html`
    <div class="card">
      <div class="lbl">${CALLED[what]}</div>
      ${choices.isPerson ? html`<${People} acts=${acts} page=${page} choices=${choices} to=${to} pick=${pick} isDoing=${isDoing} />`
        : html`<${Choose} label=${CALLED[what]} value=${to[0]?.id ?? ''} disabled=${isDoing} options=${[...(to.length === 0 ? [{ id: '', name: '选一个' }] : []), ...choices.options]} pick=${(id: string) => pick(choices.options.filter((one) => one.id === id))} />`}
      <div class="row gap6 mt8">
        <button class="btn sm pri" disabled=${isDoing || to.length === 0 || isSame(to, choices.now)} onClick=${go}>${isDoing ? '正在改…' : to.length > 0 && !isSame(to, choices.now) ? `改成 ${wordsOf(to)}` : '改'}</button>
        <button class="btn sm ghost" disabled=${isDoing} onClick=${close}>取消</button>
      </div>
      ${choices.isPerson && html`<div class="tiny muted mt4">飞书会通知新的${CALLED[what]}。</div>`}
    </div>`
}

/** Mostly there is one, and whoever is chosen takes their place; where there are several, each can go, and another can come. */
function People({ acts, page, choices, to, pick, isDoing }: { acts: ProjectActs; page: DefectPage; choices: Choices; to: Choices['now']; pick: (those: Choices['now']) => void; isDoing: boolean }) {
  const known = [...new Map([page.me, ...page.waits, ...page.roles.flatMap((role) => role.people)].map((one) => [one.key, one])).values()]
  const isMany = choices.now.length > 1
  const add = (key: string, name?: string) => {
    if (!key || to.some(({ id }) => id === key)) return
    const one = { id: key, name: name ?? key }
    pick(isMany ? [...to, one] : [one])
  }
  return html`
    ${isMany && html`<div class="row gap6 wrap">${to.map((one) => html`<button key=${one.id} class="chip on" title="去掉" disabled=${isDoing} onClick=${() => pick(to.filter(({ id }) => id !== one.id))}>${one.name} ×</button>`)}</div>`}
    <div class=${isMany ? 'mt4' : ''}><${Person} label=${CALLED.fixer} value=${isMany ? '' : to[0]?.id ?? ''} people=${[...known, ...to.filter(({ id }) => !known.some(({ key }) => key === id)).map(({ id, name }) => ({ key: id, name }))]} none=${{ id: '', name: isMany ? '加一个人' : '选一个' }} put=${add} acts=${acts} space=${page.space} /></div>`
}

/** Feishu did not take it, or somebody was faster: who can do it, and what can be done now. */
function NotChanged({ acts, defect, step: { choices, wanted, how }, again, close }: { acts: ProjectActs; defect: DefectRef; step: Extract<Step, { is: 'ended' }>; again: () => void; close: () => void }) {
  if (how.outcome === 'raced') {
    return html`<div class="note warn" role="alert"><b>没有改：${how.by?.name ?? '有人'} 刚刚改成了 ${how.now}。</b><div class="row gap6 mt4"><button class="btn sm" onClick=${again}>再改</button><button class="btn sm ghost" onClick=${close}>就这样</button></div></div>`
  }
  const [{ waits, why }, called] = [how, CALLED[choices.what]]
  const askThem = () => {
    close()
    acts.draft(defect, waits[0], `麻烦把${choices.name}改成 ${wanted}`)
  }
  return html`
    <div class="note danger" role="alert"><b>没有改：飞书没让你改。</b>${waits.length > 0 ? `这张单现在该 ${namesOf(waits)} 动手。请他改，或者找空间管理员。` : `请空间管理员看一下谁能改${called}${choices.name === called ? '' : `（飞书里叫“${choices.name}”）`}。`}
      <div class="tiny mt4">飞书说：${why}</div>
      <div class="row gap6 mt4 wrap">${waits.length > 0 && html`<button class="btn sm" onClick=${askThem}>在评论里请他改</button>`}<button class="btn sm ghost" onClick=${close}>知道了</button></div></div>`
}
