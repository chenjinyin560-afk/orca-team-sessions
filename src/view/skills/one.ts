/** What is open beside the lists of the page 技能: one skill or one MCP server. What waits for an administrator is in suggested.ts. */
import type { Kind, LocalServer, LocalSkill, ShownFile, TeamServer, TeamSkill, Tried, Trouble } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { More } from '../menus/more'
import { Avatar } from '../parts/avatar'
import { Empty, Reading } from '../parts/reading'
import { BesideHead } from '../shell/beside'
import type { Beside, Own } from '../shell/page'
import { unread } from '../store'
import type { SkillsActs } from './acts'
import { TO_START } from './acts-base'
import { FileList } from './files'
import { EachVersion } from './history'
import { adminsIn, isAdminIn, isServer, localOf, teamOf, waitingOf, type Local, type Shared, type SkillsState } from './state'
import { SuggestionPage, WhoSwitch } from './suggested'
import { SplitButton, Where } from './where'
import { deciders, factsOf, giveWord, markOf, triedWords, whose } from './words'

type Mine = Own<SkillsState, SkillsActs>

const Gone = ({ app, title }: { app: App; title: string }) => html`<${BesideHead} app=${app} title=${title} /><div class="body"><${Empty} title="已经不在了">它被移除，或者下架了。<//></div>`

export function Beside({ app, own, beside: { kind: said, id } }: { app: App; own: Mine; beside: Beside }) {
  const [kind, side] = said.split(' ')
  if (kind === 'suggestion') return html`<${SuggestionPage} app=${app} own=${own} id=${id} />`
  const isRead = (kind === 'mcp' ? own.state.servers : own.state.skills).value !== null
  if (!isRead) return html`<${BesideHead} app=${app} title="" /><div class="body"><${Reading} read=${kind === 'mcp' ? own.state.servers : own.state.skills} what="它" retry=${kind === 'mcp' ? own.acts.readServers : own.acts.readSkills}>${() => null}<//></div>`
  const local = localOf(own.state, kind as Kind).find((one) => (side === 'local' ? one.key === id : one.id === id))
  const shared = teamOf(own.state, kind as Kind).find((one) => one.id === (side === 'local' ? local?.id : id))
  if (side === 'local' ? !local : !shared) return html`<${Gone} app=${app} title=${local?.name ?? shared?.title ?? '技能'} />`
  const given = { app, own, side, local, shared }
  return kind === 'mcp' ? html`<${ServerPage} ...${given} />` : html`<${SkillPage} ...${given} />`
}

type Given = { app: App; own: Mine; side: string; local?: Local; shared?: Shared }

/** The one thing that most will want to do with it as it stands. */
function MainButton({ app, own, side, local, shared }: Given) {
  const { state, acts } = own
  const kind: Kind = isServer((local ?? shared)!) ? 'mcp' : 'skill'
  const doing = state.doing[local?.key ?? ''] ?? state.doing[shared?.id ?? '']
  const button = (words: string, act: () => void, isMain = true) => html`<button class=${`btn sm ${isMain ? 'pri' : ''}`} disabled=${Boolean(doing)} onClick=${act}>${isMain && doing ? doing : words}</button>`
  const use = (one: Local | Shared) => {
    // It stands in the box already, with what this person may have written there.
    const ready = app.acts.readyFor(`${kind} ${one.name}`)
    return ready && ready.state !== 'sent' ? button('去发', () => app.acts.openBox(ready.id)) : button('用到会话里', () => void acts.useOne(one))
  }
  if (side === 'team' && shared) {
    if (shared.here === 'no') {
      const install = () => (kind === 'mcp' ? app.acts.openPageDialog('skills', 'addServer', { id: shared.id, how: acts.howNow() }) : void acts.installNow(shared as TeamSkill))
      return html`<${SplitButton} own=${own} id=${shared.id} name=${shared.name} words=${kind === 'mcp' ? '添加' : '安装'} onPress=${install} />`
    }
    return html`${shared.here === 'update' && local && button('更新', () => void acts.updateNow(local), false)}${use(shared)}`
  }
  if (!local || local.state === 'taken') return null
  if (['none', 'returned', 'changed'].includes(local.state)) return button(giveWord(isAdminIn(state), local.state === 'changed'), () => void acts.shareNow(kind, [local.key]))
  if (local.state === 'update') return button('更新', () => void acts.updateNow(local))
  return use(local)
}

function PageHead(given: Given) {
  const { app, own, side, local, shared } = given
  const one = (side === 'team' ? shared : local)!
  const kind: Kind = isServer(one) ? 'mcp' : 'skill'
  const mark = side === 'local' && local ? markOf(local, shared, deciders(adminsIn(own.state))) : null
  const sub = side === 'team' && shared
    ? html`<span class="title">${[whose(shared), shared.isTeams && '人人都有', `第 ${shared.version} 版`, `${shared.publisher ? `${shared.publisher} ` : ''}${ago(shared.at, app.state.now)}发布`, !shared.isTeams && shared.needed && '人人都要有'].filter(Boolean).join(' · ')}</span>`
    : html`${mark && html`<span class=${`skills-tag ${mark.tone}`}>${mark.text}</span>`}<span class="title">${local && (isServer(local) ? local.where : factsOf(local))}</span>`
  return html`
    <div class="skills-head" ...${menuOn({ kind: 'page', page: 'skills', what: `${kind} ${side} ${side === 'local' ? local!.key : shared!.id}` }, app.state.menu)}>
      <${BesideHead} app=${app} title=${one.title ?? one.name} mark=${side === 'team' && shared && !shared.isTeams ? html`<${Avatar} id=${shared.ownerId} name=${shared.owner} size=${32} />` : null} sub=${sub} actions=${html`<${MainButton} ...${given} /><${More} />`} />
    </div>
    ${side === 'team' && own.state.choosing?.id === one.id && html`<div class="skills-under"><${Where} own=${own} kind=${kind} value=${own.acts.howNow()} onPick=${own.acts.setHow} button=${kind === 'mcp' ? '添加' : '安装'}
      onGo=${() => (kind === 'mcp' ? app.acts.openPageDialog('skills', 'addServer', { id: one.id, how: own.acts.howNow() }) : void own.acts.installNow(shared as TeamSkill))} /></div>`}`
}

/** That it is no longer as it was: what became of it, and what can be done. */
function Notes({ app, own, side, local, shared }: Given) {
  if (side !== 'local' || !local) return null
  const { acts, state } = own
  if (local.state === 'suggested') return html`<div class="note info mt8">等 ${deciders(adminsIn(state))} 看，看了会告诉你。</div>`
  if (local.state === 'returned') return html`<div class="note warn mt8"><b>退回了：</b>${local.why}。改好再提一次。</div>`
  if (local.state === 'stopped') return html`<div class="note plain mt8">${local.endedBy || '管理员'} 下架了它${local.why ? `：${local.why}` : ''}。你这份照样能用，不会再换新版。</div>`
  if (local.state === 'taken') return html`<div class="note danger mt8">${local.by?.name} 下架了它，从大家的电脑上拿走了：${local.why}。已经开着的对话可能用过它，请关掉重开。<button class="link inline" onClick=${() => { acts.known(local.id!); app.acts.closeBeside() }}>知道了</button></div>`
  if (local.isEdited || local.state === 'edited') return html`<div class="note plain mt8">你改过自己这份，和团队的不一样了。${shared?.needed ? '出了新版会换掉它，你这份存到旁边。想留住你的改法，提给管理员。' : '新版默认不换掉你的。'}${shared && html`<button class="link inline" onClick=${() => app.acts.openPageDialog('skills', 'update', { id: shared.id })}>看差别</button>`}</div>`
  if (local.state === 'lacks') {
    return html`
      <div class="note plain mt8"><b>现在只有你能用：${local.why}。</b>${local.advice}，就能给大家用了。
        <div class="mt4">${local.fix === 'address'
          ? html`<button class="btn sm" onClick=${() => app.acts.openPageDialog('skills', 'address', { key: local.key, name: local.name })}>写别人也连得上的地址</button>`
          : html`<button class="btn sm" onClick=${() => void acts.makePackage(local as LocalServer)}>交给会话去改</button>`}</div></div>`
  }
  return null
}

/** For an administrator: whether each decides for themselves, or everybody has it. What the team provides itself, everybody has. */
function WhoHas({ own: { state, acts }, shared }: { own: Mine; shared: Shared }) {
  if (!isAdminIn(state) || shared.isTeams) return null
  const doing = state.doing[`needed ${shared.id}`]
  return html`<div class="row gap6 mt8 inset"><span class="grow">谁要有</span>${doing ? html`<span class="small muted" role="status">${doing}</span>` : html`<${WhoSwitch} needed=${shared.needed} pick=${(needed: boolean) => { if (needed !== shared.needed) void acts.setNeeded(shared, needed) }} />`}</div>`
}

/** Of what the team provides itself: an agent has written a newer one, and nobody has published it yet. */
function Newer({ app, own: { state }, shared }: { app: App; own: Mine; shared: Shared }) {
  const one = waitingOf(state, shared.kind).find(({ isTeams, name }) => isTeams && name === shared.name)
  return one && html`<div class="note info mt8">整理的 AI 写好了新的一版，看过差别再发布。<div class="mt4"><button class="btn sm pri" onClick=${() => app.acts.openBeside({ page: 'skills', kind: 'suggestion team', id: one.id }, true)}>看差别</button></div></div>`
}

/** How often is only said once it was counted: a computer that does not tell of it would look as if nobody used it. */
function Used({ own: { state, acts }, shared, now }: { own: Mine; shared: Shared; now: number }) {
  const { users, uses, lacking = [], troubles = [] } = shared
  return html`
    <div class="sec">大家用得怎么样</div>
    ${troubles.map((one: Trouble) => html`
      <div key=${one.id} class="item plain first"><${Avatar} id=${one.userId} name=${one.by} size=${24} />
        <div class="col grow"><div class="anywhere">${one.by}：${one.text}</div><div class="tiny muted">第 ${one.version} 版 · ${ago(one.at, now)}</div></div>
        ${isAdminIn(state) && html`<button class="btn sm mid" onClick=${() => void acts.troubleDone(one.id)}>处理了</button>`}</div>`)}
    ${lacking.length > 0 && html`<div class="small inset">还没有的：${lacking.map(({ name }) => name).join('、')}。他们打开 Orca、看过以后就有了。</div>`}
    ${users.length === 0 ? html`<div class="small muted inset">还没有人装。</div>` : html`<div class="small muted inset">${users.map(({ name }) => name).join('、')} 装着。${uses > 0 ? `这周大家用了 ${uses} 次。` : ''}</div>`}`
}

function SkillPage(given: Given) {
  const { app, own, side, local: anyLocal, shared: anyShared } = given
  const { state, acts } = own
  const [local, shared] = [anyLocal as LocalSkill | undefined, anyShared as TeamSkill | undefined]
  const one = (side === 'team' ? shared : local)!
  const files = side === 'team' ? `team ${shared!.id}` : local!.key
  const hasFiles = side === 'team' || local!.state !== 'taken'
  useEffect(() => { if (hasFiles) void acts.readFiles(files) }, [files, side === 'team' ? shared!.version : local!.changedAt])
  const isHere = side === 'team' && shared!.here !== 'no'
  return html`
    <${PageHead} ...${given} />
    <div class="body">
      <div class="anywhere">${one.about}</div>
      <${Notes} ...${given} />
      ${side === 'team' && html`<${Newer} app=${app} own=${own} shared=${shared} /><${WhoHas} own=${own} shared=${shared} />`}
      ${isHere && html`<div class="note ok mt8">${shared!.here === 'mine' ? '你自己就有' : '已经装上了'}。对 Claude 说 <span class="mono">/${one.name}</span>，对 Codex 说 <span class="mono">$${one.name}</span>。</div>`}
      ${hasFiles && html`
        <div class="sec">里面的文件</div>
        <${Reading} read=${state.files[files] ?? unread()} what="里面的文件" retry=${() => acts.readFiles(files)}>${(all: ShownFile[]) => html`<${FileList} key=${files} files=${all} isOpen=${all.some(({ runs }) => runs)} />`}<//>`}
      ${side === 'team' && (shared!.needs || shared!.license || shared!.asksNothingFor || shared!.runsAtOnce) && html`
        <div class="sec">要知道的</div>
        <div class="kv inset">
          ${shared!.runsAtOnce && html`<span>一打开就运行</span><span>SKILL.md 里有打开时就执行的命令</span>`}
          ${shared!.asksNothingFor && html`<span>不用问就能用</span><span class="anywhere">${shared!.asksNothingFor}</span>`}
          ${shared!.needs && html`<span>要先有</span><span class="anywhere">${shared!.needs}</span>`}
          ${shared!.license && html`<span>许可</span><span class="anywhere">${shared!.license}</span>`}
        </div>`}
      ${side === 'local' && local!.folders.length + local!.lines.length > 0 && html`
        <div class="sec">在哪里</div>
        <div class="kv inset">
          ${local!.lines.map(({ computer, words }) => html`<span>${computer}</span><span class="anywhere">${words}</span>`)}
          ${local!.folders.slice(0, 6).map((folder, nth) => html`<span>${nth === 0 ? '文件夹' : ''}</span><span class="mono anywhere">${folder}</span>`)}
          ${local!.lines.length === 0 && html`<span>给谁用</span><span>${local!.where}</span>`}
          ${local!.source && html`<span>来源</span><span class="anywhere">${local!.source}</span>`}
          ${local!.needs && html`<span>要先有</span><span class="anywhere">${local!.needs}</span>`}
        </div>`}
      ${side === 'team' && html`<${EachVersion} app=${app} own=${own} shared=${shared} />`}
      ${shared && html`<${Used} own=${own} shared=${shared} now=${app.state.now} />`}
    </div>`
}

/** Has it started once more, just what stands over it, and says how that went in the place of the button. */
function Checker({ acts, one: { key, type, last }, now }: { acts: SkillsActs; one: LocalServer; now: number }) {
  const [state, setState] = useState<{ isTrying: boolean; tried: Tried | null; text: string }>({ isTrying: false, tried: null, text: '' })
  const go = async () => {
    setState({ isTrying: true, tried: null, text: '' })
    const answer = await acts.ask('skills.tryOwn', { key }, TO_START)
    setState({ isTrying: false, tried: answer.ok ? answer.value : null, text: answer.ok ? '' : answer.text })
  }
  const words = state.tried ? triedWords(state.tried) : null
  if (words?.isGood) return html`<span class="small okfg skills-plain">能用，${words.text}</span>`
  const said = words?.text ?? state.text
  return html`
    ${said ? html`<span class="small dangerfg skills-plain anywhere">${said}</span>` : last && html`<span class="small muted skills-plain anywhere">${ago(last.at, now)}试过：${last.text}</span>`}
    <button class="btn sm ghost" disabled=${state.isTrying} onClick=${go}>${state.isTrying ? '正在试…' : type === 'command' ? '启动它试一下' : '连一下试试'}</button>`
}

function ServerPage(given: Given) {
  const { app, own, side, local: anyLocal, shared: anyShared } = given
  const { acts } = own
  const [local, shared] = [anyLocal as LocalServer | undefined, anyShared as TeamServer | undefined]
  const type = side === 'team' ? shared!.card.type : local!.type
  const line = side === 'team' ? shared!.line : local!.line
  const keys = side === 'team' ? shared!.card.keys.map(({ name, how }) => ({ name, how })) : local!.keys.map((name) => ({ name, how: '' }))
  const { tools, login } = side === 'team' ? shared!.card : local!
  const isHere = local && ['installed', 'update'].includes(local.state)
  const signIn = async () => {
    const answer = await acts.ask('skills.signIn', { key: local!.key })
    if (answer.ok) acts.openLink(answer.value.address)
    else acts.tell('danger', answer.text)
  }
  return html`
    <${PageHead} ...${given} />
    <div class="body">
      <div class="anywhere">${(side === 'team' ? shared : local)!.about}</div>
      <${Notes} ...${given} />
      ${side === 'team' && html`<${WhoHas} own=${own} shared=${shared} />`}
      ${isHere && html`<div class="note ok mt8">装好了：${local.where || '全部 AI · 所有项目'}。</div>`}
      ${line && html`<div class="sec">${type === 'command' ? '启动这个程序' : '连到这个地址'}</div><div class="code">${line}</div>`}
      ${side === 'team' && shared!.card.inside && html`<div class="tiny muted">在公司网络里，或者连着 VPN 才通。</div>`}
      ${keys.length > 0 && html`<div class="sec">要填的密钥</div>${keys.map(({ name, how }) => html`<div class="skills-checkline" key=${name}><span class="mono grow cut">${name}</span><span class="small muted anywhere">${side === 'team' ? how || '各人填各人的' : '填好了，只在这台电脑上'}</span></div>`)}`}
      ${login && html`<div class="small mt8 inset">要登录，各人用各人的账号。${local?.inOrca && html`<button class="link inline" onClick=${signIn}>登录</button>`}</div>`}
      ${local && local.line === line && local.state !== 'taken' && !local.key.startsWith('away ') && html`<div class="sec">${tools ? `能做 ${tools} 件事` : '能不能用'}<span class="grow"></span><${Checker} acts=${acts} one=${local} now=${app.state.now} /></div>`}
      ${side === 'team' && !local && tools !== null && html`<div class="sec">能做 ${tools} 件事</div><div class="small inset">${shared!.card.toolNames.map((tool) => html`<div key=${tool} class="mono">${tool}</div>`)}</div>`}
      ${side === 'local' && local!.lines.length > 0 && html`<div class="sec">在哪里</div><div class="kv inset">${local!.lines.map(({ computer, words }) => html`<span>${computer}</span><span class="anywhere">${words}</span>`)}</div>`}
      ${side === 'team' && html`<${EachVersion} app=${app} own=${own} shared=${shared} />`}
      ${shared && html`<${Used} own=${own} shared=${shared} now=${app.state.now} />`}
    </div>`
}
