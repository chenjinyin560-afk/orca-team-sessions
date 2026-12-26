/** What each of the two parts of the page 飞书 gives: 飞书项目 (project.ts) and the bots (bots.ts). All of it is as shell/page.ts says it of a page. */
import type { App } from '../acts'
import type { Child } from '../lib/preact-htm.mjs'
import type { Beside, Needs, Own, PageChange } from '../shell/page'
import type { Row } from '../shell/todo'

type Drawn<S, A, More = object> = (given: { app: App; own: Own<S, A> } & More) => Child

export type FeishuPart<S extends object, A> = {
  initial: S
  createActs(needs: Needs<S>): A
  /** Reads what is on screen: its list, or what 账号 in the settings says of it (account.ts). `isAsked`: see shell/page.ts. */
  read?(own: Own<S, A>, where: 'list' | 'account', isAsked: boolean): unknown
  readTodo?(own: Own<S, A>): unknown
  hear?(own: Own<S, A>, change: PageChange): void
  /** Its login is missing or has ended: a dot on the way to the settings, where 账号 is. */
  needsLogin?(own: Own<S, A>): boolean
  rows?(own: Own<S, A>, app: App): Row[]
  Tools?: Drawn<S, A>
  Head?: Drawn<S, A>
  List: Drawn<S, A>
  /** The kinds of what it opens beside the lists, and of its dialogs. */
  kinds?: string[]
  Beside?: Drawn<S, A, { beside: Beside }>
  Dialog?: Drawn<S, A, { kind: string; about: unknown }>
}
