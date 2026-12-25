/** On the page where one joins, for whoever was in the team on this computer before: where that was, and how they come back. */
import type { LastTeam } from '../../protocol'
import type { App } from '../acts'
import { html, useState } from '../lib/preact-htm.mjs'
import { copy } from '../parts/code'
import { placeOf, waysBack, type WayBack } from './come-back'

export function ComeBack({ app: { acts }, before }: { app: App; before: LastTeam }) {
  const [isAll, setAll] = useState(false)
  const ways = waysBack(before)
  // What only an administrator can do is not the first thing that everybody reads.
  const [first, ...rest] = ways[0].isForAdmins && !before.isAdmin ? [null, ...ways] : ways
  const line = ({ text, copies }: WayBack) => html`
    <div class="mt4" key=${text}>${text}
      ${copies && html`<div class="row gap6 mt4 wrap"><button class="btn sm" onClick=${() => acts.copied(copy(copies.words))}>${copies.name}</button>${/^docker/.test(copies.words) && html`<code class="mono small anywhere">${copies.words}</code>`}</div>`}
    </div>`
  return html`
    <div class="note plain mt12">
      <b>你以前在这台电脑上用过${before.name && `，名字是「${before.name}」`}，服务器是 ${placeOf(before.server)}。</b>
      ${first ? line(first) : html`<div class="mt4">照下面写的弄到一串，贴进去就回来了。</div>`}
      ${rest.length > 0 && (isAll ? rest.map((one) => line(one!)) : html`<button class="link mt4" onClick=${() => setAll(true)}>${rest.every((one) => one!.isForAdmins) ? '我自己就是管理员' : '还有别的办法'}</button>`)}
    </div>`
}
