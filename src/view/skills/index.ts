/** 技能: the skills and the MCP servers that are on this computer, and those that the team shares. What this describes, shell/page.ts says. */
import type { How, Kind } from '../../skills/protocol'
import type { App } from '../acts'
import type { First } from '../first-steps/steps'
import { html } from '../lib/preact-htm.mjs'
import { definePage, type Own } from '../shell/page'
import type { Row, RowAct } from '../shell/todo'
import { createActs, type SkillsActs } from './acts'
import { Install, Many, Share, TakeBack, TellTrouble, Update } from './dialogs'
import { Body, Head, Tools } from './lists'
import { menuOf } from './menus'
import { Beside } from './one'
import { AddServer, LostKeys, OtherAddress, UpdateServer } from './server-dialogs'
import { initial, isAdminIn, localOf, teamOf, waitingOf, type SkillsState } from './state'
import { GiveBack, GoBack, SetNeeded, WantedByAll } from './team-dialogs'
import { TellGroup } from './tell-group'
import { suggestedIn, wordFor, wordIn } from './words'

const KINDS: Kind[] = ['skill', 'mcp']

const DIALOGS = {
  share: Share, install: Install, many: Many, update: Update, takeBack: TakeBack, trouble: TellTrouble, addServer: AddServer, updateServer: UpdateServer, address: OtherAddress, lostKeys: LostKeys,
  giveBack: GiveBack, goBack: GoBack, needed: SetNeeded, wanted: WantedByAll, tellGroup: TellGroup
}

/** For 待办: what somebody waits for comes first; that there is a newer version is only told. */
function rows(own: Own<SkillsState, SkillsActs>, app: App): Row[] {
  return [...decisions(own, app), ...answers(own, app), ...wanted(own, app), ...ofEach(own, app), ...news(own, app)]
}

const goTo = ({ acts }: Own<SkillsState, SkillsActs>, app: App, kind: Kind | 'suggestion', side: 'local' | 'team', id: string, half: Kind = kind === 'mcp' ? 'mcp' : 'skill') => () => {
  app.acts.showPage('skills', half === 'mcp' ? 'mcp' : 'skills')
  acts.show(side)
  app.acts.openBeside({ page: 'skills', kind: `${kind} ${side}`, id })
}

/** For somebody who is new: with these their agents know how the team does things, and understand what they are asked in plain words. */
function first({ state, acts }: Own<SkillsState, SkillsActs>): First | null {
  const view = state.skills.value
  if (!view) return null
  const names = view.wanted.filter(({ isFirst }) => isFirst).map(({ title }) => title)
  const has = view.team.some(({ isTeams, here }) => isTeams && here !== 'no')
  if (names.length === 0 && !has) return null
  return { id: 'skills', title: '让你的 AI 会办团队的事', about: `装上${names.map((name) => `“${name}”`).join('、')}，以后直接跟 AI 说话就行。`, name: '装上', act: () => void acts.agree(), isDone: names.length === 0 }
}

/** For administrators: what somebody wants in the team, and what does not work for somebody. */
function decisions(own: Own<SkillsState, SkillsActs>, app: App): Row[] {
  if (!isAdminIn(own.state)) return []
  return KINDS.flatMap((kind) => waitingOf(own.state, kind)).map((one): Row => {
    const open = goTo(own, app, 'suggestion', 'team', one.id, one.kind)
    return {
      id: `skills suggestion ${one.id}`, urgency: 'asked', ...(one.by && { who: one.by }), at: one.at, quote: `“${one.why}”`, acts: [{ name: '看一眼', isMain: true, act: open }], open,
      text: one.by ? `提了${suggestedIn(one)} ${one.title}` : `${one.isTeams ? `“${one.title}”有新的一版` : `整理会话时提了一个技能 ${one.title}`}，等你发布`
    }
  })
}

/** For whoever suggested something: that it came back, and why. */
function answers(own: Own<SkillsState, SkillsActs>, app: App): Row[] {
  const { state, acts } = own
  return [...state.skills.value?.own ?? [], ...state.servers.value?.own ?? []].filter((one) => one.state === 'returned').map((one): Row => {
    const local = localOf(state, one.kind).find(({ suggestion }) => suggestion === one.id)
    return {
      id: `skills returned ${one.id}`, urgency: 'returned', at: one.at, text: `${one.decider ?? '管理员'} 没有发布你提的${wordIn(one.kind)} ${one.title}`, quote: `“${one.said}”`,
      acts: [...(local ? [{ name: '去改', isMain: true, act: () => void acts.useNow({ kind: one.kind, key: local.key }, one) }] : []), { name: '知道了', act: () => void acts.takeBackSuggestion(one.id, true) }] as Row['acts'],
      ...(local && { open: goTo(own, app, one.kind, 'local', local.key) })
    }
  })
}

/** What everybody is to have: the first time all of it in one line, and later what this person has to look at. */
function wanted(own: Own<SkillsState, SkillsActs>, app: App): Row[] {
  const { state, acts } = own
  const all = state.skills.value?.wanted ?? []
  const first = all.filter(({ isFirst }) => isFirst)
  const look = (): void => app.acts.openPageDialog('skills', 'wanted')
  return [
    ...(first.length === 0 ? [] : [{
      id: `skills wanted ${first.map(({ id }) => id).join(' ')}`, urgency: 'other' as const, text: `团队有 ${first.length} 个要大家都有的：${first.map(({ title }) => title).join('、')}`, quote: '装给你所有的 AI，出了新版自动换',
      acts: [{ name: '装上', isMain: true, isBusy: Boolean(state.doing.wanted), act: () => void acts.agree() }, { name: '看写了什么', act: look }] as [RowAct, RowAct], open: look
    }]),
    ...all.filter((one) => !one.isFirst && one.why).map((one): Row => {
      const kind = one.kind === 'mcp' ? (one.isUpdate ? 'updateServer' : 'addServer') : one.isUpdate ? 'update' : 'install'
      const how: How = { agents: 'all', where: 'everywhere', computers: one.computers }
      const open = () => app.acts.openPageDialog('skills', kind, { id: one.id, how })
      return { id: `skills wanted ${one.id} ${one.isUpdate}`, urgency: 'other', text: `团队要大家都有的 ${one.title}${one.isUpdate ? ' 有新版' : ''}，要你看一眼`, quote: one.why, acts: [{ name: '看一眼', isMain: true, act: open }], open }
    })
  ]
}

function ofEach(own: Own<SkillsState, SkillsActs>, app: App): Row[] {
  const { state, acts } = own
  return KINDS.flatMap((kind) => {
    const team = teamOf(state, kind)
    return [
      ...team.flatMap((one) => (one.troubles ?? []).map((trouble): Row => ({
        id: `skills trouble ${trouble.id}`, urgency: 'returned', who: { id: trouble.userId, name: trouble.by }, at: trouble.at, text: `用${wordIn(kind)} ${one.title}，不好用`, quote: `“${trouble.text}”`,
        acts: [
          { name: '去改', isMain: true, act: () => void acts.useNow({ kind, id: one.id }, one) },
          ...(isAdminIn(state) ? [{ name: '看它', act: goTo(own, app, kind, 'team', one.id) }] : [])
        ] as Row['acts'],
        open: goTo(own, app, kind, 'team', one.id)
      }))),
      ...localOf(state, kind).filter(({ state: at }) => at === 'taken').map((one): Row => ({
        id: `skills taken ${one.id}`, urgency: 'update', isNews: true, ...(one.by && { who: one.by }), text: `收回了${wordIn(kind)} ${one.name}：${one.why}。开着的对话可能用过它，请关掉重开`, acts: [], known: () => acts.known(one.id!)
      })),
      // What everybody is to have goes to its new version by itself, or has a line of its own.
      ...localOf(state, kind).filter(({ state: at, id }) => at === 'update' && !team.some((one) => one.id === id && one.needed)).map((one): Row => {
        const shared = team.find(({ id }) => id === one.id)
        return {
          id: `skills update ${one.id} ${shared?.version ?? ''}`, urgency: 'update', ...(shared && { at: shared.at }), text: `${wordFor(kind)} ${one.name} 有新版${shared?.note ? `：${shared.note}` : ''}`, acts: [], open: goTo(own, app, kind, 'local', one.key)
        }
      })
    ]
  })
}

/** What the server kept until it was read, and what was done here by itself. */
function news({ state, acts }: Own<SkillsState, SkillsActs>, app: App): Row[] {
  return [
    ...app.acts.inboxOf('skills').filter(({ kind }) => kind === 'installed' || kind === 'published').map((item): Row => ({
      id: `skills news ${item.id}`, urgency: 'result', isNews: true, ...(item.by && { who: item.by }), at: item.at, text: item.text, acts: [], known: () => app.acts.putAway([item])
    })),
    ...(state.skills.value?.news ?? []).map((one): Row => ({ id: `skills ${one.id}`, urgency: 'update', isNews: true, at: one.at, text: one.text, acts: [], known: () => acts.known(one.id) }))
  ]
}

export const skills = definePage<SkillsState, SkillsActs>({
  id: 'skills', name: '技能', block: 'skills', label: '技能还是 MCP',
  halves: () => [{ id: 'skills', name: '技能' }, { id: 'mcp', name: wordFor('mcp') }],
  initial, kept: ['side', 'folded', 'group'],
  createActs,
  read: ({ acts }, half) => acts.read(half),
  readTodo: ({ acts }) => Promise.all([acts.readSkills(), acts.readServers()]),
  hear: ({ acts }) => acts.heard(),
  hasDot: ({ state }) => [...localOf(state, 'skill'), ...localOf(state, 'mcp')].some((one) => one.state === 'update'),
  rows, first, menu: menuOf, Tools, Head, Body, Beside,
  Dialog: ({ app, own, kind, about }) => {
    const Shown = DIALOGS[kind as keyof typeof DIALOGS]
    return Shown ? html`<${Shown} app=${app} own=${own} about=${about} />` : null
  }
})
