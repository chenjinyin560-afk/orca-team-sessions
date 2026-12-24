/** The smaller dialogs of the bots: the id and the secret of an app, taking a bot away, and answering whoever said that an answer was wrong. */
import { html, useState } from '../../lib/preact-htm.mjs'
import { Dialog, Leave } from '../../parts/dialog'
import type { BotActs } from './acts'
import { inShort } from '../project/words'
import type { BotsState } from './state'

type Given = { state: BotsState; acts: BotActs }

/** Where Feishu lists the apps that somebody has made, for themselves alone; and the page of one of them. */
const CONSOLE = 'https://open.feishu.cn/app'
const APP_ID = /^cli_[0-9a-zA-Z]{8,40}$/

/** `isNew`: an app that somebody had before becomes a bot here; else the secret of the open one is replaced. The secret goes to the server, and is nowhere in what the panel keeps. */
export function SecretDialog({ state, acts, isNew }: Given & { isNew: boolean }) {
  const [appId, setAppId] = useState('')
  const [secret, setSecret] = useState('')
  const [why, setWhy] = useState('')
  const isBusy = state.doing.includes('secret')
  const bot = isNew ? null : state.open?.bot.value ?? null
  const isFull = appId.trim() !== '' && secret.trim() !== ''
  const go = async () => {
    if (!isFull || isBusy) return
    setWhy('')
    setWhy(await acts.keepSecret(bot?.id ?? null, appId.trim(), secret.trim()))
  }
  const field = (event: Event) => (event.target as HTMLInputElement).value
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) void go() }
  return html`
    <${Dialog} title=${isNew ? '接一个已有的飞书应用' : `换密钥：${bot?.name ?? ''}`} onClose=${acts.closeDialog} filled=${secret !== ''}
      foot=${html`<${Leave} isGoingOn=${isBusy} onClose=${acts.closeDialog} /><button class="btn pri" disabled=${!isFull || isBusy} onClick=${() => void go()}>${isBusy ? '正在核对…' : '核对'}</button>`}>
      <div class="small">${isNew ? html`打开飞书开放平台的“开发者后台”，那里列着你建过的应用。点进要接的那一个，左边“凭证与基础信息”里有下面这两样，抄过来。` : '飞书开放平台里打开这个应用，左边“凭证与基础信息”里有这两样。'}
        <button class="link inline" onClick=${() => void acts.open(APP_ID.test(appId.trim()) ? `${CONSOLE}/${appId.trim()}/baseinfo` : CONSOLE)}>${APP_ID.test(appId.trim()) ? '打开这个应用的那一页' : '打开开发者后台'}</button></div>
      <div class="note plain mt8">一个应用只能连一处。已经接在 Orca 或者别的程序上的，先在那边断开，不然话会一半到那边、一半到这边。</div>
      <label class="lbl" for="feishu-app-id">App ID</label>
      <input id="feishu-app-id" class="input" value=${appId} placeholder="cli_ 开头" autocomplete="off" spellcheck="false" disabled=${isBusy} onInput=${(event: Event) => setAppId(field(event))} onKeyDown=${onKey} />
      <label class="lbl" for="feishu-app-secret">App Secret</label>
      <input id="feishu-app-secret" class="input" type="password" value=${secret} autocomplete="off" disabled=${isBusy} onInput=${(event: Event) => { setSecret(field(event)); setWhy('') }} onKeyDown=${onKey} />
      ${why && html`<div class="note danger mt8" role="alert">${why}</div>`}
      <div class="tiny muted mt8">直接交给团队服务器加密存着。${isNew && '核对完，会告诉你这个应用还缺什么。'}</div>
    <//>`
}

export function RemoveDialog({ state, acts }: Given) {
  const bot = state.open?.bot.value
  if (!bot) return html`<${Dialog} title="删掉机器人" onClose=${acts.closeDialog}><div class="note plain">这个机器人已经删掉了。</div><//>`
  const [answers, says] = [bot.groups.filter(({ answerer }) => answerer).length, bot.groups.filter(({ isTold }) => isTold).length]
  const isBusy = state.doing.includes(`remove ${bot.id}`)
  return html`
    <${Dialog} title=${`删掉 ${bot.name}？`} onClose=${acts.closeDialog}
      foot=${html`<button class="btn" data-first onClick=${acts.closeDialog}>取消</button><button class="btn pri danger" disabled=${isBusy} onClick=${() => void acts.remove(bot)}>${isBusy ? '正在删…' : '删掉'}</button>`}>
      <div class="small">${answers > 0 && `${answers} 个群会没人答，`}${says > 0 && `${says} 个群里不再说迭代的变化，`}先断开，再把密钥从服务器删掉。飞书里的应用还在${bot.makersLink && html`，不要了的话，<button class="link inline" onClick=${() => void acts.open(bot.makersLink!)}>去飞书后台停用</button>`}。</div>
    <//>`
}

/** Said in this person's own name, in the place where it was asked. */
export function AnswerDialog({ state, acts, about }: Given & { about: { ask: string; who: string; question: string; said: string } }) {
  const [text, setText] = useState('')
  const [why, setWhy] = useState('')
  const isBusy = state.doing.includes(`ask ${about.ask}`)
  const go = async () => {
    setWhy('')
    setWhy(await acts.answerBack(about.ask, text))
  }
  return html`
    <${Dialog} title=${`回 ${about.who}`} onClose=${acts.closeDialog} filled=${text.trim() !== ''}
      foot=${html`<${Leave} isGoingOn=${isBusy} onClose=${acts.closeDialog} /><button class="btn pri" disabled=${!text.trim() || isBusy} onClick=${() => void go()}>${isBusy ? '正在发…' : '发给他'}</button>`}>
      <div class="small muted">以你的名义，机器人发在他问的那句下面。</div>
      <div class="small mt8">问的是：“${inShort(about.question, 80)}”</div>
      <div class="small dangerfg mt4">${about.who} 说不对：${about.said}</div>
      <textarea class="input mt8" aria-label="回他的话" maxlength="500" value=${text} onInput=${(event: Event) => setText((event.target as HTMLTextAreaElement).value)}></textarea>
      ${why && html`<div class="note danger mt8" role="alert">${why}</div>`}
    <//>`
}
