/** What is said to somebody else in this person's name: 交给同事, 交回, and a question to one person. Each shows all that they will read, before it goes. */
import type { Colleague } from '../../protocol'
import type { App } from '../acts'
import { html, useState } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import { whyAsked } from '../logic/share-form'
import { Avatar } from '../parts/avatar'
import { Dialog } from '../parts/dialog'
import type { CircleDialog } from './state'

/** So many are side by side to choose from; more of them are a list. */
const SIDE_BY_SIDE = 5
const FIRST_WORDS = 160

export function CircleDialogs({ app, about }: { app: App; about: CircleDialog }) {
  const { state } = app
  if (about.kind === 'pass') {
    const rec = state.records[about.key]
    return rec ? html`<${PassOn} app=${app} rec=${rec} words=${about.words} />` : null
  }
  return about.kind === 'giveBack' ? html`<${GiveBack} app=${app} pass=${about.pass} />` : html`<${Write} app=${app} ...${about} />`
}

const typed = (put: (text: string) => void) => (event: Event) => put((event.currentTarget as HTMLTextAreaElement).value)

/** Where it stopped, in a sentence to begin with: this person says it better. */
function leftOver({ state, doing, preview }: Rec): string {
  const said = preview?.from === 'agent' ? preview.text.replace(/\s+/g, ' ').trim().slice(0, FIRST_WORDS) : ''
  const waits = state === 'waiting' && doing ? `还没往下走，等着批准：${doing.about || doing.name}` : ''
  return [said, waits].filter(Boolean).join(' ') || ''
}

function PassOn({ app: { state, acts }, rec, words: before }: { app: App; rec: Rec; words?: string }) {
  const me = state.status.value?.me?.id
  const others = state.people.filter(({ id }) => id !== me)
  const [who, setWho] = useState<string | null>(others.length <= SIDE_BY_SIDE ? others[0]?.id ?? null : null)
  const [words, setWords] = useState(before ?? leftOver(rec))
  const to = others.find(({ id }) => id === who)
  const isGoing = state.circle.doing.includes(`pass ${rec.key}`)
  const goes = [`整段对话${rec.messages ? `，${rec.messages} 条` : ''}`, rec.branch && `分支 ${rec.branch}`].filter(Boolean) as string[]
  // It lies on the server for its owner alone, and nobody has asked them yet whether others may see it all the same.
  const warning = rec.id && rec.visibility === 'private' && rec.envMissing ? whyAsked() : null
  const mayRead = Boolean(rec.id) && (rec.visibility === 'team' || rec.grants?.some(({ userId }) => userId === who))
  return html`
    <${Dialog} title=${`交给同事：${rec.title}`} onClose=${acts.closeDialog} filled=${words !== (before ?? leftOver(rec)) && !isGoing}
      foot=${html`<button class="btn" onClick=${acts.closeDialog}>${isGoing ? '关掉，后台接着做' : '取消'}</button>
        <button class="btn pri" disabled=${!to || !words.trim() || isGoing} onClick=${() => acts.passOn(rec.key, { to: { id: to!.id, name: to!.name }, words: words.trim(), goes })}>${isGoing ? '正在交…' : to ? `${warning ? '仍然' : ''}交给 ${to.name}` : '先选一位同事'}</button>`}>
      ${others.length === 0 ? html`<div class="small muted">团队里还没有别人。先到“设置和成员”里邀请同事。</div>` : html`<${WhoTo} people=${others} who=${who} pick=${setWho} />`}
      <div class="lbl">跟他说</div>
      <textarea class="input" rows="3" maxlength="4000" aria-label="跟他说" placeholder="做到哪了，还差什么" value=${words} onInput=${typed(setWords)}></textarea>
      <div class="lbl">一起带过去</div>
      <div class="scopes">${goes.map((one) => html`<div key=${one}>${one}</div>`)}</div>
      <div class="tiny muted mt4">只带对话，不带代码：没提交、没推送的改动他拿不到，先推上去再交。</div>
      ${warning && html`<div class="note danger mt8" role="alert"><b>${warning.title}</b><div>${warning.text}</div></div>`}
      ${to && html`<div class=${`small mt8 ${mayRead ? 'muted' : 'warnfg'}`}>${mayRead ? `${to.name} 本来就看得到这个会话。` : `这个会话现在 ${to.name} 看不到，交出去以后，${to.name} 看得到全部内容。`}</div>`}
    <//>`
}

function WhoTo({ people, who, pick }: { people: Colleague[]; who: string | null; pick: (id: string) => void }) {
  if (people.length > SIDE_BY_SIDE) {
    return html`
      <label class="lbl" for="circle-who">交给谁</label>
      <select id="circle-who" class="input" value=${who ?? ''} onChange=${(event: Event) => pick((event.currentTarget as HTMLSelectElement).value)}>
        ${who === null && html`<option value="">选一位同事</option>`}${people.map(({ id, name, online }) => html`<option key=${id} value=${id}>${name}${online === false ? '（不在线）' : ''}</option>`)}
      </select>`
  }
  return html`
    <div class="lbl">交给谁</div>
    <div class="row gap6 wrap" role="radiogroup" aria-label="交给谁">
      ${people.map(({ id, name, online }) => html`<button key=${id} class=${`chip big ${id === who ? 'on' : ''}`} role="radio" aria-checked=${id === who} onClick=${() => pick(id)}><${Avatar} id=${id} name=${name} size=${18} online=${online} />${name}</button>`)}
    </div>`
}

function GiveBack({ app: { state, acts }, pass: id }: { app: App; pass: string }) {
  const pass = state.circle.passes.find((one) => one.id === id)
  const own = pass?.sourceId ? Object.values(state.records).find((rec) => rec.mine && rec.own?.id === pass.sourceId) : undefined
  const first = own ? leftOver(own) : ''
  const [line, setLine] = useState(first)
  const [branch, setBranch] = useState(own?.branch ?? '')
  if (!pass) return html`<${Dialog} title="交回" onClose=${acts.closeDialog}><div class="small">这件事已经不用你交回了：可能已经交回过，或者对方删掉了那个会话。</div><//>`
  const isGoing = state.circle.doing.includes(`giveBack ${id}`)
  return html`
    <${Dialog} title=${`交回给 ${pass.back.name}：${pass.title}`} onClose=${acts.closeDialog} filled=${line !== first && !isGoing}
      foot=${html`<button class="btn" onClick=${acts.closeDialog}>取消</button><button class="btn pri" disabled=${!line.trim() || isGoing} onClick=${() => acts.giveBack(pass, line.trim(), branch.trim())}>${isGoing ? '正在交回…' : '交回'}</button>`}>
      <div class="quote">${pass.from.name} 说的：${pass.words}</div>
      <div class="lbl">一句结论</div>
      <textarea class="input" rows="3" maxlength="4000" aria-label="一句结论" placeholder="做完了什么，测过没有" value=${line} onInput=${typed(setLine)}></textarea>
      <label class="lbl" for="circle-branch">改动在哪个分支</label>
      <input id="circle-branch" class="input mono" placeholder="没有改代码就空着" value=${branch} onInput=${typed(setBranch)} />
      <div class="tiny muted mt8">${pass.back.name} 会收到这句结论和分支名。你的会话还是你的。</div>
    <//>`
}

function Write({ app: { state, acts }, to, sessionId, title, asked, about }: { app: App } & Extract<CircleDialog, { kind: 'write' }>) {
  const [words, setWords] = useState('')
  const isGoing = state.circle.doing.includes(`write ${to.id}`)
  return html`
    <${Dialog} title=${asked ? `回 ${to.name}` : `问 ${to.name} 一句`} onClose=${acts.closeDialog} filled=${words.trim() !== '' && !isGoing}
      foot=${html`<button class="btn" onClick=${acts.closeDialog}>取消</button><button class="btn pri" disabled=${!words.trim() || isGoing} onClick=${() => acts.write(to, words.trim(), sessionId, about)}>${isGoing ? '正在发…' : '发给他'}</button>`}>
      ${title && html`<div class="small muted">关于「${title}」</div>`}
      ${asked && html`<div class="quote">${to.name}：${asked}</div>`}
      <textarea class="input mt8" rows="3" maxlength="2000" aria-label="说什么" value=${words} onInput=${typed(setWords)}></textarea>
      <div class="tiny muted mt4">这句是说给 ${to.name} 本人的，不进会话。他的 Orca 会弹出来，不在线就等他打开时看到。</div>
    <//>`
}
