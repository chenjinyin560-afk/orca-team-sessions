/** On the page of a session: the group in Feishu where it answers, for all who read it; and for its owner, a way to have it answer in one. */
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import type { Rec } from '../../logic/records'
import { MenuButton } from '../project/parts'
import { brief } from './parts'
import type { BotsState } from './state'

export function AnswersIn({ app, rec }: { app: App; rec: Rec }) {
  const { state, acts } = app
  // Of the page 飞书, this is the part of the bots: see `initial` in ../index.ts.
  const groups = (state.pageStates.feishu as { bots?: BotsState } | undefined)?.bots?.todo.groups ?? []
  const show = (bot: string) => acts.openBeside({ page: 'feishu', kind: 'bot', id: bot })
  const now = rec.id ? groups.find(({ by }) => by?.key === rec.id) : undefined
  if (now) return html`<div class="mt4"><button class="chip" title=${`群里 @${now.bot.name}，由它来答`} onClick=${() => show(now.bot.id)}>接着 ${now.name || '一个飞书群'}</button></div>`
  const key = rec.id ?? rec.own?.id
  if (!rec.mine || !key || groups.length === 0) return null
  const items = () => groups.toSorted((one, other) => Number(Boolean(one.by)) - Number(Boolean(other.by))).map(({ id, name, bot, by, may }) => ({
    label: `接到 ${name}`, more: by ? `现在是${by.isMine ? '' : ` ${by.owner} 的`}「${brief(by.title, 10)}」` : '', why: may ? undefined : `${by?.owner} 的会话在答这个群`,
    act() {
      show(bot.id)
      acts.openPageDialog('feishu', 'botTie', { bot: bot.id, place: id, choice: { session: key } })
    }
  }))
  return html`<div class="mt4"><${MenuButton} label="接到飞书群" look="chip" side="left" items=${items}>接到飞书群<//></div>`
}
