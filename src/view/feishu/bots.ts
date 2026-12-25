/**
 * The bots on the page 飞书: their list on 机器人, what is open beside it, and the login that lets a bot know who somebody is
 * on 账号. How the two parts of the page come together, index.ts says; what each screen is, stands in bot/.
 */
import { html } from '../lib/preact-htm.mjs'
import { createBotActs, DIALOGS, type BotActs, type BotDialog } from './bot/acts'
import { BeginDialog } from './bot/begin-in'
import { BotBeside } from './bot/bot'
import { AnswerDialog, RemoveDialog, SecretDialog } from './bot/dialogs'
import { BotList } from './bot/list'
import { isReady } from './bot/parts'
import { botRows } from './bot/rows'
import { initial, type BotsState } from './bot/state'
import { TieDialog } from './bot/tie'
import type { FeishuPart } from './part'

export const bots: FeishuPart<BotsState, BotActs> = {
  initial,
  createActs: createBotActs,
  read: ({ acts }) => Promise.all([acts.readAnew(), acts.readOrcaBots()]),
  readTodo: ({ acts }) => acts.readTodo(),
  hear: ({ acts }, { about }) => acts.hear(about),
  needsLogin: ({ state }) => state.all.value?.bots.some((bot) => isReady(bot) && !bot.knowsMe) ?? false,
  rows: ({ state, acts }, app) => botRows(state, acts, app),
  List: ({ app, own: { state, acts } }) => html`<${BotList} app=${app} state=${state} acts=${acts} />`,
  kinds: ['bot', ...DIALOGS],
  Beside: ({ app, own: { state, acts }, beside }) => html`<${BotBeside} key=${beside.id} app=${app} state=${state} acts=${acts} id=${beside.id} />`,
  Dialog({ app, own: { state, acts }, kind, about }) {
    const dialog = { kind, about } as BotDialog
    if (dialog.kind === 'botTie') return html`<${TieDialog} app=${app} state=${state} acts=${acts} about=${dialog.about} />`
    if (dialog.kind === 'botBegin') return html`<${BeginDialog} state=${state} acts=${acts} about=${dialog.about} />`
    if (dialog.kind === 'botSecret') return html`<${SecretDialog} state=${state} acts=${acts} isNew=${dialog.about.isNew} />`
    if (dialog.kind === 'botRemove') return html`<${RemoveDialog} state=${state} acts=${acts} />`
    return html`<${AnswerDialog} state=${state} acts=${acts} about=${dialog.about} />`
  }
}
