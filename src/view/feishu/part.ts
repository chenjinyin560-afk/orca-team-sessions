/** What each of the two parts of the page 飞书 gives: 飞书项目 (project.ts) and the bots (bots.ts). All of it is as shell/page.ts says it of a page. */
import type { App } from '../acts'
import type { Child } from '../lib/preact-htm.mjs'
import type { Beside, Needs, Own, PageChange } from '../shell/page'
import type { Row, Tail } from '../shell/todo'

type Drawn<S, A, More = object> = (given: { app: App; own: Own<S, A> } & More) => Child

export type FeishuPart<S extends object, A> = {
  initial: S
  createActs(needs: Needs<S>): A
  /** Reads what is on screen: its list, or what the card on 账号 says of it (account.ts). */
  read?(own: Own<S, A>, where: 'list' | 'account'): unknown
  readTodo?(own: Own<S, A>): unknown
  hear?(own: Own<S, A>, change: PageChange): void
  /** Its login is missing or has ended: a dot on 账号, and on 飞书. */
  needsLogin?(own: Own<S, A>): boolean
  rows?(own: Own<S, A>, app: App): Row[]
  tails?(own: Own<S, A>, app: App): Tail[]
  /** It has the place of the switch now, as an iteration that was opened has it with its way back. */
  coversSwitch?(own: Own<S, A>): boolean
  Tools?: Drawn<S, A>
  Head?: Drawn<S, A>
  List: Drawn<S, A>
  /** The kinds of what it opens beside the lists, and of its dialogs. */
  kinds?: string[]
  Beside?: Drawn<S, A, { beside: Beside }>
  Dialog?: Drawn<S, A, { kind: string; about: unknown }>
}
