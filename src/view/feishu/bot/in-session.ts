/** On the page of a session: the groups in Feishu where it answers. Which session answers in a group is chosen where the group is. */
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import type { Rec } from '../../logic/records'
import { KINDS } from './acts'
import type { BotsState } from './state'

export function AnswersIn({ app, rec }: { app: App; rec: Rec }) {
  const { state, acts } = app
  // Of the page 飞书, this is the part of the bots: see `initial` in ../index.ts.
  const groups = (state.pageStates.feishu as { bots?: BotsState } | undefined)?.bots?.todo.groups ?? []
  const its = groups.filter(({ by }) => by && ((rec.id && by.key === rec.id) || (rec.own && by.isMine && by.here === rec.own.id)))
  if (its.length === 0) return null
  const [{ bot, name, id }] = its
  const show = () => acts.openBeside({ page: 'feishu', ...(its.length > 1 ? { kind: KINDS.bot, id: bot.id } : { kind: KINDS.place, id }) })
  // With whom it is shared is something else: it goes on there when that has ended.
  return html`<div class="mt4"><button class="chip" title=${`群里 @${bot.name}，由它来答。和共享给谁没有关系`} onClick=${show}>在飞书的「${name || '一个群'}」${its.length > 1 ? `等 ${its.length} 个群` : ''}里答</button></div>`
}
