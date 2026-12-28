/** On the right: one difference between what holds and what the agents found: what it would be, why, and from where. It is published together with all that is ticked in the list. */
import type { KnowledgePage, Proposal, Texts } from '../../knowledge/protocol'
import { html } from '../lib/preact-htm.mjs'
import { dateOf } from '../logic/time'
import { NotDone } from '../parts/not-done'
import { Reading } from '../parts/reading'
import { BesideHead } from '../shell/beside'
import { Hint, Nothing } from '../ui/states'
import { isDoing } from './acts'
import { textsIn } from './both-changed'
import { Editing, Lines, Sessions, type Given } from './parts'
import { DEEDS, NAMES } from './words'

const NONE: Texts = { when: '', do: '', good: '' }

/** What it would say from now on, or what it says that is to go; what it says now; and the others that go into it. */
export function textsOf({ entries }: Pick<KnowledgePage, 'entries'>, one: Proposal): { texts: Texts; was: Texts | undefined; others: Texts[] } {
  const [first, ...others] = one.entries.flatMap((about) => entries.find(({ id }) => id === about) ?? [])
  return { texts: one.what === 'out' && first ? textsIn(first) : textsIn({ ...NONE, ...one }), was: first && textsIn(first), others: others.map(textsIn) }
}

/** What there is to know of it in the list, in one line: what is in the way, else what is different. */
export function gistOf(one: Proposal, { texts, was }: ReturnType<typeof textsOf>): { text: string; isWarning: boolean } {
  if (one.lacks.length > 0) return { text: `还差“${one.lacks.join('”“')}”`, isWarning: true }
  if (one.isOutdated) return { text: '整理以后有人又改过，看清楚再勾', isWarning: true }
  if (one.what === 'out') return { text: one.why, isWarning: false }
  const changed = one.what === 'change' && was ? (['do', 'good', 'when'] as const).find((name) => texts[name] !== was[name]) ?? 'do' : 'do'
  return { text: texts[changed], isWarning: false }
}

export function ProposalBeside({ app, own, id }: Given & { id: number }) {
  const { state, acts } = own
  return html`
    <${Reading} read=${state.page} what="整理出来的" retry=${acts.readPage}>${(page: KnowledgePage) => {
      const one = page.proposals.find((each) => each.id === id)
      return one ? html`<${One} app=${app} own=${own} page=${page} one=${one} />`
        : html`<${BesideHead} app=${app} title="整理出来的" /><div class="body"><${Nothing} title="这一处已经定了">发布了，或者不要了。<//></div>`
    }}<//>`
}

function One({ app, own, page, one }: Given & { page: KnowledgePage; one: Proposal }) {
  const { state, acts } = own
  const { id, what, why, places, lacks, isOutdated, until, editedBy } = one
  const name = `proposal ${id}`
  const { texts, was, others } = textsOf(page, one)
  const [isBusy, isChanging] = [isDoing(state, name), state.editing?.key === name]
  const from = [...new Map(places.filter(({ sessionId }) => sessionId !== null).map((place) => [place.sessionId, place])).values()]
  const ways = !isChanging && html`
    ${what !== 'out' && html`<button class="btn sm noshrink" disabled=${isBusy} onClick=${() => acts.beginEdit(name)}>${lacks.length > 0 ? '补上' : '改字'}</button>`}
    <button class="btn sm noshrink" disabled=${isBusy} onClick=${() => acts.leave(one)}>${what === 'out' ? '留着' : '不要'}</button>`
  return html`
    <${BesideHead} app=${app} title=${DEEDS[what].name} more=${ways} />
    <div class="body"><div class="knowledge-page">
      <h3 class="knowledge-title">${texts.when}</h3>
      ${isOutdated && html`<${Hint} tone="warn">整理以后，有人又改过这一条。划掉的是现在用的，看清楚再勾。<//>`}
      ${lacks.length > 0 && !isChanging && html`<${Hint} tone="warn">还差“${lacks.join('”“')}”，会话里没有说，补上才能发布。<//>`}
      ${isChanging ? html`<${Editing} own=${own} name=${name} />` : html`<${Difference} what=${what} texts=${texts} was=${was} />`}
      ${others.length > 0 && html`<section><h3>并进来的</h3>${others.map((each, nth) => html`<${Lines} key=${nth} texts=${each} isOut />`)}</section>`}
      <${NotDone} what="没有做成" failure=${isChanging ? undefined : state.failed[name]} />
      <section><h3>为什么</h3><div class="anywhere">${why}</div>${from.length > 0 && html`<${Sessions} sessions=${from} onOpen=${acts.openSession} />`}</section>
      <div class="tiny muted">${editedBy && `${editedBy} 改过字。`}没发的留到 ${dateOf(until, app.state.now)}</div>
    </div></div>`
}

/** A new one as it would be; of another one only what is different, with what it says now. */
function Difference({ what, texts, was }: { what: Proposal['what']; texts: Texts; was: Texts | undefined }) {
  if (what === 'out') return html`<${Lines} texts=${texts} isOut isTitled />`
  const isSame = what === 'change' && was !== undefined && NAMES.every((name) => texts[name] === was[name])
  return html`<${Lines} texts=${texts} was=${what === 'new' || isSame ? undefined : was} isTitled />`
}
