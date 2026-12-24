/** What stands in the place of an answer that the agent could not give: why, what helps, and folded away the words of its own program. */
import { html } from '../lib/preact-htm.mjs'
import { whyNot, type NotAnswered } from '../logic/no-answer'
import { Folded } from '../parts/folded'
import { Words } from '../parts/markdown'
import { has, Rest, type Texts } from './texts'

export function NoAnswerView({ piece, agent, texts, now }: { piece: NotAnswered; agent: string; texts: Texts; now: number }) {
  const { is, next } = whyNot(piece, now)
  const its = html`<${Words} text=${piece.text} sought=${texts.sought} onLink=${texts.onLink} /><${Rest} cut=${piece.cut} texts=${texts} />`
  if (!is) return html`<div class="note danger"><b>${agent} 没能回答：</b>${its}</div>`
  return html`
    <div class="note danger">
      <div><b>${agent} 没能回答：</b>${is}。</div>
      <div class="mt4">${next}。</div>
      <${Folded} name=${`${piece.id} its words`} head=${html`<span class="tiny">它的原话</span>`} isWanted=${has(piece.text, texts.finding)} folding=${texts}>${its}<//>
    </div>`
}
