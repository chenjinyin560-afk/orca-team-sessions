/** On the page of a session: the group in Feishu where it answers, for all who read it. Which session answers in a group is chosen where the group is. */
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import type { Rec } from '../../logic/records'
import type { BotsState } from './state'

export function AnswersIn({ app, rec }: { app: App; rec: Rec }) {
  const { state, acts } = app
  // Of the page 飞书, this is the part of the bots: see `initial` in ../index.ts.
  const groups = (state.pageStates.feishu as { bots?: BotsState } | undefined)?.bots?.todo.groups ?? []
  const show = (bot: string) => acts.openBeside({ page: 'feishu', kind: 'bot', id: bot })
  const now = rec.id ? groups.find(({ by }) => by?.key === rec.id) : rec.own ? groups.find(({ by }) => by?.isMine && by.here === rec.own!.id) : undefined
  return now ? html`<div class="mt4"><button class="chip" title=${`群里 @${now.bot.name}，由它来答`} onClick=${() => show(now.bot.id)}>接着 ${now.name || '一个飞书群'}</button></div>` : null
}
