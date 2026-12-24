/**
 * What a part of the command `team` is made of. `team` is how an agent does what its person does in the panel: each part
 * of the plugin has a file beside this one, with one line in `index.mjs`, and says there what an agent can type and what
 * comes of it. The work itself is done where the panel has it done: a command asks for the same things as the panel, by
 * the names that the worker answers to (`orca.panels.handle`), as `given.ask('feishu.project.defect', ref)`.
 *
 * Two things hold for every part. A command only reads, or changes something that is this person's alone (`does`). What
 * would go out in their name, a comment, a status, a message to a group, it writes down as a draft (`given.draft`): they
 * see it, change it, and send it or not, and only then `drafts` says how it is sent. What they see of it, and what is sent
 * then, `drafts` makes in the worker from what it reads itself: a command only says what it wants. An agent is on the same
 * computer and can write anything to anybody that listens there; so nothing that it says about a draft is shown as if it
 * were so, and nothing but what was shown is sent (src/cli/drafts.ts). And what others have written, a
 * defect, a comment, a colleague's words, stands in the answer as `given.said(…)` gives it, so that the agent does not
 * take it for something that it is told to do.
 *
 * Commands run on the computer that the agent is on, also behind SSH and in WSL, with nothing but Node. What they ask for
 * is answered by the Orca of this person, wherever that is.
 */

/**
 * @typedef {object} Part
 * @property {string} name the first word: small letters
 * @property {string[]} [also] other words for the same, as people and agents try them
 * @property {string} about what it is for, in a few words of Chinese
 * @property {string[]} [asks] what its commands ask for, by the names that the worker answers to. Nothing that changes anything for others: that is what `drafts` is for. What is not in here is not answered
 * @property {string[]} [asksFar] those of `asks` that are answered to another computer of this person's as well. That goes by the team server: nothing is in here whose answer has anything in it that is on the computer of their Orca alone. What is not in here is answered on that computer only
 * @property {string[]} [needs] without these none of it can be done here, and it stands in no help: names that the worker answers to, or `block <name>` for a block of the team server
 * @property {Command[]} commands the most used first
 * @property {Record<string, DraftKind>} [drafts] what goes out in this person's name, by a name that begins with that of the part, as 'defect.new'
 * @property {(given: Given) => Promise<TodoLine[]>} [todo] what waits for this person here, for `team todo`
 * @property {(given: Given) => Promise<SetupStep[]>} [setup] what is still missing before all of this can be used, for `team setup`
 */
/**
 * @typedef {object} Command
 * @property {string} name the second word; '' is what the part does without one
 * @property {string[]} [also]
 * @property {string} use one line of Chinese: what it is good for
 * @property {string} [args] how the rest is written, as `[单号] "要写的话"`. What stands in quotes at the end of it, of one that `takesText`, can come from a file as well
 * @property {boolean} [takesText] it takes words of any length, by `given.text`. It has the option `file` then, and an example with it
 * @property {string[]} [needs] as of a part
 * @property {Record<string, string>} [options] by name, without the dashes, what each does. One that takes a value says what in `<…>` at the beginning: `<路径> 从文件里读`; one that can stand there several times ends with `…`
 * @property {string[]} examples whole calls, beginning with `team`; where it `takesText`, the ones with a file first
 * @property {string[]} [notes] what one has to know besides, a line each
 * @property {'reads' | 'drafts' | 'here'} does `here`: it changes something that is this person's own, or tells the plugin something
 * @property {boolean} [alone] it works also while this person's Orca is closed: `given.here` says nothing then
 * @property {(given: Given) => Promise<Said | string>} run
 */
/**
 * What came of a command. `text`: for a model to read. `data`: the same for a program, with `--json`. `next`: what can be
 * typed now, whole calls with a few words behind each.
 * @typedef {{ text: string, data?: unknown, next?: string[] }} Said
 */
/**
 * @typedef {object} Given what a command has to work with
 * @property {string[]} words what was typed after the command, without the options
 * @property {Record<string, string | true | string[]>} options
 * @property {string} cwd
 * @property {string} [input] what was piped in, only where one of the words was `-`
 * @property {Here} here
 * @property {(name: string, input?: object) => Promise<any>} ask asks this person's Orca, and gives the value; what goes wrong is thrown as a `TeamError` that says what to do
 * @property {(name: string, input?: object) => Promise<any>} look the same for what the answer can do without: null when that did not work out
 * @property {(draft: NewDraft) => Promise<Said>} draft puts it before this person, and gives the answer to the agent as it is
 * @property {(path: string) => Promise<{ name: string, path: string, data: Buffer }>} file a file as the agent named it
 * @property {(words?: string) => Promise<string>} text what is to be written: what is in the file of `--file`, what was piped in for `-`, or the word itself
 * @property {boolean} isRaw the words come after `--`: a `-` among them is one
 * @property {(who: string, text: string, most?: number) => string} said somebody else's words, marked as such in every line
 * @property {string} place `local`, `ssh:…`, `wsl:…`: the computer this runs on, as the owner's Orca calls it
 * @property {Part[]} parts all that there are here, for what goes through them all
 */
/**
 * Where the command was called, as far as anybody knows. `who`: 小李的 Claude. `session`: `sourceId` is what the server
 * calls it (host/agents.mjs), `hostId` the computer it is on, `chat` what Orca calls the chat it is in. `defect`: the number of the one that this session was given.
 * @typedef {{ me: { id: string, name: string, isAdmin?: boolean } | null, who: string, session: { agent: { kind: string, name: string }, id: string, sourceId: string, hostId: string | null, chat: string | null } | null, defect: string | null, isOrcaThere: boolean }} Here
 */
/**
 * What an agent wants to have sent in this person's name. All of it is JSON. `params`: what `card` needs to know, as short
 * as it can be: which defect, which group, which person, by their ids. `files`: in base64, at most 10 MB each.
 * @typedef {{ kind: string, text?: string, params: any, files?: { name: string, data: string }[] }} NewDraft
 */
/** The same once it is kept: of a file only its name and size. @typedef {{ text: string, params: any, files: { name: string, bytes: number }[] }} Wanted */
/**
 * What this person sees before they press, and what is sent when they do. The two are made together, in the worker, from
 * what is read there and then: the names of people, groups and defects by their ids, and never as an agent has them.
 * @typedef {object} Card
 * @property {string} about what it is about, as 待办 has it: `defect 5012345`, `session <what the server calls it>`. By this the pages find it, too; and of one kind and about one thing there is one that waits
 * @property {string} title in a few words: 写给 #0003 的话
 * @property {string} to where it goes, whole and not cut short, so that nobody takes it for another: the number and the title of a defect, the name of a group or a person
 * @property {{ name: string, value: string }[]} [facts] whatever else is sent, so that nothing goes along unseen
 * @property {string[]} [effects] what comes of it, a sentence each: 飞书会通知 小周
 * @property {string} press what the button says
 * @property {string} [less] what a second button says that sends only a part of it, as 只写评论
 * @property {any} sends what `send` gets, besides the words
 * @property {boolean} [isUrgent]
 */
/**
 * One kind of draft. All of this runs in the worker, with the login of this person. `ask` answers everything there.
 * @typedef {object} DraftKind
 * @property {(what: Wanted, needs: { ask: Given['ask'], look: Given['look'], computer: string | null }) => Promise<Card>} card `computer`: the one that asks for it, by what the server calls it; null for the one that Orca runs on. It is told the title and the effects: nothing of what is on this one alone goes in there for another. Throws a `TeamError` where there is no such thing: then it is not kept
 * @property {(before: Wanted, now: Wanted) => Pick<Wanted, 'text' | 'params'>} [join] what becomes of one that waits when another one about the same comes; without it, the new one takes its place
 * @property {string[]} [staysThere] put on another computer, the words stay there, and of `params` the words by these names: the team server hears only that there is a draft, and this person's Orca asks for them once they open it. Until then `card` has neither
 * @property {(text: string) => string} [counts] of the words, that by which something else than the words is different on the card, as whom they speak to; with it comes `reworded`
 * @property {(now: { text: string, sends: any }, needs: { ask: Given['ask'], look: Given['look'] }) => Promise<{ effects: string[], sends: any }>} [reworded] what comes of it once this person has written `text` in the place of the words
 * @property {(sends: any) => any} [lessen] what is left of `sends` for the second button
 * @property {(left: Wanted) => string | null} [asks] of one that nobody heard of: what this person has to write besides that it is there, as the number of what was made, so that what is left can go there; null where nothing is needed
 * @property {(left: Wanted, isThere: boolean, given: { ask: Given['ask'], where: string }) => Left | null | Promise<Left | null>} [settled] of one in several steps: nobody heard how one of them ended, this person has looked, and says whether it is there; `where`: what they wrote for `asks`. It gives what is still to be sent, or null when nothing is
 * @property {(sent: { text: string, sends: any, files: { name: string, path: string }[] }, needs: { ask: Given['ask'], log: (line: string) => void, note: (left: Left) => Promise<void> }) => Promise<string>} send once this person has pressed; `text` as they left it. @returns what is to be said of it, as 写上去了，飞书会通知 小周. Throws why not; `left` of a `TeamError` is what remains of `text` and `params` where a part went out, so that trying again does not do it twice. One that goes out in several steps notes before each what would be left if nobody heard how that one ended, and says in `params` which step that is
 */
/** What remains to be sent of a draft. @typedef {{ text?: string, params?: any }} Left */
/** One line of `team todo`. `urgency`: as in src/view/shell/todo.ts. `next`: what an agent types to go on with it. @typedef {{ urgency: string, text: string, quote?: string, next?: string, at?: number }} TodoLine */
/**
 * One step of `team setup`. `state`: `done`, `missing`, `waits` for something that was begun, `cannot` be known now.
 * `person`: what this person has to press, in words that need no knowledge of anything. `agent`: what an agent types to
 * have it begun or looked at again. `isExtra`: one can do without it.
 * @typedef {{ name: string, state: 'done' | 'missing' | 'waits' | 'cannot', said?: string, person?: string, agent?: string, isExtra?: boolean }} SetupStep
 */

/** How a command ends for the program that called it. Any other number but 0 is not used. */
export const EXITS = {
  /** It did not work out; trying again may help. */
  failed: 1,
  /** It was typed wrong: `next` says how it is right. */
  usage: 2,
  /** This person has to do something first: open Orca, sign in, join the team. */
  person: 3,
  /** There is no such defect, session or person, or they may not see it. */
  nothing: 4,
  /** It may have been done all the same: look before trying again. */
  unsure: 5
}

/** What a command says instead of an answer. `next`: what can be typed now. Never the words of an error from inside: those can have a path or a password in them. */
export class TeamError extends Error {
  /**
   * @param {keyof typeof EXITS} kind
   * @param {string} message a whole sentence of Chinese, for an agent that tells it to its person
   * @param {string[]} [next]
   * @param {Left} [left]
   */
  constructor(kind, message, next = [], left = undefined) {
    super(message)
    this.kind = kind
    this.next = next
    /** Of a draft of which a part went out: what is left to send. @type {Left | undefined} */
    this.left = left
  }
}
