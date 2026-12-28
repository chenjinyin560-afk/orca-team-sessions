/** What stays in sight above everything: that the server cannot be reached, and what the last things done led to. */
import type { Shared, Status } from '../../protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { againWords, unsureIn, type Message } from '../logic/outgoing'
import { isCalled, keyOfOwn } from '../logic/records'
import { pageIn } from '../shell/pages'
import type { Notice, State } from '../store'
import { copy } from './code'
import { CopyPrompt } from './copy-prompt'
import { Cross } from './icons'
import { Linked } from './linked'
import { useTwoLines } from './two-lines'

/** These stay for as long as they are true, and go by themselves. */
export function Bars({ status }: { status: Status }) {
  if (!status.me) return null
  return html`
    <div class="bars">
      ${!status.online && html`<div class="bar" role="status"><b>连不上团队服务器，正在重试。</b>看到的可能不是最新的。</div>`}
      ${status.problem && html`<div class="bar" role="status"><b>这台电脑上的会话没有连上团队服务器。</b>${status.problem}</div>`}
    </div>`
}

/**
 * What the last things done led to, each with a cross of its own, and with a way on where there is one. What went well
 * goes by itself and lies over the page; the others keep a place of their own until they were read. As in Orca, no
 * notice's time runs while the pointer is over them.
 */
export function Notices({ app }: { app: App }) {
  const { state, acts } = app
  const line = (notice: Notice) => {
    const lead = leadOf(app, notice)
    return html`
      <div key=${notice.id} class=${`toast ${notice.tone === 'ok' ? '' : notice.tone}`} role=${notice.tone === 'ok' ? 'status' : 'alert'}>
        <span class="grow">${state.dialog ? notice.text : html`<${Linked} app=${app} text=${notice.text} />`}${notice.prompt && html` <${CopyPrompt} prompt=${notice.prompt} name=${notice.job ? '复制提示' : '复制命令'} />`}${notice.gone && wordsIn(state, notice.gone).map(([name, words, tone]) => html`<${WordsLeft} key=${name} acts=${acts} name=${name} texts=${words.map(({ text }) => text)} again=${notice.gone!.back?.canEdit && (() => void acts.sendBack(notice.id, words))} againWords=${againWords({ tone })} />`)}${notice.gone?.half !== undefined && html`<${WordsLeft} acts=${acts} name="你写了一半的话" texts=${[notice.gone.half]} />`}</span>
        ${lead && html`<button class="lead" disabled=${state.dialog !== null} onClick=${lead.act}>${lead.name}</button>`}
        <button title="知道了" aria-label="知道了" onClick=${() => acts.forget(notice.id)}><${Cross} /></button>
      </div>`
  }
  // The box of those that go by themselves is always there: it hears the pointer leave, also when the notice under that goes.
  return html`
    <div class="toasts">${state.notices.filter(({ tone, isBack }) => tone !== 'ok' && (!isBack || (pageIn(state) === 'sessions' && state.tab === 'team'))).map(line)}</div>
    <div class="passing" onPointerEnter=${() => acts.pointAtNotices(true)} onPointerLeave=${() => acts.pointAtNotices(false)}>${state.notices.filter(({ tone }) => tone === 'ok').map(line)}</div>`
}

/** What did not arrive in it, and that of which nobody knows. After the words that say that this person stopped sharing it, they are said to stand below. */
function wordsIn(state: State, { id, words, isStopped }: NonNullable<Notice['gone']>): [name: string, words: Message[], tone: 'failed' | 'unsure'][] {
  const unsure = unsureIn(state, [id])
  const [not, maybe] = [false, true].map((is) => words.filter(({ messageId }) => unsure.includes(messageId) === is))
  const all: [string, Message[], 'failed' | 'unsure'][] = [[isStopped ? '下面这几句还没送到' : '你没送到的话', not!, 'failed'], [isStopped ? '下面这几句不确定送到没有' : '不确定送到没有的话', maybe!, 'unsure']]
  return all.filter(([, some]) => some.length > 0)
}

/** What did not arrive in a session that is not there any more, or was not for a while, or was not sent. To have copied it settles nothing, as the next thing that is copied takes its place: only to close the notice does, or to have it go in once more. */
function WordsLeft({ acts, name, texts, again, againWords: named = '重试' }: { acts: App['acts']; name: string; texts: string[]; again?: () => void; againWords?: string }) {
  const shown = texts.map((text) => `“${text}”`).join('\n')
  const { words, isWhole, isCut, toggle } = useTwoLines(shown)
  return html`
    ${name}：<span class=${`lost ${isWhole ? '' : 'lines2'}`} ref=${words}>${shown}</span>
    <span class="row gap12">${isCut && html`<button class="lead" aria-expanded=${isWhole} onClick=${toggle}>${isWhole ? '收起' : '展开'}</button>`}${again && html`<button class="lead" onClick=${again}>${named}</button>`}<button class="lead" onClick=${() => acts.copied(copy(texts.join('\n\n')))}>复制</button></span>`
}

/**
 * Where a notice leads to: the session it tells of, or the place to try again what did not work, with what was chosen
 * for it. null: there is no such place, or it is on screen. Nothing leads away from under a dialog, as in Orca.
 */
function leadOf({ state, acts }: App, { id, job: jobId, way, gone }: Notice): { name: string; act: () => void } | null {
  /** Whoever goes there has read it. */
  const leave = (act: () => void) => () => {
    acts.forget(id)
    act()
  }
  if (way) return { name: way.name, act: leave(way.act) }
  if (gone?.back) {
    const [{ words, half }, { id: now }] = [gone, gone.back]
    if (state.open === now) return null
    // What is left to decide about stays, and is in the panel alone.
    return { name: '打开看看', act: words.length > 0 || half !== undefined ? () => acts.openHere(now) : leave(() => acts.openSession(now)) }
  }
  const job = state.jobs.find((one) => one.id === jobId)
  if (!job) return null
  const { work } = job
  const toSession = (key: string) => (state.open === key ? null : { name: '去看看', act: leave(() => acts.openSession(key)) })
  const toDialog = (kind: 'share' | 'takeOver', key: string) => (state.records[key] ? {
    name: '再试一次',
    act() {
      acts.takeAway(id)
      acts.openDialog({ kind, key })
    }
  } : null)
  if (work.kind === 'connect') {
    if (job.state === 'failed') return { name: '再试一次', act: leave(() => void acts.begin(work)) }
    return pageIn(state) === 'sessions' && state.tab === 'mine' && !state.inSettings ? null : { name: '去看看', act: leave(() => acts.showOn(work.place)) }
  }
  if (work.kind === 'share') {
    const key = Object.values(state.records).find(({ own }) => own?.hostId === work.hostId && own.id === work.sessionId)?.key ?? keyOfOwn(state.status.value!.me!.id, work.sessionId)
    return job.state === 'done' && (job.result as Shared).id !== null ? toSession(key) : toDialog('share', key)
  }
  const key = Object.values(state.records).find((rec) => isCalled(rec, work.id))?.key ?? work.id
  if (work.kind === 'say') return state.open === key ? null : { name: '去看看', act: leave(() => acts.openHere(key)) } // its words stand there
  return job.state === 'failed' ? toDialog('takeOver', key) : null // the copy is open in Orca, which shows it
}
