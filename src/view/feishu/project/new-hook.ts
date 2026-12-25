/** An address that is to hear of an iteration: nothing goes there before this person presses for it, and it is on once something has arrived. */
import type { HookTried } from '../../../feishu/project/protocol'
import type { App } from '../../acts'
import { html, useState } from '../../lib/preact-htm.mjs'
import type { ProjectActs } from './acts'
import { isAdminIn, Spin } from './parts'
import type { Named } from './subscribe'

const IN_GROUP = '群里的人都会看到单号、标题和谁在处理，不管他们在飞书项目里有没有权限。'
const FEISHU = /^https:\/\/open\.(feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\/.+/

export function NewHook({ app, acts, where }: { app: App; acts: ProjectActs; where: Named }) {
  const [address, setAddress] = useState('')
  const [key, setKey] = useState('')
  const [tried, setTried] = useState<Exclude<HookTried, { taken: true }> | 'trying' | null>(null)
  const isTrying = tried === 'trying'
  const isAddress = /^https?:\/\/[^\s/]+\.[^\s]+/.test(address)
  const isFeishu = FEISHU.test(address)
  /** To one address at a time: it stays as it is meanwhile. */
  const attempt = async (more: { allow?: boolean } = {}) => {
    if (!isAddress || isTrying) return
    setTried('trying')
    const answer = await acts.ask('feishu.project.addHook', { ...where, address, ...(key && { key }), ...more })
    if (!answer.ok) return setTried({ taken: false, why: 'other', text: answer.text, host: '' })
    if (!answer.value.taken) return setTried(answer.value)
    acts.tell('ok', isFeishu ? '收到了：群里多了一条。以后有变化就发到那里。' : '收到了。以后有变化就发到那里。')
    await acts.readTold(where)
  }
  return html`
    <div class="row gap6"><input class="input" aria-label="网址" placeholder="https://" value=${address} disabled=${isTrying} onInput=${(event: Event) => { setAddress((event.target as HTMLInputElement).value.trim()); setTried(null) }} />
      <button class="btn" disabled=${!isAddress || isTrying} onClick=${() => attempt()}>试发一条并打开</button></div>
    ${address && html`<div class="small muted">${!isAddress ? '这还不像一个网址' : isFeishu ? `认出来了：飞书群的自定义机器人，按飞书的格式发。它的关键词要填“缺陷”。${IN_GROUP}` : '一般的地址，发 JSON。收到的人都会看到单号、标题和谁在处理。'}</div>`}
    ${isTrying && html`<div class="row gap6 small muted" role="status"><${Spin} />正在发一条试的……</div>`}
    ${tried && !isTrying && tried.why === 'sign' && html`
      <div class="small warnfg" role="alert">没收到：这个机器人开了签名。把它的密钥贴进来，再试一次：</div>
      <div class="row gap6"><input class="input" type="password" autocomplete="off" aria-label="签名密钥" value=${key} onInput=${(event: Event) => setKey((event.target as HTMLInputElement).value.trim())} /><button class="btn" disabled=${!key} onClick=${() => attempt()}>再试</button></div>`}
    ${tried && !isTrying && tried.why !== 'sign' && html`
      <div class="small dangerfg" role="alert">没收到：${tried.text}${tried.why === 'inner' && isAdminIn(app) && html`<div class="mt4"><button class="btn sm" onClick=${() => attempt({ allow: true })}>把 ${tried.host} 加进名单，再试</button></div>`}</div>`}`
}
