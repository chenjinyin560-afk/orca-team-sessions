/**
 * What the bots know of defects: the one place between them and the part that reads 飞书项目. The bots find out what
 * somebody asks and put the answer into words (`bot/ticket-words.mjs`); what is so, stands here.
 *
 * The server cannot look into 飞书项目 itself. It asks the Orca of somebody who is there and has the defect on their own
 * list; where nobody is, or it takes too long, it says what was read last, and when that was.
 *
 * @typedef {{ name: string, userId?: string | null }} Someone `userId`: who that is in the team, where that is known
 * @typedef {object} Ticket
 * @property {string} no as people write it: `#0001`
 * @property {string} title
 * @property {string} link where it is in 飞书项目
 * @property {string} state the name of its state, as it is there
 * @property {'todo' | 'again' | 'test' | 'closed'} stage what that means: to be worked on, sent back, ready to be tested, over
 * @property {Someone | null} waitsFor whose turn it is
 * @property {{ by: Someone, at: number, text: string } | null} last the last thing that was said on it
 * @property {string | null} testAt the address to test it at
 * @property {Someone | null} fixer who works on it, or did: whoever says that an answer is wrong is led to them
 * @property {boolean} mayKnow whether whoever asks may know all this. If not, the bot answers as if there were no such ticket, and nothing of it is given: all but `no` is empty
 * @property {number} readAt when it was read from 飞书项目
 */
/**
 * @typedef {object} Asked
 * @property {string[]} nos the numbers in the question, `#0001`; none: the tickets that are open in the iteration of this group and that whoever asks has reported or is to test
 * @property {string | null} chat the group it is asked in; null in a private chat
 * @property {Someone & { openId: string, userId: string }} person who asks: a member of the team; `openId` is what Feishu calls them for this bot
 */
import { now } from '../clock.mjs'
import { defectFrom } from './project/reading.mjs'
import { projectTables } from './project/tables.mjs'

/** What is asked of somebody's Orca is waited for so long; a bot answers within 20 seconds. */
const LOOK_LIMIT = 12_000
/** What was read a moment ago is as good as asking anew. */
const FRESH = 60_000
/** So many are looked at anew for one question. */
const MOST = 5

/** What is said of one that is not there, or not for whoever asks: nobody can tell which. */
const NOTHING = { title: '', link: '', state: '', stage: 'todo', waitsFor: null, last: null, testAt: null, fixer: null, mayKnow: false, readAt: 0 }

/** A space gives its statuses names of its own: these are what people call it when it is to be tried. */
const stageOf = ({ isDone, isBack, state }) => (isDone ? 'closed' : isBack ? 'again' : /fixed|resolved|verif|已修复|已解决|待测|待复测|复测|测试/i.test(state) ? 'test' : 'todo')
/** Whoever repaired it writes where it can be tried; any other address in a comment is not that. */
const addressIn = (words = '') => words.split(/\n|。/).filter((line) => /测试地址|复测|可以测|预览|测试环境/.test(line)).map((line) => /https?:\/\/[^\s，。；）)]+/.exec(line)?.[0]).find(Boolean) ?? null

/**
 * @param {import('../blocks.mjs').Needs} needs
 * @returns {{ isThere: () => boolean, ticketsFor: (asked: Asked) => Promise<Ticket[]> }} `isThere`: whether tickets can be
 *   asked for at all now. `ticketsFor` gives an empty list for what it does not find, and fails only when it cannot look.
 *   It is waited for at most 20 seconds
 */
export function createTickets({ store, live, isOn }) {
  const known = projectTables((schema) => store.tables(schema))
  return { isThere: () => isOn() && known.people().length > 0, ticketsFor }

  async function ticketsFor({ nos, chat, person }) {
    const people = known.people()
    /** Somebody as the bots speak of them. */
    const someone = (one) => one && { name: one.name, userId: people.find(({ key }) => key === one.key)?.userId ?? null }
    const key = people.find(({ userId }) => userId === person.userId)?.key
    const isThem = (one) => Boolean(key) && one?.key === key
    const subs = chat === null ? null : known.subsOn().filter((sub) => sub.kind === 'group' && sub.chat === chat)
    // To somebody alone, what they see for themselves in Feishu; in a group, as with what is told there by itself, what whoever set it up for an iteration sees.
    const mayKnow = (one) => (subs ? subs.some((sub) => one.iterations.includes(sub.iteration) && known.sees(sub.userId, one.number)) : known.sees(person.userId, one.number))

    const all = subs ? new Map(subs.flatMap(({ iteration }) => known.defectsOf(iteration)).map((one) => [one.number, one])).values() : known.openDefects()
    const asked = nos.length > 0
      ? nos.map((no) => ({ no, one: called(no.replace(/\D/g, '')).find(mayKnow) }))
      : [...all].filter((one) => !one.isDone && (isThem(one.reporter) || one.waits.some(isThem)) && mayKnow(one)).map((one) => ({ no: `#${one.number.slice(-4)}`, one }))
    return Promise.all(asked.map(async ({ no, one }, index) => {
      if (!one) return { ...NOTHING, no }
      const seen = index < MOST ? await looked(one) : one
      const { title, link, state, waits, fixers, last, listedAt } = seen
      return {
        no, title, link, state, stage: stageOf(seen), waitsFor: someone(waits[0]) ?? null, last: last ? { ...last, by: someone(last.by) } : null, testAt: addressIn(last?.text),
        fixer: someone(fixers[0]) ?? null, mayKnow: true, readAt: listedAt
      }
    }))
  }

  /** By all of a number, or by its end, as people write it. */
  function called(digits) {
    if (digits.length === 0) return []
    const one = known.defect(digits)
    return one ? [one] : digits.length >= 3 ? known.defectsEnding(digits) : []
  }

  /** As it is now, if somebody is there who can look. */
  async function looked(one) {
    if (now() - one.listedAt < FRESH) return one
    const there = known.whoSees(one.number).find((userId) => live.isOpen(`user:${userId}`))
    if (!there) return one
    const read = await live.call(`user:${there}`, 'feishu.project.look', { space: one.space, number: one.number }, { timeout: LOOK_LIMIT }).catch(() => null)
    // They may have signed out meanwhile: then it is not theirs to tell of any more.
    if (read?.number !== one.number || !known.sees(there, one.number)) return one
    known.noteDefect(defectFrom(read, now()), { line: one.line, space: one.space, iterations: one.iterations, at: now(), from: one.recordsAt })
    if (read.last) known.noteLast(one.number, read.last)
    return { ...known.defect(one.number), listedAt: now() }
  }
}
