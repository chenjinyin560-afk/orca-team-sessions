/** On the page where one joins, for whoever was in the team on this computer before: where that was, and how they come back. */
import type { LastTeam } from '../../protocol'
import type { App } from '../acts'
import { html, useState } from '../lib/preact-htm.mjs'
import { copy } from '../parts/code'
import { placeOf, waysBack, type WayBack } from './come-back'

export function ComeBack({ app: { acts }, before }: { app: App; before: LastTeam }) {
  const [isAll, setAll] = useState(false)
  const [first, ...rest] = waysBack(before)
  const line = ({ text, copies }: WayBack) => html`
    <div class="mt4" key=${text}>${text}
      ${copies && html`<div class="row gap6 mt4 wrap"><button class="btn sm" onClick=${() => acts.copied(copy(copies.words))}>${copies.name}</button>${/^docker/.test(copies.words) && html`<code class="mono small anywhere">${copies.words}</code>`}</div>`}
    </div>`
  return html`
    <div class="note plain mt12">
      <b>你以前在这台电脑上用过${before.name && `，名字是「${before.name}」`}，服务器是 ${placeOf(before.server)}。</b>
      ${line(first)}
      ${rest.length > 0 && (isAll ? rest.map(line) : html`<button class="link mt4" onClick=${() => setAll(true)}>${rest.every(({ isForAdmins }) => isForAdmins) ? '我自己就是管理员' : '还有别的办法'}</button>`)}
    </div>`
}
