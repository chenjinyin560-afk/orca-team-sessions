/** In a session of one's own whose account is used up: when it goes on by itself, and how it goes on now. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import { recordHere } from '../logic/own-keys'
import { OfferButton } from '../parts/offer-button'
import { passing } from '../session-circle/offers'
import { switching } from './offers'
import { whenComes } from './words'

export function UsedUp({ app, rec }: { app: App; rec: Rec }) {
  const { state, acts } = app
  const short = rec.mine ? state.accounts.shorts.find(({ left, sessions }) => left <= 0 && sessions.some(({ id }) => recordHere(state, rec.ownerId, id)?.key === rec.key)) : undefined
  if (!short) return null
  const [pass, other] = [passing(app, rec), switching(app, short, '换个账号接着做')]
  return html`
    <div class="note warn" role="status">
      <b>这个账号的额度用完了${short.backAt === null ? '' : `，${whenComes(short.backAt, state.now)} 恢复`}。</b>
      ${!other && html`<div class="tiny muted">要换账号，先到 Orca 的“设置 → AI 提供商账户”里再登录一个。</div>`}
      <div class="row gap6 mt4 wrap">
        ${pass && html`<${OfferButton} offer=${pass} />`}
        ${other && html`<${OfferButton} offer=${other} />`}
        <button class="btn sm" title="复制一份，选另一个 AI 工具接着做；原来的会话不变" onClick=${() => acts.openDialog({ kind: 'takeOver', key: rec.key })}>换成别的 AI</button>
      </div>
    </div>`
}
