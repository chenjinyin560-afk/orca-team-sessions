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
 * computer is not connected. `isHidden`: this person may not open that session, and is not told which one it is. Only for its owner: `isForTeam`, whether all of the team can open it; `here`, of a session that is only on their computer, by which name it is in its agent's files: its title is put in on that computer, see titles.ts.
 */
export type Answerer = {
  key: string; kind: 'session' | 'bot' | 'new'; title: string; owner: string; ownerId: string; project: string; isMine: boolean; agent: Agent; state: SessionState | null; isAway: boolean; onlyAnswers: OnlyAnswers
  isForTeam?: boolean; here?: string; isHidden?: true
}
/** One that this person can choose. `at`: when something was said in it last. `answersIn`: the group where it answers already. `isLocal`: it is on this computer only, where `here` says; it is not shared by answering somewhere. */
export type Choice = Answerer & { at?: number; answersIn?: { id: string; name: string } | null; isLocal?: true }
export type OrcaBot = { id: string; name: string }
/** Where a session can begin that a question from Feishu opens, and where it would now; null: nowhere. */
export type BeginIn = { workspaces: WorkspaceChoice[]; workspaceId: string | null }
/** `bots`: null where this Orca cannot say which there are; `whyNoBots` says why. */
export type Choices = { sessions: Choice[]; bots: OrcaBot[] | null; whyNoBots: string }
/** Whom somebody chose. `local`: a session on this computer that is not shared, by its name in its agent's files. */
export type Who = { session: string } | { local: string } | { orcaBot: OrcaBot }

export type Look = { reply: Reply; style: Style; head: string; color: Color }
/** Where people speak with a bot. `canAct`: the agent may do something there, and `actAll`: for everybody in the group; an older server says neither. `mine`: as whom the bot knows this person. `follows`: nobody was chosen for just this place, and whoever answers for the bot does here. `isTold`: it is said there what changes in an iteration. `headNow`: what stands over its answers. `isExternal`: null as long as Feishu has not said it. `waitsForOk`: people of other companies are in it, and it does not answer there before its owner has said so. `may`: whether this person can change it; `mayHands`: whether they can let it do something for whoever asks there, and answer everybody. `asksFirst`, `strangers`: see `Place` in records.mjs. `who`: only of a private chat; without an id, they are not in the team. `unnamed`: who cannot have it do something there any more, as these were removed from the team and nobody could tell them from these; until that is read. */
export type Place = Look & {
  id: string; kind: 'group' | 'own'; name: string; people: number; isExternal: boolean | null; waitsForOk?: boolean; follows?: boolean; canAct?: boolean; actAll?: boolean; mine?: string | null; isTold: boolean; link: string | null; may: boolean; mayHands: boolean; by: string | null
  answerer: Answerer | null; headNow: string; who?: { id: string | null; name: string; isMe: boolean }
  unnamed?: { removed: string[]; people: Pick<InGroup, 'openId' | 'name'>[] }
}

/** Somebody in a group, as Feishu names them. `isNamed`: they may have the agent do something; nobody of another company can (`isOutside`). */
export type InGroup = { openId: string; name: string; isNamed: boolean; isOutside?: boolean }

/** A group or a private chat, as a line in a list: what of it `Place` has, too, means the same there. `last`: what was asked there last. `unseen`: how many others have asked since its owner looked there. */
export type Chat = Pick<Place, 'id' | 'kind' | 'name' | 'people' | 'isExternal' | 'waitsForOk' | 'follows' | 'canAct' | 'link' | 'isTold' | 'answerer' | 'who' | 'mine'> & { bot: string; last: { at: number; name: string; words: string; how: How } | null; unseen: number }

/** `usedUp`: what there is to say where Feishu lets the company ask no more this month: until then it can say nothing in Feishu. */
export type BotState = { is: 'connecting' | 'online' | 'away' | 'stopped' | 'refused' | 'locked'; why: string; usedUp?: string }
export type Step = 'confirm' | 'refused' | 'expired' | 'check' | 'admin' | 'hello' | 'group' | 'answer'
/** What is still to be done until a bot is in use, and what it lacks. `link`: the page where somebody confirms it; `isForMore`: where they allow it what it lacks. `pressed`: who has agreed to it in Feishu, as long as whoever made it has not said whether that was them; the name is '' where Feishu does not say it. Left out while it is still being looked up. */
export type Setup = {
  step: Step | null; link?: { link: string; until: number; isForMore: boolean } | null; pressed?: { name: string } | null; lacks?: string[]; adminLink?: string; scopesLink?: string; byHand?: { what: string; link: string }[]
}
/** Why a bot does not know a member, as `people.mjs` at the server has it. Empty: it was not tried yet. */
export type WhyUnknown = '' | 'notFound' | 'notReached' | 'taken' | 'refused' | 'scope' | 'away'
/** `picture`: the one that it has in Feishu, as a page can show it. `step`: what is still to be done until it is in use; `lacking`: how many things it is not allowed to do any more. `answers`: in how many groups somebody answers; `bare`: in how many nobody does; `says`: of how many iterations it tells what changes. `may`: whether this person looks after it. `knowsMe`: it knows who they are in Feishu; `nameInFeishu`: what they are called there, '' where that is not known; `unknown`: why not, and as whom it knows that person where they are taken; `pressed`: as in `Setup`, which older servers say only there. `chatLink`: opens the private chat with it in Feishu. `bound`: who answers for it, wherever nobody else was chosen; an older server does not know that. */
export type BotBrief = { id: string; name: string; picture: string | null; by: Person; state: BotState; step: Step | null; lacking: number; may: boolean; knowsMe: boolean; nameInFeishu?: string; unknown: { why: WhyUnknown; by: string }; pressed?: { name: string } | null; chatLink: string | null; bound?: Answerer | null; answers: number; bare: number; says: number }

export type How = 'held' | 'off' | 'line' | 'sending' | 'going' | 'ok' | 'unsent' | 'left' | 'unsure' | 'failed'
/** One question, and what became of it. `place`: where, by its id; null once that is gone. `detail`: only for its owner, the very reason why it was not answered, and what can be done. `isMine`: it is for this person to say what becomes of it. `mayBegin`: a new session could answer it there: not where it is only to answer. */
export type Asked = {
  id: string; at: number; place: string | null; where: string; isGroup: boolean; who: { id: string | null; name: string }; words: string; how: How; why: string; detail?: string; answer: string | null
  answerer: { key: string; title: string; owner: string; isMine: boolean; isSession: boolean; here?: string } | null; isMine: boolean; mayBegin: boolean
}
/** A group as the page of a session needs it. `by`: who answers there; its name is '' for whoever may not know which one it is. `may`: whether this person can have another one answer. */
export type GroupBrief = { id: string; name: string; bot: { id: string; name: string }; may: boolean; by: { key: string; title: string; owner: string; isMine: boolean; here?: string } | null }
/** The groups of their bots, read whatever is on screen: the page of a session says where it answers. */
export type BotTodo = { groups: GroupBrief[] }
/** This person is to agree in Feishu that a bot knows who they are. */
export type SigningIn = { bot: string; link: string; until: number; state: 'waits' | 'refused' | 'expired' }
/** `chats`: of all the bots; an older server does not say them. */
export type AllBots = BotTodo & { bots: BotBrief[]; chats?: Chat[]; signIn: SigningIn | null }
export type Bot = Omit<BotBrief, 'answers' | 'bare' | 'says'> & {
  isOwnApp: boolean; tellsOff: boolean; setup: Setup | null
  /** Where whoever looks after it looks after its app in Feishu. */
  makersLink: string | null
  groups: Place[]; people: Place[]; log: Asked[]
}

/** What can be done with them. */
export type Act =
  /** `name`: what it is to be called. `picks`: an app that this person has is chosen on Feishu's page. */
  | { do: 'new'; name?: string; picks?: true }
  | { do: 'existing'; appId: string; secret: string }
  | { do: 'link' | 'remove'; bot: string }
  /** Whether it was this person who agreed to it in Feishu. */
  | { do: 'maker'; bot: string; isMe: boolean }
  /** The bot takes somebody else for this person. */
  | { do: 'notMe'; bot: string }
  | { do: 'secret'; bot: string; appId: string; secret: string }
  | { do: 'change'; bot: string; isOn?: boolean; tellsOff?: boolean }
  /** From now on this one answers for the bot; or nobody does. */
  | { do: 'bind'; bot: string; who: Who }
  | { do: 'unbind'; bot: string }
  | { do: 'look'; place: string } & Partial<Look & { canAct: boolean; actAll: boolean; actor: Pick<InGroup, 'openId' | 'name' | 'isNamed'>; isUnnamedRead: boolean; outsideOk: boolean }>
  | { do: 'likeThis' | 'untie'; place: string }
  /** Its owner has read what was asked there, until that one. */
  | { do: 'seen'; place: string; until: number }
  | { do: 'tie'; place: string; who: Who; hands?: boolean }
  | { do: 'undo'; undo: string }
  /** In which workspace a session begins from now on that is opened from Feishu. Only this computer keeps it. */
  | { do: 'beginIn'; workspace: string }
  /** `isTied`: to whoever answers there by now. */
  | { do: 'again'; ask: string; who?: Who; isTied?: true }
  | { do: 'signIn'; bot: string }
  | { do: 'stopSignIn' | 'signOut' }
/** A group that a bot of the team is in, and can say something in. `chat`: what Feishu calls it. */
export type TellGroup = { chat: string; name: string; people: number; bot: { id: string; name: string } }
/** A session of this person's that answers for a bot, or somewhere in one. `sourceId`: what it is called in its agent's files on that computer. */
export type BoundSession = { sourceId: string; hostId: string; bot: { id: string; name: string } }
/** `id`: of the bot that was made. `undo`: with what it can be taken back. `isSaid`: false when the group was not told that it can ask now. */
export type Done = { id?: string; undo?: string; isSaid?: boolean }

declare module 'orca' {
  interface PluginRequests {
    'feishu.bot.all': { output: Answer<AllBots> }
    'feishu.bot.todo': { output: Answer<BotTodo> }
    /** `opens`: that page was opened, of the bot or of a place of it, by its id: Feishu is asked at once how that is now. */
    'feishu.bot.one': { input: { id: string; opens?: string }; output: Answer<Bot> }
    /** What was asked and answered in one place, the newest first, each with its whole answer: as far as this person may see it. */
    'feishu.bot.asked': { input: { place: string }; output: Answer<Asked[]> }
    /** Takes a moment: Orca is asked for its Bots, and this computer for the sessions that are not shared. */
    'feishu.bot.choices': { output: Answer<Choices> }
    /** Who is in a group, for its owner to name some of them. */
    'feishu.bot.people': { input: { place: string }; output: Answer<InGroup[]> }
    /** All of this person's, each once for each bot. */
    'feishu.bot.bound': { output: Answer<BoundSession[]> }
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
