/** 知识: what the team has learned, handed to everybody's sessions. What this describes, shell/page.ts says. */
import { html } from '../lib/preact-htm.mjs'
import { SearchBox } from '../parts/search-box'
import { definePage } from '../shell/page'
import { createKnowledgeActs, type KnowledgeActs } from './acts'
import { EntryBeside } from './entry'
import { sessionEntries, UsedHere } from './in-session'
import { ReadAtNight } from './in-sharing'
import { AllEntries, ToLook } from './lists'
import { LogBeside, NightBeside } from './night'
import { knowledgeRows } from './rows'
import { Standard, StandardHistory } from './standard'
import { initialKnowledge, KEPT, type KnowledgeState } from './state'
import { VersionsBeside } from './versions'

export const knowledge = definePage<KnowledgeState, KnowledgeActs>({
  id: 'knowledge', name: '知识', block: 'knowledge', label: '要看的、全部、标准',
  halves: ({ state: { page } }) => [{ id: 'todo', name: '要看的', hasDot: Boolean(page.value && (page.value.proposals.length > 0 || page.value.ideas.length > 0)) }, { id: 'all', name: '全部' }, { id: 'standard', name: '标准' }],
  initial: initialKnowledge, kept: KEPT,
  createActs: createKnowledgeActs,
  read: ({ acts }, half) => acts.readShown(half),
  readTodo: ({ acts }) => acts.readTodo(),
  hear: ({ acts }, change) => acts.hear(change),
  rows: knowledgeRows,
  Tools: ({ own: { state, acts } }) => html`
    <button class="btn sm" onClick=${acts.beginWriting}>记一条</button>
    <button class="btn sm ghost" onClick=${() => acts.open('night')}>${state.page.value?.night.now ? '正在整理…' : '每晚整理'}</button>`,
  Head: ({ own: { state, acts }, half }) => half === 'all' && html`<div class="row gap6 mt8"><${SearchBox} name="搜知识" hint="搜什么时候、怎么做" words=${state.find} isSearching=${false} onType=${acts.find} onEnter=${() => {}} /></div>`,
  Body: ({ app, own, half }) => (half === 'all' ? html`<${AllEntries} app=${app} own=${own} />` : half === 'standard' ? html`<${Standard} app=${app} own=${own} />` : html`<${ToLook} app=${app} own=${own} />`),
  Beside({ app, own, beside: { kind, id } }) {
    if (kind === 'entry') return html`<${EntryBeside} key=${id} app=${app} own=${own} id=${Number(id)} />`
    if (kind === 'run') return html`<${LogBeside} key=${id} app=${app} own=${own} id=${Number(id)} />`
    if (kind === 'versions') return html`<${VersionsBeside} app=${app} own=${own} />`
    return kind === 'standards' ? html`<${StandardHistory} app=${app} own=${own} />` : html`<${NightBeside} app=${app} own=${own} />`
  },
  OnSession: ({ app, own, rec }) => html`<${UsedHere} key=${rec.key} app=${app} own=${own} rec=${rec} />`,
  OnSharing: ReadAtNight,
  sessionEntries
})
