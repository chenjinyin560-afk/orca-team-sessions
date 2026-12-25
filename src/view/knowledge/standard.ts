/**
 * 标准: the team's own text about what is worth keeping. On the left the one for all repositories, and each repository with what it
 * adds; on the right its sections, each written anew by itself, and every version of it. Anybody in the team changes it, and it counts from the next night.
 */
import { differenceOf } from '../../../host/knowledge/standard.mjs'
import type { StandardChange, StandardHistory, StandardPage } from '../../knowledge/protocol'
import { html, useState } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import { BesideHead } from '../shell/beside'
import { keyOfBeside } from '../shell/page'
import { unread } from '../store'
import { Row } from '../ui/list'
import { Hint } from '../ui/states'
import { besideStandard, isDoing } from './acts'
import { LastDone, Now, VersionLine, type Given, type OwnHere } from './parts'
import { isTheirs as isTheirsIn, sectionKey, textIn, type Section } from './standard-acts'
import { nameOfRepository } from './words'

export function Standards({ app, own }: Given) {
  const { state, acts } = own
  return html`
    <${LastDone} app=${app} own=${own} half="standard" inList />
    <p class="small muted knowledge-about">整理的 AI 照着它做：留什么、不留什么、写成什么样。团队的人都能改，每次改都留历史，能退回。</p>
    <${Reading} read=${state.standard} what="标准" retry=${acts.readStandard}>${(page: StandardPage) => html`<${All} app=${app} own=${own} page=${page} />`}<//>`
}

function All({ app, own: { state, acts }, page }: Given & { page: StandardPage }) {
  const open = app.state.beside.at(-1)
  const row = (repository: string, title: string, sub: string, isFaint = false) => {
    const key = keyOfBeside(besideStandard(repository))
    return html`<${Row} key=${key} id=${key} isOn=${open !== undefined && keyOfBeside(open) === key} title=${title} sub=${sub} isFaint=${isFaint} open=${() => acts.openStandard(repository)} />`
  }
  const added = new Map(page.additions.map(({ repository, text }) => [repository, text]))
  const repositories = [...new Set([...added.keys(), ...state.page.value?.repositories ?? []])].sort()
  return html`
    ${row('', '所有仓库', page.headings.map(({ name }) => name).join(' · '))}
    ${repositories.map((repository) => row(repository, nameOfRepository(repository), added.get(repository) ?? '没有另加的话', !added.has(repository)))}`
}

export function StandardBeside({ app, own, repository }: Given & { repository: string }) {
  const { state, acts } = own
  const history = state.history.repository === repository ? state.history : { ...unread<StandardHistory>(), repository }
  const newest = history.value?.changes[0]
  const about = newest ? `第 ${newest.nth} 版 · ${newest.name} ${atTime(newest.at, app.state.now)} 改的` : history.value ? (repository === '' ? '第 1 版 · 装好时就有的' : '还没有另加的话') : ''
  return html`
    <${BesideHead} app=${app} title=${repository === '' ? '所有仓库的标准' : `${nameOfRepository(repository)} 另加的`} sub=${about} />
    <div class="body"><div class="knowledge-page">
      <${LastDone} app=${app} own=${own} half="standard" />
      <${Reading} read=${state.standard} what="标准" retry=${acts.readStandard}>${(page: StandardPage) => (repository === ''
        ? page.headings.map(({ id, name, about: hint }, nth) => html`<${OneSection} key=${id} own=${own} page=${page} one=${{ repository, section: id }} name=${`${nth + 1}. ${name}`} hint=${hint} />`)
        : html`<${OneSection} own=${own} page=${page} one=${{ repository, section: null }} name="另加的话" hint=${`在“所有仓库”的上面，整理 ${nameOfRepository(repository)} 的会话时再看这几句。`} />`)}<//>
      <div class="small muted">不管怎么改，密码和个人信息都不会记。</div>
      <section><h3>历史</h3><${Reading} read=${history} what="历史" retry=${() => acts.readHistory(repository)}>${(value: StandardHistory) => html`<${Before} app=${app} own=${own} repository=${repository} history=${value} />`}<//></section>
    </div></div>`
}

function OneSection({ own, page, one, name, hint }: { own: OwnHere; page: StandardPage; one: Section; name: string; hint: string }) {
  const { state, acts } = own
  const text = textIn(page, one)
  const isWriting = state.writing[sectionKey(one)] !== undefined
  return html`
    <section class="knowledge-section">
      <div class="row gap6"><h3 class="grow">${name}</h3>${!isWriting && html`<button class="btn sm ghost" aria-label=${`改“${name}”`} onClick=${() => acts.beginWriting(one)}>改</button>`}</div>
      <div class="small muted">${hint}</div>
      ${isWriting ? html`<${Writing} own=${own} one=${one} name=${name} now=${text} />` : html`<div class=${text.trim() ? 'knowledge-text' : 'small muted'}>${text.trim() || '没有写。'}</div>`}
    </section>`
}

/** `now`: what stands there now, also when somebody else has written it since this was begun. */
function Writing({ own: { state, acts }, one, name, now }: { own: OwnHere; one: Section; name: string; now: string }) {
  const key = sectionKey(one)
  const { text, was } = state.writing[key]!
  const [isBusy, isTheirs] = [isDoing(state, key), isTheirsIn(state.writing[key]!, now)]
  return html`
    <textarea class="input" rows="4" aria-label=${name} value=${text} onInput=${(event: Event) => acts.typeWriting(one, (event.target as HTMLTextAreaElement).value)}></textarea>
    ${isTheirs && html`
      <${Hint} tone="warn" act=${html`<button class="btn sm" onClick=${() => acts.dropWriting(one)}>用他的</button><button class="btn sm" onClick=${() => acts.overTheirs(one)}>用我写的</button>`}>你写的时候，别人也改了这一段，现在是：<div class="knowledge-text">${now || '（空的）'}</div><//>`}
    <${NotDone} what="没有保存" failure=${isTheirs ? undefined : state.failed[key]} />
    <div class="row gap6"><span class="grow"></span>
      <button class="btn sm ghost" disabled=${isBusy} onClick=${() => acts.dropWriting(one)}>取消</button>
      <button class="btn sm pri" disabled=${isBusy || isTheirs || text.trim() === was} onClick=${() => acts.saveWriting(one)}>${isBusy ? '正在保存…' : '保存'}</button>
    </div>`
}

function Before({ app, own, repository, history: { changes, hasMore } }: Given & { repository: string; history: StandardHistory }) {
  const { state, acts } = own
  const back = (id: number) => html`<button class="btn sm ghost" disabled=${isDoing(state, `standard back ${id}`)} onClick=${() => acts.standardBack(repository, id)}>退回这一版</button>`
  const now = html`<span class="tiny muted">现在的</span>`
  return html`
    <ol class="knowledge-versions">
      ${changes.map((one, nth) => html`<${Change} key=${one.id} own=${own} one=${one} now=${app.state.now} end=${nth === 0 ? now : back(one.id)} />`)}
      ${!hasMore && (repository === '' ? html`<${VersionLine} nth="第 1 版" words="装好时就有的" about="" end=${changes.length === 0 ? now : back(0)} />` : changes.length === 0 && html`<li class="small muted">还没有人写过。</li>`)}
    </ol>
    ${hasMore && html`<button class="link small" onClick=${acts.readOlderHistory}>更早的</button>`}`
}

/** What was different by it is there on a press. */
function Change({ own: { state }, one: { id, nth, name, at, words, before, after }, now, end }: { own: OwnHere; one: StandardChange; now: number; end: unknown }) {
  const [isOpen, setOpen] = useState(false)
  const lines = isOpen ? differenceOf(before, after).filter(({ how, line }) => how !== 'same' && line.trim()) : []
  return html`
    <${VersionLine} nth=${`第 ${nth} 版`} words=${html`<button class="link" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${words}</button>`} about=${`${atTime(at, now)} · ${name}`} end=${end}>
      ${lines.map(({ line, how }, one) => html`<div key=${one} class="small mt4">${how === 'in' ? html`<${Now} text=${line} />` : html`<del class="knowledge-was">${line}</del>`}</div>`)}
      <${NotDone} what="没有退回去" failure=${state.failed[`standard back ${id}`]} />
    <//>`
}
