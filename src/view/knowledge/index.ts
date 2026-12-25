/** 知识: what the team has learned, handed to everybody's sessions. What this describes, shell/page.ts says. */
import { html } from '../lib/preact-htm.mjs'
import { SearchBox } from '../parts/search-box'
import { definePage } from '../shell/page'
import { createKnowledgeActs, type KnowledgeActs } from './acts'
import { AllEntries } from './all'
import { ChooseAgent } from './connect'
import { EntryBeside } from './entry'
import { FoundBeside } from './found-beside'
import { UsedHere } from './in-session'
import { ReadAtNight } from './in-sharing'
import { NightFoot, NightPage } from './night'
import { FOUND } from './reading'
import { ReviewFoot, ToReview } from './review'
import { knowledgeRows } from './rows'
import { StandardBeside, Standards } from './standard'
import { initialKnowledge, KEPT, type KnowledgeState } from './state'

/** 全部 and 标准 are lists with what is open beside them; the other two have the whole width. */
const BODIES = { all: AllEntries, todo: ToReview, standard: Standards, night: NightPage }
const FEET = { todo: ReviewFoot, night: NightFoot }

export const knowledge = definePage<KnowledgeState, KnowledgeActs>({
  id: 'knowledge', name: '知识', block: 'knowledge', label: '知识的哪一块', isAcross: true,
  unchosen: (half) => ({ all: '选一条知识', standard: '选一份标准' }[half] ?? ''),
  halves: ({ state: { page: { value } }, acts }) => [
    { id: 'all', name: '全部' }, ...(acts.isAdmin() ? [{ id: 'todo', name: '要看的', hasDot: Boolean(value && (value.proposals.length > 0 || value.skill?.draft)) }] : []),
    { id: 'standard', name: '标准' }, { id: 'night', name: '每晚整理' }
  ],
  initial: initialKnowledge, kept: KEPT,
  createActs: createKnowledgeActs,
  read: ({ acts }, half) => acts.readShown(half),
  readTodo: ({ acts }) => acts.readTodo(),
  hear: ({ acts }, change) => acts.hear(change),
  todo: knowledgeRows,
  Head: ({ own: { state, acts }, half }) => half === 'all' && html`<${SearchBox} name="搜知识" hint="搜知识：问题、做法" words=${state.find} isSearching=${false} onType=${acts.find} onEnter=${() => {}} />`,
  Body: ({ app, own, half }) => html`<${BODIES[half as keyof typeof BODIES] ?? AllEntries} app=${app} own=${own} />`,
  Foot: ({ app, own, half }) => (half in FEET ? html`<${FEET[half as keyof typeof FEET]} app=${app} own=${own} />` : null),
  Beside: ({ app, own, beside: { kind, id } }) => (kind === FOUND ? html`<${FoundBeside} app=${app} own=${own} />` : kind === 'standard' ? html`<${StandardBeside} key=${`standard ${id}`} app=${app} own=${own} repository=${id} />` : html`<${EntryBeside} key=${id} app=${app} own=${own} id=${Number(id)} />`),
  Dialog: ({ app, own }) => html`<${ChooseAgent} app=${app} own=${own} />`,
  OnSession: ({ app, own, rec }) => html`<${UsedHere} key=${rec.key} app=${app} own=${own} rec=${rec} />`,
  OnSharing: ReadAtNight
})
