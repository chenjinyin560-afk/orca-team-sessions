/**
 * What waits for an administrator: who wants it in the team and why, beside what the team has of that name now. All that
 * would run on people's computers stands here in full, a script as well as the command of an MCP server.
 */
import type { SuggestionInFull } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import { ago } from '../logic/time'
import { Avatar } from '../parts/avatar'
import type { Own } from '../shell/page'
import { unread } from '../store'
import { DetailHead } from '../ui/detail'
import { Hint, Nothing } from '../ui/states'
import type { SkillsActs } from './acts'
import { Changes, FileList } from './files'
import { Part, Read1, waysOut } from './one'
import { isAdminIn, KINDS, teamOf, waitingOf, type Shared, type SkillsState } from './state'
import { suggestedWhat } from './words'

type Mine = Own<SkillsState, SkillsActs>

export function SuggestionPage({ app, own, id }: { app: App; own: Mine; id: string }) {
  const { state, acts } = own
  const listed = KINDS.flatMap((kind) => waitingOf(state, kind)).find((one) => one.id === id)
  useEffect(() => { if (listed) void acts.readSuggestion(id) }, [id, listed?.against, listed !== undefined])
  if (!listed) return html`<${DetailHead} title="提议" ...${waysOut(app)} /><div class="body"><${Nothing} title="已经处理过了">它发布了、退回了，或者提的人不提了。<//></div>`
  const read = state.suggestions[id] ?? unread()
  if (read.value) return html`<${InFull} key=${`${id} ${read.value.against}`} app=${app} own=${own} one=${read.value} />`
  return html`<${DetailHead} title=${listed.title} ...${waysOut(app)} /><div class="body"><${Read1} read=${read} what="它" retry=${() => acts.readSuggestion(id)}>${() => null}<//></div>`
}

function InFull({ app, own, one }: { app: App; own: Mine; one: SuggestionInFull }) {
  const { id, kind, title, by, at, why, note, about, before, changes, files, from, others } = one
  const open = (sessionId: string) => app.acts.openSession(Object.values(app.state.records).find((rec) => rec.id === sessionId)?.key ?? sessionId)
  return html`
    <${DetailHead} title=${title} ...${waysOut(app)} lead=${by && html`<${Avatar} id=${by.id} name=${by.name} size=${32} />`} meta=${`${by ? `${by.name} ` : ''}${suggestedWhat(one)} · ${ago(at, app.state.now)}`} />
    <div class="body skills-one">
      <${Hint} tone="warn">发布以前，看一眼有没有人名、客户、地址：程序认不出这些。${one.examples ? `另外有 ${one.examples} 处像密码，${by?.name ?? '他'} 说是例子。` : ''}<//>
      ${why && html`<${Part} title="为什么要放进团队"><div class="anywhere">${why}</div><//>`}
      ${note && note !== why && html`<${Part} title="这一版改了什么"><div class="anywhere">${note}</div><//>`}
      ${about && html`<${Part} title="做什么"><div class="anywhere">${about}</div><//>`}
      ${(from.length > 0 || others > 0) && html`
        <${Part} title="从哪几个会话里来的">
          ${from.map((session) => html`<button key=${session.id} class="link" onClick=${() => open(session.id)}>${session.title}（${session.owner}）</button>`)}
          ${others > from.length && html`<div class="small muted">另外 ${others - from.length} 个会话没有共享给你。</div>`}
        <//>`}
      ${kind === 'mcp' ? html`<${Server} one=${one} />` : html`
        ${one.asksNothingFor && html`<${Hint} tone="warn">用这些工具时不会再问人：${one.asksNothingFor}<//>`}
        ${one.runsAtOnce && html`<${Hint} tone="warn">SKILL.md 里有一打开就执行的命令。<//>`}
        ${before && html`<${Part} title=${`和现在的第 ${before.version} 版差在哪`}>${changes.length > 0 ? html`<${Changes} changes=${changes} />` : html`<div class="small muted">一样。</div>`}<//>`}
        <${Part} title="写了什么"><${FileList} files=${files} more=${own.acts.moreOf({ suggestion: id })} opens=${(nth: number, file: { runs: boolean }) => file.runs || (nth === 0 && !before)} /><//>
        ${one.source && html`<div class="small muted">来源：${one.source}</div>`}`}
    </div>
    <${Decide} own=${own} one=${one} />`
}

/** Under it all stands what becomes of it: it is published as it is, or goes back, with a word why or without. */
function Decide({ own: { state, acts }, one }: { own: Mine; one: SuggestionInFull }) {
  const { id, kind, against, by, name } = one
  const there: Shared | undefined = teamOf(state, kind).find((each) => against > 0 && each.name === name)
  const [why, setWhy] = useState<string | null>(null)
  const [isGoing, setGoing] = useState(false)
  const doing = state.doing[id]
  if (!isAdminIn(state)) return null
  if (why !== null) {
    const go = async () => {
      setGoing(true)
      if (!await acts.giveBack(one, why.trim())) setGoing(false)
    }
    return html`
      <div class="foot">
        <textarea class="input" rows="2" aria-label="为什么退回" placeholder=${by ? '为什么退回，可以不写。写了他知道怎么改' : '为什么不要它，可以不写'} value=${why} onInput=${(event: Event) => setWhy((event.target as HTMLTextAreaElement).value)}></textarea>
        <div class="row gap6 mt8"><span class="grow"></span><button class="btn sm ghost" onClick=${() => setWhy(null)}>不退回了</button><button class="btn sm pri" disabled=${isGoing} onClick=${() => void go()}>${isGoing ? '正在退回…' : '退回'}</button></div>
      </div>`
  }
  return html`
    <div class="foot">
      <div class="row gap6 wrap"><span class="grow small muted">${there ? '发布以后，装着的人看得到有新版，自己点了才换。' : '发布以后，全团队都能装。'}</span>
        <button class="btn sm" disabled=${Boolean(doing)} onClick=${() => setWhy('')}>退回…</button>
        <button class="btn sm pri" disabled=${Boolean(doing)} onClick=${() => void acts.publish(one)}>${doing ?? '发布给团队'}</button></div>
    </div>`
}

/** Everything that would be started, as it is, beside what it was. */
function Server({ one: { card, line, before } }: { one: SuggestionInFull }) {
  const isOther = before !== null && before.line !== line
  const isNewKey = (name: string) => before !== null && !before.keys?.includes(name)
  return html`
    <${Part} title=${card!.type === 'command' ? '会在每个人的电脑上启动这个程序' : '会连到这个地址'}>
      <div class="skills-words skills-diff">${isOther && html`<div class="minus">- ${before.line}</div>`}<div class=${isOther ? 'plus' : ''}>${isOther ? '+ ' : ''}${line}</div></div>
      ${Object.keys(card!.given).length > 0 && html`<div class="small muted anywhere">带着 ${Object.entries(card!.given).map(([name, value]) => `${name}=${value}`).join('，')}</div>`}
      ${card!.inside && html`<div class="small muted">是内网地址，在公司网络里或者连着 VPN 才通。</div>`}
      ${card!.login && html`<div class="small muted">要登录，各人用各人的账号。</div>`}
      ${card!.toolNames.length > 0 && html`<div class="small muted anywhere">它能做 ${card!.tools} 件事：${card!.toolNames.join('、')}</div>`}
    <//>
    ${card!.keys.length > 0 && html`<${Part} title="每个人自己填的"><div class="skills-pairs">${card!.keys.map(({ name, how }) => html`<span class="mono">${name}${isNewKey(name) ? '（新加的）' : ''}</span><span class="anywhere">${how}</span>`)}</div><//>`}`
}
