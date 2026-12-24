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
import { Switch } from '../shell/switch'
import { unread } from '../store'
import type { SkillsActs } from './acts'
import { Changes, FileList } from './files'
import { adminsIn, isAdminIn, teamOf, waitingOf, type Shared, type SkillsState } from './state'
import { deciders, howToAll, suggestedWhat } from './words'

type Mine = Own<SkillsState, SkillsActs>

export function SuggestionPage({ app, own, id }: { app: App; own: Mine; id: string }) {
  const { state, acts } = own
  const listed = [...waitingOf(state, 'skill'), ...waitingOf(state, 'mcp')].find((one) => one.id === id)
  useEffect(() => { if (listed) void acts.readSuggestion(id) }, [id, listed?.against, listed !== undefined])
  if (!listed) return html`<${BesideHead} app=${app} title="技能" /><div class="body"><${Empty} title="已经处理过了">它发布了、退回了，或者提的人不提了。<//></div>`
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
  const { kind, title, by, at, why, note, about, before, changes, files, from, others } = one
  const main = files.find(({ path }: ShownFile) => path === 'SKILL.md')?.text ?? ''
  const [text, setText] = useState<string | null>(null)
  const isOther = text !== null && text !== main
  const isAdmin = isAdminIn(state)
  const written = isOther ? files.map((file) => ({ path: file.path, text: file.path === 'SKILL.md' ? text : file.text ?? '' })) : undefined
  const open = (sessionId: string) => app.acts.openSession(Object.values(app.state.records).find((rec) => rec.id === sessionId)?.key ?? sessionId)
  return html`
    <${BesideHead} app=${app} title=${title} mark=${by && html`<${Avatar} id=${by.id} name=${by.name} size=${32} />`} sub=${html`<span class="title">${by && `${by.name} `}${suggestedWhat(one)} · ${ago(at, app.state.now)}</span>`} />
    <div class="body">
      ${isAdmin && html`<div class="note warn mt8">发布以前，看一眼有没有人名、客户、地址：程序认不出这些。</div>`}
      <div class="skills-quote">“${why}”</div>
      ${about && html`<div class="mt8 anywhere">${about}</div>`}
      ${note && html`<div class="sec">这一版改了什么</div><div class="skills-quote">“${note}”</div>`}
      ${from.map((session, nth) => html`<div key=${session.id} class=${`item ${nth === 0 ? 'first' : ''}`} ...${pressed(() => open(session.id))}><div class="col grow"><div class="cut">${session.title}</div><div class="tiny muted">从 ${session.owner} 的这个会话里来的</div></div></div>`)}
      ${others > from.length && html`<div class="tiny muted inset mt4">另外 ${others - from.length} 个会话没有共享给你。</div>`}
      ${kind === 'mcp' ? html`<${Server} one=${one} />` : html`
        ${one.asksNothingFor && html`<div class="note warn mt8">用这些工具时不会再问人：${one.asksNothingFor}</div>`}
        ${one.runsAtOnce && html`<div class="note warn mt8">SKILL.md 里有一打开就执行的命令。</div>`}
        ${before && html`<div class="sec">和现在这一版差在哪<span class="tiny muted skills-plain">第 ${before.version} 版</span></div>${changes.length > 0 ? html`<${Changes} changes=${changes} />` : html`<div class="small muted inset">一样。</div>`}`}
        <div class="sec">里面的文件<span class="grow"></span>${isAdmin && isWords(one) && text === null && html`<button class="btn sm ghost" onClick=${() => setText(main)}>改几个字再发布</button>`}</div>
        ${text === null ? html`<${FileList} files=${files} isOpen=${!before} />` : html`<textarea class="input mono skills-tall" aria-label="SKILL.md" value=${text} onInput=${(event: Event) => setText((event.target as HTMLTextAreaElement).value)}></textarea>`}
        ${one.source && html`<div class="tiny muted mt4">来源：${one.source}</div>`}`}
      <div class="skills-checkline mt8"><span class=${one.examples ? 'warnfg' : 'okfg'}>${one.examples ? '!' : '✓'}</span><span class="grow">${one.examples ? `提的时候查过，有 ${one.examples} 处像密码，${by?.name ?? '他'} 说是例子` : '提的时候查过，没有密码'}</span></div>
    </div>
    <${Decide} app=${app} own=${{ state, acts }} one=${one} written=${written} />`
}

/** Under it all stands what becomes of it. An administrator says for whom it is, and publishes it or gives it back with a word why; anybody else is told whom it waits for. */
function Decide({ app, own: { state, acts }, one, written }: { app: App; own: Mine; one: SuggestionInFull; written?: { path: string; text: string }[] }) {
  const { id, kind, against, by, isTeams, name } = one
  const there: Shared | undefined = teamOf(state, kind).find((each) => against > 0 && each.name === name)
  const [needed, setNeeded] = useState(there?.needed ?? false)
  const [why, setWhy] = useState<string | null>(null)
  const [isGoing, setGoing] = useState(false)
  const doing = state.doing[id]
  if (!isAdminIn(state)) {
    return html`
      <div class="foot"><div class="row gap6"><span class="grow small muted">等 ${deciders(adminsIn(state))} 看，看了会告诉你</span>
        <button class="btn sm ghost" onClick=${() => { app.acts.closeBeside(); void acts.takeBackSuggestion(id) }}>不提了</button></div></div>`
  }
  if (why !== null) {
    const go = async () => {
      setGoing(true)
      if (!await acts.giveBack(one, why.trim())) setGoing(false)
    }
    return html`
      <div class="foot">
        <input class="input" aria-label="为什么退回" placeholder=${by ? '为什么退回，告诉他怎么改' : '为什么不要它'} value=${why} onInput=${(event: Event) => setWhy((event.target as HTMLInputElement).value)} />
        <div class="row gap6"><span class="grow"></span><button class="btn sm ghost" onClick=${() => setWhy(null)}>不退了</button><button class="btn sm pri" disabled=${!why.trim() || isGoing} onClick=${() => void go()}>${by ? '退回，告诉他' : '退回'}</button></div>
      </div>`
  }
  const isWordsAlone = isWords(one) && !one.runsAtOnce && !one.asksNothingFor
  const after = needed || isTeams ? (there && isWordsAlone ? '发布以后，每个人的电脑自动换上。' : `发布以后，${howToAll({ kind, isWords: isWordsAlone })}，不能卸。`)
    : there ? `发布以后，装着的 ${there.users.length} 个人看得到有新版，自己点了才换。` : '发布以后，全团队都能装，要不要各人自己选。'
  return html`
    <div class="foot">
      ${!isTeams && html`<div class="row gap6"><span class="grow small">谁要有</span><${WhoSwitch} needed=${needed} pick=${setNeeded} /></div>`}
      <div class="row gap6"><span class="grow small muted">${after}</span>
        <button class="btn sm" disabled=${Boolean(doing)} onClick=${() => setWhy('')}>退回</button>
        <button class="btn sm pri" disabled=${Boolean(doing)} onClick=${() => void acts.publish(one, needed || isTeams, written)}>${doing ?? (written ? '照改过的发布' : '发布')}</button></div>
    </div>`
}

const FOR_WHOM = [{ id: 'some', name: '自己选' }, { id: 'all', name: '人人都要有' }]
/** 谁要有: each decides for themselves, or everybody has it and nobody takes it off. */
export const WhoSwitch = ({ needed, pick }: { needed: boolean; pick: (needed: boolean) => void }) => html`<${Switch} label="谁要有" small halves=${FOR_WHOM} value=${needed ? 'all' : 'some'} pick=${(id: string) => pick(id === 'all')} />`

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
