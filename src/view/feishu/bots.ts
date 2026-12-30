/**
 * The bots on the page 飞书: what is asked in their groups on 消息, the bots themselves on 机器人, and the login that lets a bot
 * know who somebody is on 账号 in the settings. How the parts of the page come together, index.ts says; what each screen is, stands in bot/.
 */
import { html } from '../lib/preact-htm.mjs'
import { createBotActs, DIALOGS, KINDS, type BotActs, type BotDialog } from './bot/acts'
import { BotBeside } from './bot/bot'
import { ChatBeside } from './bot/chat'
import { ChatList, ChatTools } from './bot/chats'
import { RemoveDialog, SecretDialog } from './bot/dialogs'
import { BotList, BotTools } from './bot/list'
import { LookDialog } from './bot/look'
import { isReady } from './bot/parts'
import { PlaceBeside } from './bot/place'
import { botRows } from './bot/rows'
import { initial, type BotsState } from './bot/state'
import type { FeishuPart } from './part'

export const bots: FeishuPart<BotsState, BotActs> = {
  initial,
  createActs: createBotActs,
  read: ({ acts }, where) => (where === 'list' ? acts.readList() : acts.readAll()),
  readTodo: ({ acts }) => acts.readTodo(),
  hear: ({ acts }, { about }) => acts.hear(about),
  needsLogin: ({ state }) => state.all.value?.bots.some((bot) => isReady(bot) && !bot.knowsMe) ?? false,
  rows: ({ acts }, app) => botRows(acts, app),
  Tools: ({ own: { state, acts } }) => html`<${BotTools} state=${state} acts=${acts} />`,
  List: ({ app, own: { state, acts } }) => html`<${BotList} app=${app} state=${state} acts=${acts} />`,
  kinds: [KINDS.bot, KINDS.place, ...DIALOGS],
  Beside({ app, own: { state, acts }, beside: { kind, id } }) {
    const Open: unknown = kind === KINDS.place ? PlaceBeside : BotBeside
    return html`<${Open} key=${id} app=${app} state=${state} acts=${acts} id=${id} />`
  },
  Dialog({ own: { state, acts }, kind, about }) {
    const dialog = { kind, about } as BotDialog
    if (dialog.kind === 'botLook') return html`<${LookDialog} state=${state} acts=${acts} about=${dialog.about} />`
    if (dialog.kind === 'botSecret') return html`<${SecretDialog} state=${state} acts=${acts} isNew=${dialog.about.isNew} />`
    return html`<${RemoveDialog} state=${state} acts=${acts} />`
  }
}

/** The same bots, by what is said with them. What it knows and does is theirs: only the lists are its own. */
export const messages: FeishuPart<BotsState, BotActs> = {
  initial,
  createActs: createBotActs,
  read: ({ acts }) => acts.readList(),
  Tools: ({ own: { state, acts } }) => html`<${ChatTools} state=${state} acts=${acts} />`,
  List: ({ app, own: { state, acts } }) => html`<${ChatList} app=${app} state=${state} acts=${acts} />`,
  kinds: [KINDS.chat],
  Beside: ({ app, own: { state, acts }, beside: { id } }) => html`<${ChatBeside} key=${id} app=${app} state=${state} acts=${acts} id=${id} />`
}
