/** What goes over the line between the page 技能 and the worker. Of a key or a password there is only ever the way in: the panel hands on what was typed, and is told no value of any. */
import type { KeysGone } from '../../host/mcp/gone-words.mjs'
import type { Handing } from '../hand-to-session'
import type { Answer, Person } from '../protocol'

export type Kind = 'skill' | 'mcp'
/**
 * How one on this computer stands towards the team. `none`: it could be shared. `shared`: it is, by this person, and
 * `changed`: it is another one here since. The next are a colleague's that was installed: `installed` as it is,
 * `update`: there is a newer version, `edited`: this person has changed it, `stopped`: it is no longer shared, `taken`:
 * it was taken from every computer when that was so, and is not there any more. `suggested`: it waits for an administrator, and `returned`: they gave it
 * back, `why` says why; in both cases as it is here now. `lacks`: a server that is of use on this computer only, as it is: `why`
 * says so, `advice` what can be done, and `fix` what the panel does about it.
 */
export type LocalState = 'none' | 'shared' | 'changed' | 'suggested' | 'returned' | 'installed' | 'update' | 'edited' | 'stopped' | 'taken' | 'lacks'
/** In which part of the list it stands: `own`, one's own; `can`, what lies in a project, and every server that is not shared yet; `shared`; `team`, a colleague's; `source`, from elsewhere. */
export type Group = 'own' | 'can' | 'shared' | 'team' | 'source'
/** What everybody has anyway, or nobody can hand on: what Orca, an agent or a plugin brings along, or an account. It stands in one small line under the list, and nothing is to be done with it. */
export type Rest = { name: string; about: string; why: string }
/** `all`: nearly every agent. `but-claude`: the same without Claude. */
export type ForAgents = 'all' | 'but-claude' | string[]

/**
 * For whom something is installed, and where: what the three questions say. `agents`: all that are there, or these.
 * `where`: for all projects; or in one workspace of Orca's, `git` says whether it is for this person alone or goes along
 * with the code; or `once`, for one session and nowhere else. `computers`: by the places they have in Orca, for all projects
 * alone, as a workspace is on one of them.
 */
export type How = { agents: 'all' | string[]; where: 'everywhere' | 'once' | { workspaceId: string; git: 'mine' | 'code' }; computers: string[] }
/** An agent that something can be installed for. `reads`: whether it has a folder of its own; what goes into the shared one, all others that read that get as well. */
export type ForAgent = { kind: string; name: string; reads: 'own' | 'shared' }
/** What there is to choose from. `last`: what was chosen last. `why`: that computer cannot be asked now. `once`: the agents that take an MCP server for one start. */
export type Choices = {
  last: How
  computers: { place: string; name: string; isReady: boolean; why?: string; agents: ForAgent[]; withServers: string[] }[]
  /** The one in front is first. */
  workspaces: { id: string; name: string; project: string; place: string; folder: string }[]
  hasOrcaList: boolean
}
/** How it went on each computer: `text` null, it is there; else why it is not. `note`: what this person has to know besides. `keys`: of an MCP server that was taken off, where its keys went from. */
export type OnComputer = { place: string; name: string; text: string | null; note?: string; keys?: KeysGone }
/** One place where something of the team was put, in few words: “全部 AI · 所有项目”. */
export type Line = { place: string; computer: string; words: string }

type Local = {
  /** The same as long as it lies where it lies. */
  key: string
  name: string
  /** As people read it, where that is another one: of what the team provides itself. */
  title?: string
  about: string
  state: LocalState
  group: Group
  /** Of one that lacks something, or is no longer shared: why. Of one from elsewhere: from where. */
  why?: string
  /** Of one that is no longer shared: which administrator decided that. */
  endedBy?: string
  advice?: string
  /** `package`: an agent is to make a package of it. `address`: this person says at which address others reach it. */
  fix?: 'package' | 'address'
  /** The projects that it lies in, if it lies nowhere else. */
  projects?: string[]
  /** For which agents and where, in few words; and of what came from the team, every place that it was put into. */
  where: string
  lines: Line[]
  /** The same as the three questions say it, for changing it; only of what came from the team. */
  how?: How
  /** What the team server calls it, once it is there. */
  id?: string
  /** With `suggested` and `returned`: what the server calls that. */
  suggestion?: string
  by?: Person
  /** With `update`: this person has changed what they have, so that it is not simply replaced. */
  isEdited?: boolean
}
export type LocalSkill = Local & {
  folders: string[]
  agents: ForAgents
  scripts: string[]
  size: number
  changedAt: number
  license: string
  needs: string
  source: string
}
export type LocalServer = Local & {
  type: 'command' | 'address'
  /** The whole command or the address, with a name in the place of each key. */
  line: string
  keys: string[]
  agents: string[]
  /** Where it is written: in Orca's list, or in files of the agents. */
  inOrca: boolean
  /** It took the place of one that this person had themselves, and that can come back. */
  hasOwn: boolean
  login: boolean
  tools: number | null
  tokens: number | null
  /** How it went the last time that somebody had it started here. */
  last?: { at: number; text: string; isGood: boolean }
}

export type FileAbout = { path: string; size: number; runs: boolean }
export type Trouble = { id: string; skillId: string; userId: string; by: string; version: number; at: number; text: string }
/** One computer that something goes off as it is no longer in the team. */
export type Taken = { userId: string; name: string; computer: string; isDone: boolean }
/** Something of the team, as its server tells of it. `mine`: it is from this person; what becomes of it, administrators decide. */
type Shared = {
  id: string
  kind: Kind
  /** There is one of each. */
  name: string
  /** As people read it: the name, but for what the team provides itself. */
  title: string
  /** The team provides it itself: no person wrote it. */
  isTeams: boolean
  /** It does not go back to an older version on its own, and in these words that is said; '' where it does. */
  whyNotBack?: string
  /** Everybody is to have it, and nobody can take it off their computer. */
  needed: boolean
  about: string
  owner: string
  ownerId: string
  ownerLeft: boolean
  mine: boolean
  state: 'shared' | 'stopped' | 'withdrawn'
  version: number
  at: number
  note: string
  fingerprint: string
  why: string
  by: string | null
  /** Which administrator published this version; null for what came with the server. */
  publisher: string | null
  changedAt: number
  users: Person[]
  /** On which computers this person has it, as they said it last; also those that are not connected now. */
  mineOn: { computer: string; name: string }[]
  /** In the last seven days. */
  uses: number
  /** For administrators, and for whoever it is from. */
  troubles?: Trouble[]
  /** For administrators: who does not have what everybody is to have. */
  lacking?: Person[]
  /** From which computers it was taken, and which are still to come. */
  taken?: Taken[]
  /** Whether it is on this computer, and how: see `LocalState`. */
  here: 'no' | 'installed' | 'update' | 'edited' | 'mine'
}
export type TeamSkill = Shared & { files: FileAbout[]; scripts: string[]; asksNothingFor: string; runsAtOnce: boolean; /** Nothing in it has to be looked at before it is on somebody's computer. */ isWords: boolean; license: string; needs: string; source: string }
export type Key = { name: string; where: 'env' | 'arg' | 'url' | 'header'; how: string; shape?: string }
export type Card = { type: 'command' | 'address'; command: string; args: string[]; url: string; keys: Key[]; given: Record<string, string>; login: boolean; inside: boolean; tools: number | null; tokens: number | null; toolNames: string[] }
/** `line`: all that it starts, or where it goes. */
export type TeamServer = Shared & { card: Card; line: string }
/**
 * What waits for an administrator, or came back from one. `by` null: no person wrote it. `against`: which
 * version of the same name there is now, 0 for none. `from`: the sessions that it was found in, as far as this person may
 * open them, of `others` altogether.
 */
export type Suggestion = {
  id: string; kind: Kind; name: string; title: string; by: Person | null; at: number; why: string; note: string; about: string; fingerprint: string; against: number
  state: 'open' | 'returned'; decider: string | null; said: string
  card?: Card; line?: string; scripts?: string[]; runsAtOnce?: boolean; asksNothingFor?: string; source?: string
  /** So many lines look like a password, and whoever suggested it said that they are examples. */
  examples?: number
  from: { id: string; title: string; owner: string; sourceId: string }[]; others: number; knowledge: string | null
}
/** All of one, with what the team has of that name now beside it. `text`: a file that is words alone can be changed before it is published. */
export type SuggestionInFull = Suggestion & { files: ShownFile[]; changes: FileChange[]; before: { version: number; owner: string; line?: string; keys?: string[] } | null }
export type Version = { version: number; at: number; note: string; by: string | null; publisher: string | null; says: string; line?: string }
/**
 * What everybody in the team is to have, and is not on all of this person's computers yet, or is there in an older version.
 * `isFirst`: this person has not yet said yes to what is for everybody; from then on what is words alone goes in by itself.
 * `why`: what has to be looked at. `computers`: by their places, and `folders`: where it would be written on each.
 */
export type Wanted = { computers: string[]; id: string; kind: Kind; name: string; title: string; about: string; isUpdate: boolean; isFirst: boolean; why: string; folders: { computer: string; folders: string[] }[] }
/** What was done by itself; it is only told. */
export type News = { id: string; text: string; at: number }

/** What was in the team and is not any more, for an administrator, who can put it back (`skills.again`). */
export type Ended = { id: string; name: string; title: string; why: string; by: string; at: number }

/** `admins`: who decides what goes into the team. */
export type SkillsView = { isAdmin: boolean; admins: Person[]; local: LocalSkill[]; rest: Rest[]; team: TeamSkill[]; ended: Ended[]; waiting: Suggestion[]; own: Suggestion[]; wanted: Wanted[]; news: News[] }
export type ServersView = { isAdmin: boolean; admins: Person[]; local: LocalServer[]; rest: Rest[]; team: TeamServer[]; ended: Ended[]; waiting: Suggestion[]; own: Suggestion[] }

/** A file as it is shown. `text` null: it is no text. `isCut`: there is more of it than is shown. */
export type ShownFile = FileAbout & { text: string | null; isCut: boolean }
export type FileChange = { path: string; how: string; runs: boolean; lines: string[]; isCut: boolean }
/** What was found before sharing: see `host/skills/check.mjs`. */
export type Finding = { kind: 'stop' | 'ask' | 'with' | 'note'; what: string; text: string; file?: string; line?: number; shown?: string; mark?: string; other?: string }
export type Checked = { key: string; name: string; findings: Finding[]; from: string }

/** What has the name already on this computer, and where it `goes`: see `Clash` in `host/skills/install.mjs`. */
export type Clash = { state: 'free' | 'same' | 'ours' | 'changed' | 'other' | 'blocked'; folders: string[]; why: string; mark: string; goes: string[] }
/**
 * All that there is to see before one is installed or takes the place of an older version. `clashes`: on which of the
 * chosen computers its name has something already; `others`: where else there is one of this name, and which of the two
 * counts then. `changes`: against what is here now, or, where it is on another computer alone, what the team had in the version there; null: there is nothing to compare it with. `notes`: what was said with each version since. `toSee`: why this
 * person has to look at it before anything is done, as something of it would run that they have not seen, or something of
 * theirs is in the way; '' where one press is enough. The worker decides that alone, for the panel and for agents. `runs`:
 * the part of it that is about what would run.
 */
export type BeforeInstalling = { toSee: string; runs: string; clashes: { place: string; name: string; clash: Clash }[]; others: { text: string }[]; files: ShownFile[]; changes: FileChange[] | null; from: number | null; notes: { version: number; note: string }[] }

/** How it went to try a server: see `host/mcp/try.mjs`. `checked`: Orca, which has its keys, got through to it; which tools it has, Orca does not say. */
export type Tried =
  | { kind: 'works'; tools: { name: string; about: string }[]; tokens: number; about: string }
  | { kind: 'missing'; program: string }
  | { kind: 'ended' | 'key' | 'unreachable' | 'odd'; said: string }
  | { kind: 'login' | 'silent' | 'checked' | 'unfit' }
/**
 * A server of one's own as it would be shared. `open`: what is in its environment and looks like no secret, to be shared if
 * its owner says so. `version`: the one that is fixed now, and how that was found; null: its owner has to say which.
 */
export type OwnCard = { card: Card; line: string; about: string; open: Record<string, string>; version: { version: string; from: 'used' | 'newest' | 'fixed' } | null; needsVersion: boolean; isWritten: boolean }
export type ShareServer = { key: string; version?: string; address?: string; hows: Record<string, string>; open: string[]; about: string; tried: { tools: number; tokens: number; toolNames: string[] } | null; login: boolean; note?: string; why?: string }
/**
 * Where a server was put. `orca`: into Orca's own list. `files`: into those of the agents, `agents` says of which, and
 * `skipped` of which not. `paste`: nowhere: `text` is to be pasted into Orca's settings by this person.
 */
export type PutServer = { way: 'orca' } | { way: 'files'; agents: string[]; skipped: { agent: string; why: string }[] } | { way: 'paste'; text: string } | { way: 'once' }
/**
 * How it went on one computer. `put` null: it was tried and did not work, so nothing was put anywhere yet. `tried` null:
 * it could not be tried, as nobody has filled in a key. `name`: what it is called there; `text`: why it is not there at all.
 * `note`: what this person has to know besides, also of the other computers.
 */
export type InstalledNow = { place: string; computer: string; put: PutServer | null; tried: Tried | null; name: string; text?: string; note?: string }

/**
 * This person has one of that name themselves. `free`: what the team's can be called beside it. `mayReplace`: theirs can be
 * put by; else `why` not. `lost`: its keys that Orca keeps and tells nobody, so that they cannot come back with it.
 */
export type NameTaken = { taken: string; free: string; mayReplace: boolean; why: string; lost: string[] }
/**
 * What a newer version of a server would change. `on`: what each computer starts now, which can be different ones.
 * `isSame`: it does just what is there already, and only words for people are others. `isElsewhere`: more than the version
 * is another one, so that the keys of before do not go along.
 */
export type ServerChanges = { from: number; line: string; isSame: boolean; isElsewhere: boolean; newKeys: Key[]; on: { computer: string; before: string }[]; notes: { version: number; note: string }[] }
/** What became of what somebody wanted to put into the team. */
export type PutIn = { isPublished: true; id: string; version: number } | { isPublished: false; suggestion: string }

declare module 'orca' {
  interface PluginRequests {
    'skills.list': { output: Answer<SkillsView> }
    'skills.servers': { output: Answer<ServersView> }
    /** Of one on this computer (`key`), or of a shared one (`id`). */
    'skills.files': { input: { key: string } | { id: string }; output: Answer<ShownFile[]> }
    /** More of one of them than the list has, from that letter on. `suggestion`: of one that waits for an administrator. */
    'skills.more': { input: { path: string; from: number } & ({ key: string } | { id: string } | { suggestion: string }); output: Answer<{ text: string; isEnd: boolean }> }
    /** Looks through them on this computer. Nothing leaves it. */
    'skills.check': { input: { keys: string[] }; output: Answer<Checked[]> }
    /** Into the team by an administrator; anybody else suggests it to them, with a word `why`. `isPublished`: which of the two it was, as the server says. `settled`: the marks of what its owner has said is no password. */
    'skills.share': { input: { key: string; settled?: string[]; note?: string; why?: string }; output: Answer<PutIn & { findings: Finding[] }> }
    /** By an administrator. `why`: whoever wrote it and whoever has it are told. `isAway`: it also goes off everybody's computers. */
    'skills.stop': { input: { ids: string[]; why: string; isAway: boolean }; output: Answer<{ failed: { id: string; text: string }[] }> }
    'skills.again': { input: { ids: string[] }; output: Answer<{ failed: { id: string; text: string }[] }> }
    /** How far that has come, on which computers. */
    'skills.taken': { input: { ids: string[] }; output: Answer<Taken[]> }

    'skills.choices': { output: Answer<Choices> }
    /** Whether a workspace is in Git: only then there is something to ask about it. */
    'skills.isInGit': { input: { workspaceId: string }; output: Answer<boolean> }
    'skills.look': { input: { id: string; how: How; as?: string }; output: Answer<BeforeInstalling> }
    /** `fingerprint`, `how` and `needed`: what this person was shown, for whom and where, and whether everybody is to have it; if any of that is another one by now, nothing is installed. `as`: under another name. `replaces`: what is there of this name may go; `seen`: the marks of that, by computer. */
    'skills.install': { input: { id: string; fingerprint: string; how: How; needed: boolean; as?: string; replaces?: boolean; seen?: Record<string, string> }; output: Answer<OnComputer[]> }
    /** The new version everywhere where it is. `replaces`: also where this person has changed it. */
    'skills.update': { input: { id: string; fingerprint: string; replaces?: boolean }; output: Answer<OnComputer[]> }
    /** For other agents or somewhere else from now on, as it is, without fetching it anew. */
    'skills.rearrange': { input: { id: string; how: How }; output: Answer<OnComputer[]> }
    /** This person keeps their own, and hears of the next version again. */
    'skills.leave': { input: { id: string; version: number }; output: Answer<null> }
    /** From every place that it was put into. */
    'skills.remove': { input: { id: string }; output: Answer<OnComputer[]> }
    /** What was replaced or taken away last under this name is there again, on these computers; without any, on this one. */
    'skills.putBack': { input: { name: string; computers?: string[] }; output: Answer<OnComputer[]> }
    /** What was taken away, or was done by itself, was read. */
    'skills.known': { input: { id: string }; output: Answer<null> }
    'skills.showFolder': { input: { key: string; file?: string }; output: Answer<null> }
    'skills.trouble': { input: { id: string; words: string }; output: Answer<null> }
    'skills.troubleDone': { input: { id: string }; output: Answer<null> }
    'skills.suggestion': { input: { id: string }; output: Answer<SuggestionInFull> }
    /** By an administrator. `fingerprint` and `against`: what they saw, and beside which version. `needed`: whether everybody is to have it. `files`: its words as they have changed them. `why`: when it is given back. */
    'skills.decide': { input: { id: string } & ({ publish: true; fingerprint: string; against: number; needed: boolean; files?: { path: string; text: string }[] } | { publish: false; why: string }); output: Answer<{ id: string; version: number } | null> }
    /** By whoever suggested it: it is not wanted any more, or they have read why it came back. */
    'skills.takeBackSuggestion': { input: { id: string }; output: Answer<null> }
    /** The newest first. */
    'skills.versions': { input: { id: string }; output: Answer<Version[]> }
    /** What a version has that the one before it did not. */
    'skills.versionChanges': { input: { id: string; version: number }; output: Answer<FileChange[]> }
    'skills.goBack': { input: { id: string; version: number }; output: Answer<{ version: number }> }
    'skills.setNeeded': { input: { id: string; needed: boolean }; output: Answer<null> }
    /** This person says yes to what is for everybody: it goes onto their computers now, and from now on by itself as long as it is words alone. The answer is what is still wanted. */
    'skills.agree': { output: Answer<Wanted[]> }

    /** `version` and `address`: as its owner has said them, in the place of what it has here. */
    'skills.card': { input: { key: string; version?: string; address?: string }; output: Answer<OwnCard> }
    /** Starts it on this computer, once this person has seen what that starts: with `version`, as it is to be shared, else just as it is. */
    'skills.tryOwn': { input: { key: string; version?: string }; output: Answer<Tried> }
    /** Asks where the package is from. */
    'skills.newest': { input: { key: string }; output: Answer<{ version: string; about: string } | null> }
    'skills.shareServer': { input: ShareServer; output: Answer<PutIn> }
    /** For the first time, or in the place of an older version. `fingerprint`, `how`, `needed`: as for a skill. `values`: what this person filled in. They go to where the server is kept on this computer, and nowhere else. `anyway`: it is put there also if it does not work now. `moves`: it goes from everywhere else where it was until now, once it is there. `replaces`: this person's own of the same name on this computer is put by. */
    'skills.installServer': { input: { id: string; fingerprint: string; values: Record<string, string>; how: How; needed: boolean; as?: string; anyway?: boolean; moves?: boolean; replaces?: boolean }; output: Answer<InstalledNow[]> }
    /** The new version in every place where it is, as it is there. `values`: what is to be filled in for the first time. */
    'skills.updateServer': { input: { id: string; fingerprint: string; values: Record<string, string>; anyway?: boolean }; output: Answer<InstalledNow[]> }
    /** Whether one of this name is there already, where it is to go; and which name is free. */
    'skills.serverName': { input: { id: string; how: How }; output: Answer<NameTaken | null> }
    /** What is different in the newer version; `newKeys`: what is to be filled in, as it was not there before or is not known here. */
    'skills.serverChanges': { input: { id: string }; output: Answer<ServerChanges> }
    /** Opens the page of the other side in the browser, by way of Orca. Answers with its address. */
    'skills.signIn': { input: { key: string }; output: Answer<{ address: string }> }
    'skills.removeServer': { input: { id: string }; output: Answer<OnComputer[]> }
    /** The team's goes, and this person's own that it took the place of is there again. `lost`: it was in Orca's list with keys, which Orca told nobody, so that they have to add it themselves; `left`: into the files of these agents it could not be put back. */
    'skills.putBackServer': { input: { id: string }; output: Answer<{ lost: { line: string; keys: string[] } | null; left: string[] }> }

    /** What stands in front of the box when this goes along with some words: '' where it is here already, 会装上, or 要先安装. */
    'skills.mark': { input: { kind: Kind; id: string }; output: Answer<string> }
    /** What is to be handed to a session for using it there. `once`: for that one alone, without installing it: the fingerprint of what this person looked at. */
    'skills.use': { input: { kind: Kind; key?: string; id?: string; once?: string }; output: Answer<Handing> }
  }
}
