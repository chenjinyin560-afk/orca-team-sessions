/** What the panel knows of the bots: what was read, and what this person has open there. */
import type { AllBots, Asked, Bot, BotTodo, Choices, OwnOrcaBots } from '../../../feishu/bot/protocol'
import { unread, type Read } from '../../store'

/** What was done last to a bot, as it stands over its page. `undo`: with what it can be taken back. */
export type JustDone = { bot: string; words: string; undo?: string }

export type BotsState = {
  all: Read<AllBots>
  /** The Bots that Orca itself has: read when the list is opened, as only Orca's command knows them. */
  orcaBots: Read<OwnOrcaBots>
  /** What of it waits for this person: read whatever is on screen. */
  todo: BotTodo
  /** The bot that is open beside the list. */
  open: { id: string; bot: Read<Bot> } | null
  /** Who can answer somewhere, for this person to choose from. */
  choices: Read<Choices>
  /** The row that is unfolded on the page of a bot, by the id of its place, and whether 细调 is unfolded in it. */
  row: string
  isFine: boolean
  /** What somebody outside the team asked in their private chat, while its row is unfolded: that is in no session. */
  asked: { place: string; read: Read<Asked[]> } | null
  justDone: JustDone | null
  /** The bots for which this person does not want to agree now: their squares do not come by themselves. */
  declined: string[]
  /** What was pressed and is not over yet, by a name of its own. */
  doing: string[]
}

export const initial: BotsState = { all: unread(), orcaBots: unread(), todo: { asking: [], wrong: [], groups: [] }, open: null, choices: unread(), row: '', isFine: false, asked: null, justDone: null, declined: [], doing: [] }
