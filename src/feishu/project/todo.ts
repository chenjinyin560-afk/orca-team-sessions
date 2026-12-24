/**
 * What is for this person to do about defects: those that stop others from working, those that came back, those that
 * came to them lately; whoever asked them something; what stands still, for an administrator; and an address that gets
 * nothing. It is made of the open defects of the running iterations, as Feishu says now, and of what the server noted.
 */
import type { HandOver } from './hand-over'
import type { FeishuProject, Given, OpenRows } from './project'
import type { Todo, TodoDefect } from './protocol'
import type { Row } from './query'
import { asDefect, commentsOf } from './read'
import { inOneLine } from './rich-text'
import type { Subs } from './subs'

const DAY = 86_400_000
/** Which defects wait for this person, since when that is known here, and whether they have looked at each. */
const KEPT = 'feishu.project.waiting'
type Known = Record<string, { since: number; isSeen: boolean }>
/** What a list was made of may be that old: it is looked at every five minutes. */
const FRESH = 5 * 60_000
/** Of so many that came back, the last comment is read. */
const WITH_WORDS = 6

export class TodoList {
  readonly #given: Given
  readonly #project: FeishuProject
  readonly #subs: Subs
  readonly #handOver: HandOver
  readonly #words = new Map<string, { at: number; last: Promise<TodoDefect['last']> }>()

  constructor(given: Given, project: FeishuProject, subs: Subs, handOver: HandOver) {
    this.#given = given
    this.#project = project
    this.#subs = subs
    this.#handOver = handOver
  }

  async read(): Promise<Todo> {
    const [account, { asked, closed, failed }] = await Promise.all([this.#project.signIn.account(), this.#subs.mine().catch(() => ({ asked: [], closed: [], failed: [] }))])
    const nothing: Todo = { defects: [], rest: 0, people: {}, asked, closed, stuck: [], failed }
    if (account.is !== 'in') return nothing
    const open = await this.#project.open(FRESH)
    const sent = await this.#handOver.sentAt()
    const waiting = open.flatMap(({ space, rows }) => rows.filter(({ waits }) => waits.some(({ key }) => key === account.me.key)).map((row) => ({ space, row }))).filter(({ row }) => !(sent[row.number] > row.updatedAt))
    const known = await this.#known(waiting.map(({ row }) => row))
    // Whoever repairs is told what came back; whoever tests, what is to be tried. Both is their turn, and only the first is a hurry.
    const urgent = waiting.filter(({ row }) => isFatal(row) || row.isBack || !known[row.number].isSeen)
    let withWords = 0
    const defects = await Promise.all(urgent.map(async ({ space, row }): Promise<TodoDefect> => ({
      ...asDefect(await this.#project.form({ space: space.key }), row), space: space.key, since: known[row.number].since, isNew: !known[row.number].isSeen, handed: this.#project.handed(row.number),
      days: Math.floor((Date.now() - row.updatedAt) / DAY), last: row.isBack && withWords++ < WITH_WORDS ? await this.#last(space.key, row) : null
    })))
    return {
      ...nothing, defects, rest: waiting.length - urgent.length,
      people: Object.fromEntries(urgent.flatMap(({ row }) => [...row.reporter, ...row.waits, ...row.fixers]).map(({ key, name }) => [key, name])),
      stuck: this.#given.team.status.me?.isAdmin ? open.flatMap(stuckIn) : []
    }
  }

  /** What waited for them the first time that this looks is nothing new. */
  async #known(rows: Row[]): Promise<Known> {
    const kept = await this.#given.orca.storage.get(KEPT) as Known | null
    const now = Date.now()
    // One that came back is a matter of its own: `isSeen` holds for the time that it waits without a break.
    const known = Object.fromEntries(rows.map(({ number, updatedAt }) => [number, kept?.[number] ?? { since: Math.min(updatedAt || now, now), isSeen: !kept }]))
    if (JSON.stringify(known) !== JSON.stringify(kept)) await this.#given.orca.storage.set(KEPT, known)
    return known
  }

  /** This person has opened it. */
  async seen(number: string): Promise<void> {
    const kept = await this.#given.orca.storage.get(KEPT) as Known | null
    if (!kept?.[number] || kept[number].isSeen) return
    await this.#given.orca.storage.set(KEPT, { ...kept, [number]: { ...kept[number], isSeen: true } })
    this.#given.tell('todo')
  }

  /** What was said on it last, mostly why it came back. */
  #last(space: string, { number, updatedAt }: Row): Promise<TodoDefect['last']> {
    const id = `${number} ${updatedAt}`
    const known = this.#words.get(id)
    if (known && Date.now() - known.at < FRESH) return known.last
    const last = commentsOf({ space, number }).then(({ comments }) => {
      const one = comments.at(-1)
      return one ? { by: one.by, at: one.at, text: inOneLine(one.text) } : null
    }, () => null)
    this.#words.set(id, { at: Date.now(), last })
    return last
  }
}

export const isFatal = ({ severity }: Pick<Row, 'severity'>): boolean => /致命|阻塞|blocker|critical/i.test(severity)

function stuckIn({ space, names, rows }: OpenRows): Todo['stuck'] {
  const stuck = rows.filter(({ updatedAt }) => Date.now() - updatedAt > DAY)
  return [...names].flatMap(([iteration, name]) => {
    const those = stuck.filter(({ iterations }) => iterations.includes(iteration))
    return those.length > 0 ? [{ space: space.key, iteration, name, count: those.length, waits: [...new Set(those.flatMap(({ waits }) => waits.map((one) => one.name)))] }] : []
  })
}
