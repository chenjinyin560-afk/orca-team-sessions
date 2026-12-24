/**
 * What waits for an administrator: who wants it in the team and why, beside what the team has of that name now. All that
 * would run on people's computers stands here in full, a script as well as the command of an MCP server.
 */
import type { ShownFile, SuggestionInFull } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import { ago } from '../logic/time'
import { Avatar } from '../parts/avatar'
import { Empty, Reading } from '../parts/reading'
import { pressed } from '../parts/rows'
import { BesideHead } from '../shell/beside'
import type { Own } from '../shell/page'
import { unread } from '../store'
import type { SkillsActs } from './acts'
import { Changes, FileList } from './files'
import { isAdminIn, waitingOf, type SkillsState } from './state'
import { suggestedWhat } from './words'

type Mine = Own<SkillsState, SkillsActs>

export function SuggestionPage({ app, own, id }: { app: App; own: Mine; id: string }) {
  const { state, acts } = own
  const listed = [...waitingOf(state, 'skill'), ...waitingOf(state, 'mcp')].find((one) => one.id === id)
  useEffect(() => { if (listed) void acts.readSuggestion(id) }, [id, listed?.against, listed !== undefined])
  if (!listed) return html`<${BesideHead} app=${app} title="技能" /><div class="body"><${Empty} title="已经处理过了">它发布了、退回了，或者提的人收回去了。<//></div>`
  const read = state.suggestions[id] ?? unread()
  if (read.value === null) {
    return html`
      <${BesideHead} app=${app} title=${listed.title} />
      <div class="body"><${Reading} read=${read} what="它" retry=${() => acts.readSuggestion(id)}>${() => null}<//></div>`
  }
  return html`<${InFull} key=${`${id} ${read.value.against}`} app=${app} own=${own} one=${read.value} />`
}

/** Words alone can be put right before they are published; a program is published as it came, or not at all. */
const isWords = ({ kind, files }: SuggestionInFull) => kind === 'skill' && files.every(({ path, runs, text, isCut }) => /\.(?:md|txt)$/i.test(path) && !runs && text !== null && !isCut)

function InFull({ app, own: { state, acts }, one }: { app: App; own: Mine; one: SuggestionInFull }) {
  const { id, kind, title, by, at, why, note, about, before, changes, files, from, others } = one
  const main = files.find(({ path }: ShownFile) => path === 'SKILL.md')?.text ?? ''
  const [text, setText] = useState<string | null>(null)
  const isAdmin = isAdminIn(state)
  const doing = state.doing[id]
  const isOther = text !== null && text !== main
  const publish = () => void acts.publish(one, isOther ? files.map((file) => ({ path: file.path, text: file.path === 'SKILL.md' ? text : file.text ?? '' })) : undefined)
  const open = (sessionId: string) => app.acts.openSession(Object.values(app.state.records).find((rec) => rec.id === sessionId)?.key ?? sessionId)
  const buttons = isAdmin ? html`
    <button class="btn sm" disabled=${Boolean(doing)} onClick=${() => app.acts.openPageDialog('skills', 'giveBack', { id })}>退回…</button>
    <button class="btn sm pri" disabled=${Boolean(doing)} onClick=${publish}>${doing ?? (isOther ? '照改过的发布' : '发布')}</button>` : html`<button class="btn sm" onClick=${() => { app.acts.closeBeside(); void acts.takeBackSuggestion(id) }}>收回来</button>`
  return html`
    <${BesideHead} app=${app} title=${title} mark=${by && html`<${Avatar} id=${by.id} name=${by.name} size=${32} />`} sub=${html`<span class="title">${by?.name ?? '整理会话的 AI'} 提的，${suggestedWhat(one)} · ${ago(at, app.state.now)}</span>`} actions=${buttons} />
    <div class="body">
      ${isAdmin && html`<div class="note warn mt8">发布以前，看一眼有没有人名、客户、地址：程序认不出这些。</div>`}
      <div class="skills-quote">“${why}”</div>
      ${!isAdmin && html`<div class="note info mt8">等管理员看。他发布或者退回，都会告诉你。</div>`}
      ${about && html`<div class="mt8 anywhere">${about}</div>`}
      ${note && html`<div class="sec">这一版改了什么</div><div class="skills-quote">“${note}”</div>`}
      ${from.map((session, nth) => html`<div key=${session.id} class=${`item ${nth === 0 ? 'first' : ''}`} ...${pressed(() => open(session.id))}><div class="col grow"><div class="cut">${session.title}</div><div class="tiny muted">从 ${session.owner} 的这个会话里来的</div></div></div>`)}
      ${others > from.length && html`<div class="tiny muted inset mt4">另外 ${others - from.length} 个会话没有共享给你。</div>`}
      ${kind === 'mcp' ? html`<${Server} one=${one} />` : html`
        ${one.asksNothingFor && html`<div class="note warn mt8">用这些工具时不会再问人：${one.asksNothingFor}</div>`}
        ${one.runsAtOnce && html`<div class="note warn mt8">SKILL.md 里有一打开就执行的命令。</div>`}
        ${before && html`<div class="sec">和现在的第 ${before.version} 版比</div>${changes.length > 0 ? html`<${Changes} changes=${changes} />` : html`<div class="small muted inset">一样。</div>`}`}
        <div class="sec">里面的文件<span class="grow"></span>${isAdmin && isWords(one) && text === null && html`<button class="btn sm ghost" onClick=${() => setText(main)}>改几个字再发布</button>`}</div>
        ${text === null ? html`<${FileList} files=${files} isOpen=${!before} />` : html`<textarea class="input mono skills-tall" aria-label="SKILL.md" value=${text} onInput=${(event: Event) => setText((event.target as HTMLTextAreaElement).value)}></textarea>`}
        ${one.source && html`<div class="tiny muted mt4">来源：${one.source}</div>`}`}
      ${isAdmin && html`<div class="small muted mt12">${before ? '发布以后，装着的人会看到有新版。会运行的东西变了，他们要自己看一眼才换。' : '发布以后，全团队都看得到里面的每个文件，都能装。'}</div>`}
    </div>`
}

/** Everything that would be started, as it is, beside what it was. */
function Server({ one: { card, line, before } }: { one: SuggestionInFull }) {
  const isOther = before !== null && before.line !== line
  const isNewKey = (name: string) => before !== null && !before.keys?.includes(name)
  return html`
    <div class="sec">${card!.type === 'command' ? '会在每个人的电脑上启动这个程序' : '会连到这个地址'}</div>
    <div class="code skills-diff">${isOther && html`<div class="minus">- ${before.line}</div>`}<div class=${isOther ? 'plus' : ''}>${isOther ? '+ ' : ''}${line}</div></div>
    ${Object.keys(card!.given).length > 0 && html`<div class="tiny muted anywhere">带着 ${Object.entries(card!.given).map(([name, value]) => `${name}=${value}`).join('，')}</div>`}
    ${card!.inside && html`<div class="tiny muted">是内网地址，在公司网络里或者连着 VPN 才通。</div>`}
    ${card!.keys.length > 0 && html`<div class="sec">每个人自己填的</div>${card!.keys.map(({ name, how }) => html`<div class="skills-checkline" key=${name}><span class="mono">${name}</span>${isNewKey(name) && html`<span class="chip warn">新加的</span>`}<span class="small muted grow anywhere">${how}</span></div>`)}`}
    ${card!.login && html`<div class="small mt8 inset">要登录，各人用各人的账号。</div>`}
    ${card!.toolNames.length > 0 && html`<div class="sec">能做 ${card!.tools} 件事</div><div class="small inset">${card!.toolNames.map((tool) => html`<div key=${tool} class="mono">${tool}</div>`)}</div>`}`
}
