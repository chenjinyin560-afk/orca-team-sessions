/** 知识: what the team has learned, handed to everybody's sessions. What this describes, shell/page.ts says. */
import { html } from '../lib/preact-htm.mjs'
import { SearchTool } from '../parts/tools'
import { definePage } from '../shell/page'
import { createKnowledgeActs, type KnowledgeActs } from './acts'
import { AllEntries } from './all'
import { ChooseAgent } from './connect'
import { EntryBeside } from './entry'
import { UsedHere } from './in-session'
import { ReadAtNight } from './in-sharing'
import { MineBeside, NightFoot, NightPage } from './night'
import { ProposalBeside } from './proposal'
import { PastBeside, ReviewFoot, ToReview } from './review'
import { knowledgeRows } from './rows'
import { StandardBeside } from './standard'
import { initialKnowledge, KEPT, type KnowledgeState } from './state'

/** Two lists, and a page of what can be set; what is opened stands beside each of them. */
const BODIES = { all: AllEntries, todo: ToReview, night: NightPage }
const FEET = { todo: ReviewFoot, night: NightFoot }

export const knowledge = definePage<KnowledgeState, KnowledgeActs>({
  id: 'knowledge', name: '知识', block: 'knowledge', label: '知识的哪一块', isAcross: true,
  halves: ({ state: { page: { value } }, acts }) => [
    { id: 'all', name: '知识' }, ...(acts.isAdmin() ? [{ id: 'todo', name: '要看的', count: value?.proposals.length ?? 0, hasDot: Boolean(value && value.proposals.length === 0 && value.skill?.draft) }] : []),
    { id: 'night', name: '每晚整理' }
  ],
  initial: initialKnowledge, kept: KEPT,
  createActs: createKnowledgeActs,
  read: ({ acts }, half) => acts.readShown(half),
  readTodo: ({ acts }) => acts.readTodo(),
  hear: ({ acts }, change) => acts.hear(change),
  todo: knowledgeRows,
  halfOf: (kind) => (kind === 'entry' ? 'all' : ['proposal', 'past'].includes(kind) ? 'todo' : 'night'),
  Tools: ({ own: { state, acts }, half }) => half === 'all' && Boolean(state.page.value?.entries.length) && html`<${SearchTool} name="搜知识" hint="搜知识：问题、做法" words=${state.find} onType=${acts.find} />`,
  Body: ({ app, own, half }) => html`<${BODIES[half as keyof typeof BODIES] ?? AllEntries} app=${app} own=${own} />`,
  Foot: ({ app, own, half }) => (half in FEET ? html`<${FEET[half as keyof typeof FEET]} app=${app} own=${own} />` : null),
  Beside({ app, own, beside: { kind, id } }) {
    if (kind === 'past') return html`<${PastBeside} app=${app} own=${own} />`
    if (kind === 'mine') return html`<${MineBeside} app=${app} own=${own} />`
    if (kind === 'proposal') return html`<${ProposalBeside} key=${id} app=${app} own=${own} id=${Number(id)} />`
    return kind === 'standard' ? html`<${StandardBeside} key=${`standard ${id}`} app=${app} own=${own} repository=${id} />` : html`<${EntryBeside} key=${id} app=${app} own=${own} id=${Number(id)} />`
  },
  Dialog: ({ app, own }) => html`<${ChooseAgent} app=${app} own=${own} />`,
  OnSession: ({ app, own, rec }) => html`<${UsedHere} key=${rec.key} app=${app} own=${own} rec=${rec} />`,
  OnSharing: ReadAtNight
})
