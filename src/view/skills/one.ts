/** What is open beside the lists of the page 技能: one skill or one MCP server. What waits for an administrator is in suggested.ts. */
import type { Kind, LocalServer, LocalSkill, ShownFile, TeamServer, Tried } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState, type Child } from '../lib/preact-htm.mjs'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import type { Beside, Own } from '../shell/page'
import { unread, type Read } from '../store'
import { DetailHead } from '../ui/detail'
import { Hint, Nothing, Problem, Tag, Waiting } from '../ui/states'
import type { SkillsActs } from './acts'
import { TO_START } from './acts-base'
import { FileList } from './files'
import { EachVersion } from './history'
import { HereButton } from './lists'
import { WhatItDoes } from './server-dialogs'
import { isAdminIn, isServer, kindOf, localOf, teamOf, type Local, type Shared, type SkillsState } from './state'
import { SuggestionPage } from './suggested'
import { giveWord, marksOf, marksOfShared, returnedWords, triedWords, whose, wordFor } from './words'

type Mine = Own<SkillsState, SkillsActs>

/** One part of what is told of it, under its name. */
export const Part = ({ title, children }: { title: string; children?: Child }) => html`<section class="skills-part" aria-label=${title}><h3>${title}</h3>${children}</section>`
/** Names, and beside each what holds for it. */
const Pairs = ({ all }: { all: [string, Child][] }) => html`<div class="skills-pairs">${all.map(([name, words]) => html`<span>${name}</span><span class="anywhere">${words}</span>`)}</div>`
/** What was read of it, or that it is being read, or why it was not. */
export function Read1<T>({ read, what, retry, children }: { read: Read<T> | undefined; what: string; retry: () => void; children: (value: T) => Child }) {
  const { value, reading, failure } = read ?? unread<T>()
  const draw = Array.isArray(children) ? children[0] as (value: T) => Child : children
  const problem = failure && html`<${Problem} what=${`没读到${what}`} why=${failure.text}><button class="btn sm" disabled=${reading} onClick=${retry}>重新读取</button><//>`
  return value === null ? problem || html`<${Waiting} rows=${2} what=${what} />` : html`${problem}${draw(value)}`
}
/** The ways out of what is open: back to what it was opened from, and closed. */
export const waysOut = ({ state, acts }: App) => ({ back: acts.closeBeside, isDeeper: state.beside.length > 1, close: acts.closeAllBeside })

export function BesideThis({ app, own, beside: { kind: said, id } }: { app: App; own: Mine; beside: Beside }) {
  const [kind, side] = said.split(' ') as [Kind | 'suggestion', string]
  if (kind === 'suggestion') return html`<${SuggestionPage} app=${app} own=${own} id=${id} />`
  const local = localOf(own.state, kind).find((one) => (side === 'local' ? one.key === id : one.id === id))
  const shared = teamOf(own.state, kind).find((one) => one.id === (side === 'local' ? local?.id : id))
  const one = side === 'local' ? local : shared
  if (one) return html`<${One} key=${`${said} ${id}`} app=${app} own=${own} side=${side} one=${one} local=${local} shared=${shared} />`
  const isRead = (kind === 'mcp' ? own.state.servers : own.state.skills).value !== null
  return html`
    <${DetailHead} title=${wordFor(kind)} ...${waysOut(app)} />
    <div class="body">${isRead ? html`<${Nothing} title="已经不在了">它被移除，或者下架了。<//>` : html`<${Waiting} what="它" />`}</div>`
}

type Given = { app: App; own: Mine; side: string; /** Which of the two this is about. */ one: Local | Shared; local?: Local; shared?: Shared }

function One(given: Given) {
  const { app, own, side, one, local, shared } = given
  const { state, acts } = own
  const kind = kindOf(one)
  const id = side === 'local' ? local!.key : shared!.id
  const files = side === 'team' ? `team ${id}` : id
  useEffect(() => { if (kind === 'skill') void acts.readFiles(files) }, [files, side === 'team' ? shared!.version : (local as LocalSkill).changedAt])
  const from = shared && !shared.isTeams ? [whose(shared), `第 ${shared.version} 版`] : shared ? [`第 ${shared.version} 版`] : []
  const marks = side === 'local' ? marksOf(local!, shared) : marksOfShared(shared!)
  const doing = state.doing[local?.key ?? ''] ?? state.doing[shared?.id ?? '']
  const main = side === 'local' && ['none', 'returned', 'changed'].includes(local!.state)
    ? html`<button class="btn sm pri" disabled=${Boolean(doing)} onClick=${() => void acts.shareNow([local!.key])}>${doing ?? giveWord(isAdminIn(state), local!.state === 'changed')}</button>`
    : shared && ['no', 'update'].includes(shared.here) && html`<${HereButton} own=${own} one=${shared} look="btn sm pri" />`
  return html`
    <div class="skills-head" ...${menuOn({ kind: 'page', page: 'skills', what: `${kind} ${side} ${id}` }, app.state.menu)}>
      <${DetailHead} title=${one.title ?? one.name} ...${waysOut(app)} tag=${marks.map(({ text, tone }) => html`<${Tag} key=${text} tone=${tone}>${text}<//>`)}
        meta=${[wordFor(kind), ...from].join(' · ')} acts=${main && html`${main}<${More} />`} more=${!main && html`<${More} />`} />
    </div>
    <div class="body skills-one">
      <${Notes} ...${given} />
      ${one.about && html`<${Part} title="做什么"><div class="anywhere">${one.about}</div><//>`}
      ${kind === 'mcp' ? html`<${ServerParts} ...${given} />` : html`
        <${Part} title="写了什么"><${Read1} read=${state.files[files]} what="里面的文件" retry=${() => acts.readFiles(files)}>${(all: ShownFile[]) => html`<${FileList} key=${files} files=${all} more=${acts.moreOf(side === 'team' ? { id } : { key: id })} />`}<//><//>`}
      <${Where1} ...${given} />
      ${shared && html`<${EachVersion} app=${app} own=${own} shared=${shared} />`}
    </div>`
}

/** On which computers it is, for which agents, and where on this one. */
function Where1({ side, local }: Given) {
  if (!local) return html`<${Part} title="装在哪"><div class="small muted">你还没装。</div><//>`
  const folders = isServer(local) ? [] : (local as LocalSkill).folders
  const lines = local.lines.length > 0 ? local.lines.map(({ computer, words }): [string, Child] => [computer, words]) : [['给谁用', local.where] as [string, Child]]
  return html`
    <${Part} title="装在哪">
      <${Pairs} all=${[...lines, ...(side === 'local' ? folders.slice(0, 3).map((folder, nth): [string, Child] => [nth === 0 ? '文件夹' : '', html`<span class="mono">${folder}</span>`]) : []), ...(!isServer(local) && (local as LocalSkill).source ? [['来源', (local as LocalSkill).source] as [string, Child]] : [])]} />
    <//>`
}

/** That it is not as it should be: what became of it, and what can be done. */
function Notes({ app, own: { acts }, side, local, shared }: Given) {
  if (side !== 'local' || !local) return null
  if (local.state === 'suggested') return html`<${Hint} act=${html`<button class="btn sm" onClick=${() => void acts.takeBackSuggestion(local.suggestion!)}>不提了</button>`}>管理员看过以后会发布或者退回。<//>`
  if (local.state === 'returned') return html`<${Hint} tone="warn">${local.why && html`<b>退回了：</b>`}${returnedWords(local)}。改好再提一次。<//>`
  if (local.state === 'stopped') return html`<${Hint} tone="warn">${local.endedBy || '管理员'} 下架了它${local.why ? `：${local.why}` : ''}。你这份照样能用，不会再换新版。<//>`
  if (local.isEdited || local.state === 'edited') return html`<${Hint} act=${shared && html`<button class="btn sm" onClick=${() => app.acts.openPageDialog('skills', 'update', { id: shared.id })}>看差别</button>`}>你改过自己这份，和团队的不一样了。新版不会自己换掉它。<//>`
  if (local.state !== 'lacks') return null
  return html`
    <${Hint} act=${local.fix === 'address'
      ? html`<button class="btn sm" onClick=${() => app.acts.openPageDialog('skills', 'address', { key: local.key, name: local.name })}>写别人也连得上的地址</button>`
      : html`<button class="btn sm" onClick=${() => void acts.makePackage(local as LocalServer)}>交给会话去改</button>`}><b>现在只有你能用：${local.why}。</b>${local.advice}，就能给大家用了。<//>`
}

function ServerParts({ app, own: { acts }, side, local: anyLocal, shared: anyShared }: Given) {
  const [local, shared] = [anyLocal as LocalServer | undefined, anyShared as TeamServer | undefined]
  const isTeams = side === 'team'
  const type = isTeams ? shared!.card.type : local!.type
  const keys: [string, Child][] = isTeams ? shared!.card.keys.map(({ name, how }) => [name, how || '各人填各人的']) : local!.keys.map((name) => [name, '填好了，只在这台电脑上'])
  const { tools, login } = isTeams ? shared!.card : local!
  const signIn = async () => {
    const answer = await acts.ask('skills.signIn', { key: local!.key })
    if (answer.ok) acts.openLink(answer.value.address)
    else acts.tell('danger', answer.text)
  }
  return html`
    <${Part} title=${type === 'command' ? '会启动这个程序' : '会连到这个地址'}>
      ${isTeams ? html`<${WhatItDoes} one=${shared!} />` : html`<div class="skills-words">${local!.line}</div>`}
      ${isTeams && tools !== null && html`<div class="small muted anywhere">它能做 ${tools} 件事：${shared!.card.toolNames.join('、')}</div>`}
      ${login && html`<div class="small">要登录，各人用各人的账号。${local?.inOrca && html` <button class="link inline" onClick=${() => void signIn()}>登录</button>`}</div>`}
      ${!isTeams && !local!.key.startsWith('away ') && html`<${Checker} acts=${acts} one=${local!} now=${app.state.now} />`}
    <//>
    ${keys.length > 0 && html`<${Part} title="要填的密钥"><${Pairs} all=${keys} /><//>`}`
}

/** Has it started once more, just what stands over it, and says how that went beside the button. */
function Checker({ acts, one: { key, type, last }, now }: { acts: SkillsActs; one: LocalServer; now: number }) {
  const [state, setState] = useState<{ isTrying: boolean; tried: Tried | null; text: string }>({ isTrying: false, tried: null, text: '' })
  const go = async () => {
    setState({ isTrying: true, tried: null, text: '' })
    const answer = await acts.ask('skills.tryOwn', { key }, TO_START)
    setState({ isTrying: false, tried: answer.ok ? answer.value : null, text: answer.ok ? '' : answer.text })
  }
  const words = state.tried ? triedWords(state.tried) : null
  const said = words?.text ?? state.text
  return html`
    <div class="row gap6 wrap">
      <button class="btn sm" disabled=${state.isTrying} onClick=${() => void go()}>${state.isTrying ? '正在试…' : type === 'command' ? '启动它试一下' : '连一下试试'}</button>
      ${said ? html`<span class=${`small anywhere ${words?.isGood ? 'okfg' : 'dangerfg'}`} role="status">${words?.isGood ? `能用，${said}` : said}</span>` : last && html`<span class="small muted anywhere">${ago(last.at, now)}试过：${last.text}</span>`}
    </div>`
}
