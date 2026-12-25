/** 飞书: 迭代 is all of 飞书项目 (project.ts), 机器人 is all of the bots (bots.ts), and 账号 is one card for both (account.ts). */
import type { App } from '../acts'
import { html, type Child } from '../lib/preact-htm.mjs'
import { definePage, needsOf, type Own, type PageChange } from '../shell/page'
import { AccountCard } from './account'
import { bots } from './bots'
import type { FeishuPart } from './part'
import { project } from './project'

const initial = { project: project.initial, bots: bots.initial }
type State = typeof initial
type Acts = { project: ReturnType<typeof project.createActs>; bots: ReturnType<typeof bots.createActs> }

/** One of the parts together with what is its own, so that the page can use both alike. */
const bound = <S extends object, A>(part: FeishuPart<S, A>, own: Own<S, A>) => ({
  coversSwitch: () => part.coversSwitch?.(own) ?? false,
  needsLogin: () => part.needsLogin?.(own) ?? false,
  read: (where: 'list' | 'account') => part.read?.(own, where),
  readTodo: () => part.readTodo?.(own),
  hear: (change: PageChange) => part.hear?.(own, change),
  rows: (app: App) => part.rows?.(own, app) ?? [],
  tails: (app: App) => part.tails?.(own, app) ?? [],
  opens: (kind: string) => part.kinds?.includes(kind) ?? false,
  draw(what: 'Tools' | 'Head' | 'List' | 'Beside' | 'Dialog', app: App, more: object = {}): Child {
    const Part: unknown = part[what]
    return Part ? html`<${Part} app=${app} own=${own} ...${more} />` : null
  }
})

/** `half`: the one of the page that it fills. */
const partsOf = ({ state, acts }: Own<State, Acts>) => [
  { half: 'iterations', name: '迭代', ...bound(project, { state: state.project, acts: acts.project }) },
  { half: 'bots', name: '机器人', ...bound(bots, { state: state.bots, acts: acts.bots }) }
]
/** None on 账号. Before anybody has pressed the switch, the one that has its place is on screen. */
const partOn = (own: Own<State, Acts>, half: string) => partsOf(own).find((part) => (half === '' ? part.coversSwitch() : part.half === half))

export const feishu = definePage<State, Acts>({
  id: 'feishu', name: '飞书', block: 'feishu', label: '飞书的哪一块', isAcross: true,
  unchosen: (half) => (half === 'bots' ? '选一个机器人' : half === 'account' ? '' : '选一个迭代或一张缺陷'),
  halves(own) {
    const parts = partsOf(own)
    if (parts.some((part) => part.coversSwitch())) return []
    return [...parts.map(({ half, name }) => ({ id: half, name })), { id: 'account', name: '账号', hasDot: parts.some((part) => part.needsLogin()) }]
  },
  initial,
  createActs: (needs) => ({ project: project.createActs(needsOf(needs, 'project')), bots: bots.createActs(needsOf(needs, 'bots')) }),
  read(own, half) {
    const part = partOn(own, half)
    return part ? part.read('list') : Promise.all(partsOf(own).map((one) => one.read('account')))
  },
  readTodo: (own) => Promise.all(partsOf(own).map((part) => part.readTodo())),
  hear: (own, change) => partsOf(own).forEach((part) => part.hear(change)),
  hasDot: (own) => partsOf(own).some((part) => part.needsLogin()),
  rows: (own, app) => partsOf(own).flatMap((part) => part.rows(app)),
  tails: (own, app) => partsOf(own).flatMap((part) => part.tails(app)),
  first({ state: { project: { account } } }, app) {
    const { is } = account.value ?? {}
    if (!is || is === 'unreachable') return null
    return { id: 'feishu', title: '连上飞书', about: '看分给你的缺陷，改状态、写评论，不用切到浏览器。', name: '去登录', act: () => app.acts.showPage('feishu', 'account'), isDone: is === 'in' }
  },
  Tools: ({ app, own, half }) => partOn(own, half)?.draw('Tools', app),
  Head: ({ app, own, half }) => partOn(own, half)?.draw('Head', app),
  Body: ({ app, own, half }) => partOn(own, half)?.draw('List', app) ?? html`<div class="mt8"><${AccountCard} app=${app} project=${{ state: own.state.project, acts: own.acts.project }} bots=${{ state: own.state.bots, acts: own.acts.bots }} /></div>`,
  Beside: ({ app, own, beside }) => partsOf(own).find((part) => part.opens(beside.kind))?.draw('Beside', app, { beside }),
  Dialog: ({ app, own, kind, about }) => partsOf(own).find((part) => part.opens(kind))?.draw('Dialog', app, { kind, about })
})
