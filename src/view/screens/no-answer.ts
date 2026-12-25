/** What stands in the place of an answer that the agent could not give: why, what helps, and folded away the words of its own program. */
import { html } from '../lib/preact-htm.mjs'
import { whyNot, type NotAnswered } from '../logic/no-answer'
import { Folded } from '../parts/folded'
import { Words } from '../parts/markdown'
import { has, Rest, type Texts } from './texts'

/** `again`: sends once more what got no answer; not given where nobody can or is to do that. */
export function NoAnswerView({ piece, agent, texts, now, again }: { piece: NotAnswered; agent: string; texts: Texts; now: number; again?: () => void }) {
  const { is, next } = whyNot(piece, now)
  const its = html`<${Words} text=${piece.text} sought=${texts.sought} onLink=${texts.onLink} /><${Rest} cut=${piece.cut} texts=${texts} />`
  const button = again && html`<div class="mt4"><button class="btn sm" title="把上一句原样再发一次" onClick=${again}>再发一次</button></div>`
  if (!is) return html`<div class="note danger"><b>${agent} 没能回答：</b>${its}${button}</div>`
  return html`
    <div class="note danger">
      <div><b>${agent} 没能回答：</b>${is}。</div>
      <div class="mt4">${next}。</div>
      ${button}
      <${Folded} name=${`${piece.id} its words`} head=${html`<span class="tiny">它的原话</span>`} isWanted=${has(piece.text, texts.finding)} folding=${texts}>${its}<//>
    </div>`
}
