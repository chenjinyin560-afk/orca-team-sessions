/** What the panel knows of the bots: what was read, and what this person has open there. */
import type { AllBots, Asked, BeginIn, Bot, BotTodo, Choices, InGroup } from '../../../feishu/bot/protocol'
import { unread, type Read } from '../../store'

/** What was done last to a bot, as it stands over its page. `undo`: with what it can be taken back. */
export type JustDone = { bot: string; words: string; undo?: string }

export type BotsState = {
  /** The bots, and each group and private chat with one of them. */
  all: Read<AllBots>
  /** What of it is told elsewhere: read whatever is on screen. */
  todo: BotTodo
  /** What is looked for among the chats. */
  sought: string
  /** The bot that is open beside the list, or whose group is. */
  open: { id: string; bot: Read<Bot> } | null
  /** Who can answer somewhere, for this person to choose from. */
  choices: Read<Choices>
  /** Of the session that answers in the place that is open, by its key: whether a copy of it can look things up in its folder; null as long as nobody has said so. */
  reach: { key: string; reads: boolean | null } | null
  /** Where a new session begins. */
  beginIn: Read<BeginIn>
  /** What was asked and answered in the chat that is open. */
  asked: { place: string; read: Read<Asked[]> } | null
  /** Who is in a group, while its settings are open and some of them can be named. */
  people: { place: string; read: Read<InGroup[]> } | null
  justDone: JustDone | null
  /** The bots for which this person does not want to agree now: their squares do not come by themselves. */
  declined: string[]
  /** What was pressed and is not over yet, by a name of its own. */
  doing: string[]
}

export const initial: BotsState = { all: unread(), todo: { groups: [] }, sought: '', open: null, choices: unread(), reach: null, beginIn: unread(), asked: null, people: null, justDone: null, declined: [], doing: [] }
