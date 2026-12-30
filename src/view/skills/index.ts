/** 技能: the skills and the MCP servers that are on this computer, and those that the team shares. What this describes, shell/page.ts says. */
import type { First } from '../first-steps/steps'
import { html } from '../lib/preact-htm.mjs'
import { definePage, type Own } from '../shell/page'
import { createActs, type SkillsActs } from './acts'
import { Install, Many, Update } from './dialogs'
import { Body, Head, Tools } from './lists'
import { menuOf } from './menus'
import { BesideThis } from './one'
import { AddServer, LostKeys, UpdateServer } from './server-dialogs'
import { Cards, OtherAddress, Share } from './share'
import { initial, isAdminIn, KINDS, localOf, waitingOf, type SkillsState } from './state'
import { TakeOff } from './team-dialogs'

type Mine = Own<SkillsState, SkillsActs>
const DIALOGS = { share: Share, cards: Cards, address: OtherAddress, install: Install, many: Many, update: Update, takeOff: TakeOff, addServer: AddServer, updateServer: UpdateServer, lostKeys: LostKeys }

/** For somebody who is new: with what the team provides itself their agents know how the team does things, and understand what they are asked in plain words. */
function first({ state, acts }: Mine): First | null {
  const all = state.skills.value?.team.filter(({ isTeams }) => isTeams) ?? []
  if (all.length === 0) return null
  const missing = all.filter(({ here }) => here === 'no')
  return { id: 'skills', title: '让你的 AI 会办团队的事', about: `装上${missing.map(({ title }) => `“${title}”`).join('、')}，以后直接跟 AI 说话就行。`, name: '装上', act: () => void acts.installMany(missing.map(({ id }) => id)), isDone: missing.length === 0 }
}

/** Somebody waits for an administrator to look: nobody else tells them. */
const isWaitedFor = (state: SkillsState) => isAdminIn(state) && KINDS.some((kind) => waitingOf(state, kind).length > 0)

export const skills = definePage<SkillsState, SkillsActs>({
  id: 'skills', name: '技能', block: 'skills', label: '本机、团队还是管理', isAcross: true,
  halves: ({ state }) => [{ id: 'local', name: '本机' }, { id: 'team', name: '团队' }, ...(isAdminIn(state) ? [{ id: 'admin', name: '管理', count: KINDS.reduce((sum, kind) => sum + waitingOf(state, kind).length, 0) }] : [])],
  initial, kept: ['filter'],
  createActs,
  read: ({ acts }) => acts.read(),
  readTodo: ({ acts }) => acts.read(),
  hear: ({ acts }) => acts.heard(),
  hasDot: ({ state }) => isWaitedFor(state) || KINDS.some((kind) => localOf(state, kind).some((one) => one.state === 'update')),
  first, menu: menuOf, Tools, Head, Body, Beside: BesideThis,
  Dialog: ({ app, own, kind, about }) => {
    const Shown = DIALOGS[kind as keyof typeof DIALOGS]
    // Of one that comes right after another nothing is left of what was filled in there.
    return Shown ? html`<${Shown} key=${`${kind} ${(about as { id?: string } | undefined)?.id ?? ''}`} app=${app} own=${own} about=${about} />` : null
  }
})
