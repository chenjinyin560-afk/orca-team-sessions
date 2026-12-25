/** What goes between the panel and the worker about the bots. What each thing means at the server, `server/feishu/bot/records.mjs` says. */
import type { Agent, Answer, Person, SessionState, WorkspaceChoice } from '../../protocol'

export type { WorkspaceChoice }

export type Reply = 'thread' | 'quote'
export type Style = 'plain' | 'steps' | 'stream'
export type Color = 'blue' | 'green' | 'orange' | 'purple' | 'grey'
/** How it is kept that somebody's agent only answers: it has no other tools, its system lets it write nothing, or it is only asked. */
export type OnlyAnswers = 'tools' | 'sandbox' | 'asked'

/**
 * Who answers somewhere: a session, somebody's Orca Bot, or a session that is begun with the first question. `isAway`: its
 * computer is not connected. `isHidden`: this person may not open that session, and is not told which one it is. Only for its owner: `lets`, whom it answers without asking, by name; `isForTeam`, whether all of the team can open it; `here`, of a session that is only on their computer, by which name it is in its agent's files: its title is put in on that computer, see titles.ts.
 */
export type Answerer = {
  key: string; kind: 'session' | 'bot' | 'new'; title: string; owner: string; ownerId: string; project: string; isMine: boolean; agent: Agent; state: SessionState | null; isAway: boolean; onlyAnswers: OnlyAnswers
  lets?: string[]; isForTeam?: boolean; here?: string; isHidden?: true
}
/** One that this person can choose. `at`: when something was said in it last. `answersIn`: the group where it answers already. `isLocal`: it is on this computer only, where `here` says; it is shared only where people write into it. */
export type Choice = Answerer & { at?: number; answersIn?: { id: string; name: string } | null; isLocal?: true }
export type OrcaBot = { id: string; name: string }
/** Where a session can begin that a question from Feishu opens, and where it would now; null: nowhere. */
export type BeginIn = { workspaces: WorkspaceChoice[]; workspaceId: string | null }
/** The Bots that Orca itself has on this computer. `bots`: null where this Orca cannot say it; `why` says why. */
export type OwnOrcaBots = { bots: (OrcaBot & { isPaused: boolean })[] | null; why: string }
/** `bots`: null where this Orca cannot say which there are; `whyNoBots` says why. */
export type Choices = { sessions: Choice[]; bots: OrcaBot[] | null; whyNoBots: string }
/** Whom somebody chose. `local`: a session on this computer that is not shared, by its name in its agent's files. */
export type Who = { session: string } | { local: string } | { orcaBot: OrcaBot }

export type Look = { reply: Reply; style: Style; head: string; color: Color }
/** Where people speak with a bot. `isTold`: it is said there what changes in an iteration. `headNow`: what stands over its answers. `isExternal`: null as long as Feishu has not said it. `may`: whether this person can change it; `mayHands`: whether they can let it do something for whoever asks there, and answer everybody. `asksFirst`, `strangers`: see `Place` in records.mjs. `who`: only of a private chat; without an id, they are not in the team. */
export type Place = Look & {
  id: string; kind: 'group' | 'own'; name: string; people: number; isExternal: boolean | null; hands: boolean; asksFirst: boolean; strangers: boolean; isTold: boolean; link: string | null; may: boolean; mayHands: boolean; by: string | null
  answerer: Answerer | null; headNow: string; who?: { id: string | null; name: string; isMe: boolean }
}

export type BotState = { is: 'connecting' | 'online' | 'away' | 'stopped' | 'refused' | 'locked'; why: string }
export type Step = 'confirm' | 'refused' | 'expired' | 'check' | 'admin' | 'hello' | 'group' | 'answer'
/** What is still to be done until a bot is in use, and what it lacks. `link`: the page where somebody confirms it; `isForMore`: where they allow it what it lacks. `pressed`: who has agreed to it in Feishu, as long as whoever made it has not said whether that was them; the name is '' where Feishu does not say it. Left out while it is still being looked up. */
export type Setup = {
  step: Step | null; link?: { link: string; until: number; isForMore: boolean } | null; pressed?: { name: string } | null; lacks?: string[]; adminLink?: string; scopesLink?: string; byHand?: { what: string; link: string }[]
}
/** Why a bot does not know a member, as `people.mjs` at the server has it. Empty: it was not tried yet. */
export type WhyUnknown = '' | 'notFound' | 'notReached' | 'taken' | 'refused' | 'scope' | 'away'
/** `picture`: the one that it has in Feishu, as a page can show it. `step`: what is still to be done until it is in use; `lacking`: how many things it is not allowed to do any more. `answers`: in how many groups somebody answers; `bare`: in how many nobody does; `says`: of how many iterations it tells what changes. `may`: whether this person looks after it. `knowsMe`: it knows who they are in Feishu; `unknown`: why not, and as whom it knows that person where they are taken; `pressed`: as in `Setup`, which older servers say only there. `chatLink`: opens the private chat with it in Feishu. */
export type BotBrief = { id: string; name: string; picture: string | null; by: Person; state: BotState; step: Step | null; lacking: number; may: boolean; knowsMe: boolean; unknown: { why: WhyUnknown; by: string }; pressed?: { name: string } | null; chatLink: string | null; answers: number; bare: number; says: number }

export type How = 'no' | 'held' | 'off' | 'later' | 'line' | 'stale' | 'sending' | 'going' | 'ok' | 'ticket' | 'unsent' | 'left' | 'unsure' | 'failed'
/** One question, and what became of it. `place`: where, by its id; null once that is gone. `detail`: only for its owner, the very reason why it was not answered, and what can be done. `isMine`: it is for this person to say what becomes of it. `mayBegin`: a new session could answer it there: not where it is only to answer. */
export type Asked = {
  id: string; at: number; place: string | null; where: string; isGroup: boolean; who: { id: string | null; name: string }; words: string; how: How; why: string; detail?: string; answer: string | null
  ticket: { no: string; link: string | null } | null; wrong: { by: string; words: string; isMine: boolean } | null
  answerer: { key: string; title: string; owner: string; isMine: boolean; isSession: boolean; here?: string } | null; isMine: boolean; mayBegin: boolean
}
/** One that waits for an owner's yes. `may`: this person is the one. */
export type Waiting = Asked & { may: boolean; whom: string }
export type InBot = Asked & { bot: { id: string; name: string } }
/** A group as the page of a session needs it. `by`: who answers there; its name is '' for whoever may not know which one it is. `may`: whether this person can have another one answer. */
export type GroupBrief = { id: string; name: string; bot: { id: string; name: string }; may: boolean; by: { key: string; title: string; owner: string; isMine: boolean; here?: string } | null }
/** What waits for this person: questions of people whom they did not let in, and answers that somebody said are wrong. With it, the groups there are. */
export type BotTodo = { asking: InBot[]; wrong: InBot[]; groups: GroupBrief[] }
/** This person is to agree in Feishu that a bot knows who they are. */
export type SigningIn = { bot: string; link: string; until: number; state: 'waits' | 'refused' | 'expired' }
/** `orcaBots`: those of this person's that answer in Feishu already, by the key that they have as an answerer, and by which bot. `tellsAll`: this person wants to hear in Feishu also when a session of theirs waits for their yes that does not answer there. */
export type AllBots = BotTodo & { bots: BotBrief[]; signIn: SigningIn | null; tellsAll: boolean; orcaBots: { key: string; by: { id: string; name: string } }[] }
export type Bot = Omit<BotBrief, 'answers' | 'bare' | 'says'> & {
  isOwnApp: boolean; tellsOff: boolean; others: 'ask' | 'no' | Answerer; setup: Setup | null
  /** Where whoever looks after it looks after its app in Feishu. */
  makersLink: string | null
  groups: Place[]; people: Place[]; waiting: Waiting[]; log: Asked[]
}

/** What can be done with them. */
export type Act =
  /** `name`: what it is to be called. `picks`: an app that this person has is chosen on Feishu's page. */
  | { do: 'new'; name?: string; picks?: true }
  | { do: 'existing'; appId: string; secret: string }
  | { do: 'link' | 'remove'; bot: string }
  /** Whether it was this person who agreed to it in Feishu. */
  | { do: 'maker'; bot: string; isMe: boolean }
  | { do: 'secret'; bot: string; appId: string; secret: string }
  | { do: 'change'; bot: string; isOn?: boolean; tellsOff?: boolean; others?: string }
  | { do: 'look'; place: string } & Partial<Look & { hands: boolean; asksFirst: boolean; strangers: boolean }>
  | { do: 'likeThis' | 'untie'; place: string }
  /** `own`: this person's private chat with that bot, which has no place yet before they said something there. */
  | { do: 'tie'; place: string; who: Who; hands?: boolean; asksFirst?: boolean }
  | { do: 'tie'; own: string; who: Who }
  | { do: 'undo'; undo: string }
  /** In which workspace a session begins from now on that is opened from Feishu. Only this computer keeps it. */
  | { do: 'beginIn'; workspace: string }
  | { do: 'decide'; ask: string; how: 'always' | 'once' | 'no'; who?: Who }
  /** `isTied`: to whoever answers there by now. */
  | { do: 'again'; ask: string; who?: Who; isTied?: true }
  | { do: 'later' | 'leave' | 'wrongDone'; ask: string }
  | { do: 'answerBack'; ask: string; text: string }
  | { do: 'signIn'; bot: string }
  | { do: 'tellsAll'; isOn: boolean }
  | { do: 'stopSignIn' | 'signOut' }
/** A group that a bot of the team is in, and can say something in. `chat`: what Feishu calls it. */
export type TellGroup = { chat: string; name: string; people: number; bot: { id: string; name: string } }
/** `id`: of the bot that was made. `undo`: with what it can be taken back. */
export type Done = { id?: string; undo?: string }

declare module 'orca' {
  interface PluginRequests {
    'feishu.bot.all': { output: Answer<AllBots> }
    'feishu.bot.todo': { output: Answer<BotTodo> }
    'feishu.bot.one': { input: { id: string }; output: Answer<Bot> }
    /** What was asked and answered in one place, the newest first, each with its whole answer: as far as this person may see it. */
    'feishu.bot.asked': { input: { place: string }; output: Answer<Asked[]> }
    /** The Bots that this person has in Orca itself. */
    'feishu.bot.orcaBots': { output: Answer<OwnOrcaBots> }
    /** Takes a moment: Orca is asked for its Bots, and this computer for the sessions that are not shared. */
    'feishu.bot.choices': { output: Answer<Choices> }
    /** Whether a copy of this session can look things up in its folder, where it is; null: nobody says so. */
    'feishu.bot.reach': { input: Who; output: Answer<{ reads: boolean | null }> }
    'feishu.bot.beginIn': { output: Answer<BeginIn> }
    'feishu.bot.act': { input: Act; output: Answer<Done> }
    /** With `chat`, only that one, if there is it. */
    'feishu.bot.groups': { input: { chat?: string }; output: Answer<TellGroup[]> }
    /** Says something in a group in this person's name, at once: only for what they have seen and pressed for. The very same again within an hour is there once; `about` is part of what is the same. `isNew`: false when it stood there already, and was not said again. */
    'feishu.bot.tell': { input: { chat: string; about: string; text: string; link?: string }; output: Answer<{ isNew: boolean }> }
  }
}
