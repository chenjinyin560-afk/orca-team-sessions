/**
 * Joining a team: the one string that somebody was sent, and a name; and, before anything is read, what joining lets this computer
 * read, send and do. The button, and why the last try did not work, stay in sight while the rest scrolls.
 */
import type { App } from '../acts'
import { html, type Child } from '../lib/preact-htm.mjs'
import { isUnencrypted } from '../logic/address'
import { ComeBack } from '../joining/back'
import { OtherCopyHere } from '../joining/other-copy'
import { WhatItDoes } from '../joining/what-it-does'
import { WhereFrom } from '../joining/where-from'
import { placeOf } from '../joining/come-back'
import { Whose } from '../joining/whose'
import { Choice } from '../parts/dialog'
import { onceDrawn } from '../parts/drawn'
import { Alarm, Check } from '../parts/icons'
import { Hint, Problem } from '../ui/states'
import { CODE_FIELD, invitationIn, LINK_FIELD, missing, NAME_FIELD, SERVER_FIELD } from '../logic/invitation'

export function Join({ app }: { app: App }) {
  const { state, acts } = app
  const { server, connect, busy, failure, pasted, isApart, whose, code, reach } = state.join
  const { problem: reason, before, unsure } = state.status.value!
  const isElsewhere = Boolean(state.copies.other?.isConnected || state.copies.other?.onlyReads)
  if (unsure) return html`<${Whose} app=${app} unsure=${unsure} />`
  const lacking = missing(state.join)
  const isUnderstood = code !== '' && !isApart
  /** The address did not come with the code: it is where they were before. */
  const isGuessed = isUnderstood && !invitationIn(pasted)
  /** They have what they need, wherever that leads: where they were before does not matter any more. */
  const isPasted = isUnderstood && !isGuessed
  /** What was sent to them is one piece: pasted anywhere, each part of it goes to its own field, and only the name is left to write. */
  const onPaste = (event: ClipboardEvent) => {
    const found = invitationIn(event.clipboardData?.getData('text') ?? '')
    if (!found) return
    event.preventDefault()
    if (isApart) acts.setJoin(found)
    else acts.takeLink(event.clipboardData!.getData('text').trim())
    onceDrawn(() => document.getElementById('join-name')?.focus())
  }
  /** Enter in any of them joins, or leads to the first one that is empty still. */
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.isComposing) return
    if (lacking.length > 0) document.getElementById(`join-${lacking[0].key}`)?.focus()
    else void acts.join()
  }
  const field = (key: 'server' | 'name' | 'code') => ({
    id: `join-${key}`, class: 'input', value: state.join[key], onPaste, onKeyDown: onKey,
    onInput: (event: Event) => acts.setJoin({ [key]: (event.target as HTMLInputElement).value })
  })
  const choice = (value: boolean, title: string, about: string) => html`<${Choice} on=${connect === value} title=${title} about=${about} onPick=${() => acts.setJoin({ connect: value })} />`
  return html`
    <div class="pane"><div class="body"><div class="join">
      ${isElsewhere && html`<${OtherCopyHere} app=${app} />`}
      <div><h1>加入团队</h1><div class="small muted">加入后能看到同事的 AI 在做什么，也能把自己的会话共享出去。</div></div>
      ${!isElsewhere && html`<${OtherCopyHere} app=${app} />`}
      ${reason && html`<${Hint} tone="warn"><span role="alert">${reason}</span><//>`}
      ${before && !isElsewhere && !isPasted && html`<${ComeBack} app=${app} before=${before} />`}

      ${isApart ? html`
        <div class="u-field"><label class="u-label" for="join-server">${SERVER_FIELD}</label><input placeholder="https://sessions.example.com" ...${field('server')} /></div>
        <div class="u-field"><label class="u-label" for="join-code">${CODE_FIELD}</label><input placeholder="粘贴收到的码，整段也行" aria-describedby="join-code-from" ...${field('code')} />
          <div id="join-code-from" class="small muted">用登录码、重新登录码的，填你原来的名字。 <button class="link" onClick=${() => acts.fillApart(false)}>只贴一串</button></div></div>` : html`
        <div class="u-field"><label class="u-label" for="join-link">贴上${LINK_FIELD}</label>
          <textarea id="join-link" class="input mono" rows="3" placeholder="把收到的链接或者整段话贴在这里" aria-describedby="join-link-from" value=${pasted} onPaste=${onPaste} onKeyDown=${onKey}
            onInput=${(event: Event) => acts.takeLink((event.target as HTMLTextAreaElement).value)}></textarea>
          <div id="join-link-from" class="small">
            ${isGuessed ? html`<${Seen} is="unsure" title=${`会用在你以前在的 ${placeOf(server)}`}>这一串里没有服务器地址。点“加入”才发过去；不是那里的码，就点“分开填”写上地址。<//>`
              : isUnderstood && reach === 'asking' ? html`<${Seen} is="unsure" title=${`正在连 ${placeOf(server)}……`}><//>`
              : isUnderstood && reach !== null && typeof reach === 'object' ? html`<${Seen} is="wrong" title=${`连不上 ${placeOf(server)}`}>${reach.text}<//>`
              : isUnderstood ? html`<${Seen} is="ok" title=${`连上了：${placeOf(server)}`}>${whose && html`这是 <b>${whose.name}</b> 的登录。你是 ${whose.name} 就接着点下面，名字沿用原来的。不是的话先别点：码贴错了，请告诉发给你的人。`}<//>`
                : pasted.trim() ? html`<${Seen} is="wrong" title="认不出这一串">要整段复制：是一个带 /join# 的链接，或者写着“${SERVER_FIELD}”和“邀请码”的几行字。<//>`
                  : !before?.name && html`<${WhereFrom} wasHere=${Boolean(before)} />`}
            ${(!isUnderstood || isGuessed) && html` <button class="link" onClick=${() => acts.fillApart(true)}>分开填</button>`}
          </div></div>`}
      ${isUnencrypted(server) && (isApart || code !== '') && html`<${Hint} tone="warn"><span role="alert"><b>这个地址没有加密。</b>会话内容在网络上可能被别人看到，最好用 https 开头的地址。</span><//>`}
      ${!whose && html`<div class="u-field"><label class="u-label" for="join-name">${NAME_FIELD}</label><input placeholder="同事看到的名字，比如：小李" maxlength="40" ...${field('name')} /></div>`}

      <div class="u-field"><div class="u-label">这台电脑</div>
        <div role="radiogroup" aria-label="这台电脑">
          ${choice(true, '连接这台电脑', '你的会话会出现在“我的”里，可以共享给同事，也能接管同事的会话。')}
          ${choice(false, '先不连电脑', '只看同事的会话。以后可以在“设置 → 我的电脑”里再连。')}
        </div>
        ${connect && html`<${WhatItDoes} />`}</div>
    </div></div>
    <div class="foot"><div class="join">
      ${failure && html`<${Problem} what="没有加入" why=${failure.text} />`}
      <div class="row gap6">
        <button class="btn pri" disabled=${lacking.length > 0 || busy} onClick=${() => acts.join()}>${busy ? '正在加入…' : whose ? `我是 ${whose.name}，登录` : '加入'}</button>
        ${lacking.length > 0 && html`<span class="small muted">还没填：${lacking.map((one) => one.label).join('、')}</span>`}
      </div>
      <div class="small muted mt4">插件出错时，会把哪一步出错、为什么、版本报给你们团队自己的服务器，方便查。不报会话内容、标题、路径。</div>
    </div></div></div>`
}

/** What was made out of what was pasted, right under it. */
function Seen({ is, title, children }: { is: 'ok' | 'unsure' | 'wrong'; title: string; children?: Child }) {
  return html`
    <div class="row gap6 join-seen" role=${is === 'wrong' ? 'alert' : 'status'}><span class=${is === 'ok' ? 'okfg' : is === 'wrong' ? 'dangerfg' : 'muted'}>${is === 'ok' ? html`<${Check} />` : html`<${Alarm} />`}</span>
      <div class="grow"><div class="anywhere">${title}</div>${children && html`<div class="muted anywhere">${children}</div>`}</div></div>`
}
