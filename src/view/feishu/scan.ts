/**
 * One request that somebody agrees to in Feishu, and three ways to it: the phone reads the square, this computer's browser
 * opens the link, or it is copied to where a browser is. Whichever comes first counts, and what waits for it goes on by
 * itself. It looks and speaks as Orca's own does when it connects with Feishu (ConnectorQrStep.tsx there). The square is
 * drawn here: the link is not given to anybody for that.
 */
import type { App } from '../acts'
import { html, useLayoutEffect, useMemo, useState, type Child } from '../lib/preact-htm.mjs'
import { encode } from '../lib/uqr.mjs'
import { copy } from '../parts/code'
import { Spin } from './project/parts'

export type ScanState = 'waits' | 'expired' | 'refused'

/** So wide it is at least, as Orca's; a camera has to tell one square from the next; and wider than this it does not fit here. A link that needs more is not drawn: nobody is to hold their phone before what it cannot read. */
const [WIDE, SQUARE, MOST] = [134, 3, 300]
const two = (number: number) => String(number).padStart(2, '0')

function drawn(link: string): { size: number; wide: number; path: string } | null {
  try {
    const { size, data } = encode(link, { ecc: 'L', border: 0 })
    const wide = size * Math.max(SQUARE, Math.floor(WIDE / size))
    if (wide > MOST) return null
    const path = data.flatMap((row, y) => row.flatMap((isDark, x) => (isDark ? `M${x} ${y}h1v1h-1z` : []))).join('')
    return { size, wide, path }
  } catch {
    return null // longer than such a square can hold
  }
}

/** The time that is left. Nobody has to hear it every second. */
function Left({ app, until }: { app: App; until: number }) {
  const [now, setNow] = useState(app.state.now)
  useLayoutEffect(() => app.acts.everySecond(setNow), [])
  const seconds = Math.max(0, Math.round((until - now) / 1_000))
  return html`<span aria-hidden="true"> · ${Math.floor(seconds / 60)}:${two(seconds % 60)} 后过期</span>`
}

/**
 * `link` with `until`, when it is not good any more; `state`: whether somebody is still waited for. `lead`: whose phone it
 * is for. `onAgain` asks for another link; `onCancel`: nobody is to be waited for any more.
 */
export function ScanToAgree({ app, link, until, state, isBusy = false, lead = '用你自己的飞书扫', openLink, copied, onAgain, onCancel }: {
  app: App; link: string; until: number; state: ScanState; isBusy?: boolean; lead?: Child; openLink: (link: string) => void; copied: (isDone: boolean, what: string) => void; onAgain: () => void; onCancel?: () => void
}) {
  const square = useMemo(() => drawn(link), [link])
  const isOver = state !== 'waits'
  return html`
    <div class="feishu-scan mt8">
      <div class="row gap12 said wrap">
        ${square && html`
          <div class=${`feishu-square ${isOver ? 'over' : ''}`}><svg width=${square.wide} height=${square.wide} viewBox=${`0 0 ${square.size} ${square.size}`} fill="currentColor" shape-rendering="crispEdges" role="img" aria-label="用飞书扫的二维码"><path d=${square.path} /></svg></div>`}
        <div class="col gap6 feishu-ways"><b>${square ? lead : '到飞书的网页上，用你自己的账号点同意'}</b>
          ${isOver ? html`<span class="small warnfg" role="status">${state === 'refused' ? '你在飞书里点了取消' : '过期了'}</span><button class="btn sm pri" disabled=${isBusy} onClick=${onAgain}>${isBusy ? '正在拿新的…' : '换一个'}</button>`
            : html`<button class="btn sm" onClick=${() => openLink(link)}>在浏览器中打开</button><button class="link small" onClick=${() => copied(copy(link), '链接')}>复制链接</button>`}
        </div>
      </div>
      <div class="row gap6 small muted mt8">${isOver ? html`<span class="grow"></span>` : html`<${Spin} /><span class="grow" role="status">${square ? '正在等待扫码' : '正在等你同意'}<${Left} key=${until} app=${app} until=${until} /></span>`}${onCancel && html`<button class="link small" onClick=${onCancel}>取消</button>`}</div>
    </div>`
}
