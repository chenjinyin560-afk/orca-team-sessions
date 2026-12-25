/** Right under the field on the page where one joins: where the string comes from that belongs in there. Whoever has the plugin on a second computer of theirs, and whoever is new, ask for different ones. */
import { html } from '../lib/preact-htm.mjs'

/** `wasHere`: somebody was in a team on this computer, and nobody knows who. */
export const WhereFrom = ({ wasHere }: { wasHere: boolean }) => html`
  <dl class="join-from">
    <dt>自己的另一台电脑</dt><dd>在已经登录的那台上点 齿轮 → 我的电脑 → 添加电脑，选“那台也装了 Orca”。</dd>
    <dt>第一次加入</dt><dd>让管理员点 齿轮 → 设置和成员 → 邀请同事，把那一串发给你。</dd>
    ${wasHere && html`<dt>以前加入过</dt><dd>没有别的电脑登录着的，让管理员点 齿轮 → 设置和成员 → 成员，在你那一行的 ⋯ 里点“重新登录码”，发给你。</dd>`}
  </dl>`
