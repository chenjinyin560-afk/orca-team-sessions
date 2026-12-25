/** 飞书: 消息 is what is asked and answered in the groups of the bots, 机器人 is the bots themselves (both bots.ts), 项目 is all of 飞书项目 (project.ts), and 账号 is one page for them all (account.ts). */
import type { App } from '../acts'
import { html, type Child } from '../lib/preact-htm.mjs'
import { definePage, needsOf, type Own, type PageChange } from '../shell/page'
import { AccountPage, LeaveDialog } from './account'
import { bots, messages } from './bots'
import type { FeishuPart } from './part'
import { project } from './project'

const initial = { project: project.initial, bots: bots.initial }
type State = typeof initial
type Acts = { project: ReturnType<typeof project.createActs>; bots: ReturnType<typeof bots.createActs> }

/** One of the parts together with what is its own, so that the page can use both alike. */
const bound = <S extends object, A>(part: FeishuPart<S, A>, own: Own<S, A>) => ({
  needsLogin: () => part.needsLogin?.(own) ?? false,
  read: (where: 'list' | 'account', isAsked: boolean) => part.read?.(own, where, isAsked),
  readTodo: () => part.readTodo?.(own),
  hear: (change: PageChange) => part.hear?.(own, change),
  rows: (app: App) => part.rows?.(own, app) ?? [],
  unopened: (app: App) => part.unopened?.(own, app) ?? null,
  opens: (kind: string) => part.kinds?.includes(kind) ?? false,
  draw(what: 'Tools' | 'Head' | 'List' | 'Beside' | 'Dialog', app: App, more: object = {}): Child {
    const Part: unknown = part[what]
    return Part ? html`<${Part} app=${app} own=${own} ...${more} />` : null
  }
})

const ownOf = ({ state, acts }: Own<State, Acts>) => ({ project: { state: state.project, acts: acts.project }, bots: { state: state.bots, acts: acts.bots } })
/** `half`: the one of the page that it fills. A server from before 消息 cannot say what is in it. */
const partsOf = (own: Own<State, Acts>) => [
  ...(own.state.bots.all.value && !own.state.bots.all.value.chats ? [] : [{ half: 'messages', name: '消息', ...bound(messages, ownOf(own).bots) }]),
  { half: 'bots', name: '机器人', ...bound(bots, ownOf(own).bots) }, { half: 'iterations', name: '项目', ...bound(project, ownOf(own).project) }
]
/** None on 账号. */
const partOn = (own: Own<State, Acts>, half: string) => partsOf(own).find((part) => part.half === half)

export const feishu = definePage<State, Acts>({
  id: 'feishu', name: '飞书', block: 'feishu', label: '飞书的哪一块', isAcross: true,
  unchosen: (half) => ({ messages: '选一个群', bots: '选一个机器人', account: '' }[half] ?? '选一张缺陷'),
  halfOf: (kind) => (messages.kinds!.includes(kind) ? 'messages' : bots.kinds!.includes(kind) ? 'bots' : 'iterations'),
  halves(own) {
    const parts = partsOf(own)
    return [...parts.map(({ half, name }) => ({ id: half, name })), { id: 'account', name: '账号', hasDot: parts.some((part) => part.needsLogin()) }]
  },
  initial,
  createActs: (needs) => ({ project: project.createActs(needsOf(needs, 'project')), bots: bots.createActs(needsOf(needs, 'bots')) }),
  read(own, half, isAsked) {
    const part = partOn(own, half)
    return part ? part.read('list', isAsked) : Promise.all(partsOf(own).filter((one) => one.half !== 'messages').map((one) => one.read('account', isAsked)))
  },
  readTodo: (own) => Promise.all(partsOf(own).map((part) => part.readTodo())),
  hear: (own, change) => partsOf(own).forEach((part) => part.hear(change)),
  hasDot: (own) => partsOf(own).some((part) => part.needsLogin()),
  rows: (own, app) => partsOf(own).flatMap((part) => part.rows(app)),
  first({ state: { project: { account } } }, app) {
    const { is } = account.value ?? {}
    if (!is || is === 'unreachable') return null
    return { id: 'feishu', title: '连上飞书', about: '看分给你的缺陷，改状态、写评论，不用切到浏览器。', name: '去登录', act: () => app.acts.showPage('feishu', 'account'), isDone: is === 'in' }
  },
  Tools: ({ app, own, half }) => partOn(own, half)?.draw('Tools', app),
  Head: ({ app, own, half }) => partOn(own, half)?.draw('Head', app),
  Body: ({ app, own, half }) => partOn(own, half)?.draw('List', app) ?? html`<div class="feishu-account"><${AccountPage} app=${app} ...${ownOf(own)} /></div>`,
  unopened: (own, app, half) => partOn(own, half)?.unopened(app) ?? null,
  Beside: ({ app, own, beside }) => partsOf(own).find((part) => part.opens(beside.kind))?.draw('Beside', app, { beside }),
  Dialog: ({ app, own, kind, about }) => (kind === 'leave' ? html`<${LeaveDialog} app=${app} ...${ownOf(own)} />` : partsOf(own).find((part) => part.opens(kind))?.draw('Dialog', app, { kind, about }))
})
