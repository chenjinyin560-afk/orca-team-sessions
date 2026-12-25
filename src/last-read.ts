/**
 * What the panel was told the last time that it asked for something: whatever opens there has that to show at once, while the
 * same is read anew behind it (`askWithLast` in view/ask.ts). All of it is known here for as long as Orca runs, also after the
 * panel was closed. The lists are there after Orca was closed as well, see seen.ts, but nothing of what was said in sessions
 * and in chats. It is for the login that read it alone, and goes with that; the team server never gets it.
 */
import type { PluginRequests } from 'orca'
import type { OrcaWorkerApi } from 'orca/worker'
import type { Draft, NewDefect } from './feishu/project/protocol'
import type { Answer, OwnList, TeamView } from './protocol'
import { Seen, type Room } from './seen'

/** What is known here at most as long as Orca runs, in characters of JSON: of all together, and of one. What was not asked for longest goes first. */
const MOST = { all: 24_000_000, one: 4_000_000 }
/** Orca lets an answer to a panel have 1 MiB, and a character takes up to three bytes. */
const TOLD_AT_ONCE = 330_000
const ROOM: Room = { key: 'last.read', about: '上次读到的', bytes: 1_200_000, values: 40, quiet: 20_000, isAllLookedAt: true }

type Row = Record<string, unknown>
/**
 * `of`: what tells one question from another, where that is not all that it was asked with; undefined: the answer to this one is
 * not kept. `take`: what of the answer is kept; undefined: nothing of this one, as there is more to come. `stored`: that as it is
 * there after Orca was closed as well; `less`: with fewer rows, where it is too large for Orca.
 */
type Rule = { of?(input: never): unknown; take?(value: never): unknown; stored?(value: never): unknown; less?(value: never): unknown }

/** One session of a list, without what was said in it. What it is at, nobody knows any more once Orca was closed. */
const asRow = ({ preview: _said, doing: _step, excerpt: _found, isAt: _at, waitsFrom: _since, ...session }: Row): Row => ({ ...session, state: 'closed' })
const rows = (those: unknown[]): Row[] => (those as Row[]).map(asRow)
const half = <T>(those: T[]): T[] => those.slice(0, Math.floor(those.length / 2))
/** Without the words of sessions that stand beside something else. */
const unquoted = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (key, one) => (key === 'quote' ? '' : one)))
const whole = (value: unknown): unknown => value
const byId = ({ id }: { id: string }) => id
const newestAlone = ({ before, ...of }: { before?: number }) => (before ? undefined : of)

const RULES = {
  // The lists: after Orca was closed, too.
  'panel.open': {
    of: ({ filter }: { filter: { search?: string } }) => (filter.search ? undefined : filter),
    take: ({ team }: { team: Answer<TeamView> | null }) => (team?.ok ? { team } : undefined),
    stored: ({ team }: { team: { ok: true; value: TeamView } }) => ({ team: { ok: true, value: { ...team.value, sessions: rows(team.value.sessions), active: [] } } }),
    less: ({ team }: { team: { ok: true; value: TeamView } }) => ({ team: { ok: true, value: { ...team.value, sessions: half(team.value.sessions) } } })
  },
  'computers.list': { stored: whole },
  'computers.allSessions': {
    of: ({ hostId }: { hostId: string }) => hostId,
    // Without the server, or while Orca still looks for them, it is not all that there is.
    take: (list: OwnList) => (list.isAlone || list.isPart || list.orca.kind === 'reading' ? undefined : list),
    stored: (list: OwnList) => ({ ...list, sessions: rows(list.sessions) }), less: (list: OwnList) => ({ ...list, sessions: half(list.sessions) })
  },
  'session-circle.inbox': { stored: unquoted },
  'skills.list': { stored: whole }, 'skills.servers': { stored: whole },
  'knowledge.page': { stored: unquoted }, 'knowledge.standard': { stored: unquoted },
  'feishu.bot.all': { stored: ({ chats, ...all }: { chats?: Row[] }) => ({ ...all, signIn: null, ...(chats && { chats: chats.map((chat) => ({ ...chat, last: null })) }) }) },

  // All the others: as long as Orca runs.
  'session.page': { of: ({ id, before }: { id: string; before?: number }) => (before === undefined ? id : undefined) },
  'workspaces.list': { of: ({ project }: { project: string }) => project }, 'workspaces.agents': {}, 'workspaces.models': {},
  'team.members': {}, 'team.invitations': {}, 'team.pages': {}, 'team.log': {}, 'team.goesWith': {},
  'skills.choices': {}, 'skills.files': {}, 'skills.suggestion': { of: byId }, 'skills.versions': { of: byId },
  'knowledge.versions': { of: newestAlone }, 'knowledge.standardHistory': { of: newestAlone }, 'knowledge.entry': {}, 'knowledge.reading': {}, 'knowledge.agent': {},
  'feishu.bot.one': { of: byId }, 'feishu.bot.choices': {}, 'feishu.bot.beginIn': {}, 'feishu.bot.people': {}, 'feishu.bot.asked': {},
  'feishu.project.told': {}, 'feishu.project.sessions': {}, 'feishu.project.moves': {}, 'feishu.project.choices': {}, 
  // What somebody wrote into one is not for the next.
  'feishu.project.draft': { of: ({ title: _title, note: _note, ...of }: NewDefect) => of, take: (draft: Draft) => ({ ...draft, title: '', note: '' }) },
  'feishu.project.history': {}
} satisfies Partial<Record<keyof PluginRequests, Rule>>
/** After this was done, what was read of these is known to be over. */
const ENDS: Record<string, KnownLast[]> = {
  'feishu.project.change': ['feishu.project.choices', 'feishu.project.moves'], 'feishu.project.move': ['feishu.project.choices', 'feishu.project.moves'], 'team.removeMember': ['team.goesWith']
}
/** What can be asked for as it was the last time. */
export type KnownLast = keyof typeof RULES
const ruleOf = (name: string): Rule | undefined => (Object.hasOwn(RULES, name) ? RULES[name as KnownLast] as Rule : undefined)

type Handler = (input: unknown, context: unknown) => unknown
type Kept = { at: number; value: unknown }

export class LastRead {
  readonly #orca: OrcaWorkerApi
  readonly #seen: Seen
  /** As JSON, the one that was asked for last at the end. */
  readonly #known = new Map<string, string>()
  #size = 0
  /** Another one each time that something was forgotten: what was asked before that is not kept. */
  #turn = 0

  /** `login`: whose all of it is; null while nobody is in a team. */
  constructor(orca: OrcaWorkerApi, login: () => Promise<{ id: string } | null>) {
    this.#orca = orca
    this.#seen = new Seen(orca, login, ROOM)
  }

  /** The same Orca for all that follows, only that what is answered to the panel is known here as well. */
  listening(): OrcaWorkerApi {
    const answers = this.#orca.panels.handle as (name: string, handler: Handler) => unknown
    const handle = (name: string, handler: Handler) => answers(name, !ruleOf(name) && !ENDS[name] && name !== 'session.get' ? handler : async (input, context) => {
      const keep = this.#keeping(name, input)
      const answer = await handler(input, context) as Answer<unknown>
      keep(answer)
      return answer
    })
    return Object.create(this.#orca, { panels: { value: Object.create(this.#orca.panels, { handle: { value: handle } }) } }) as OrcaWorkerApi
  }

  /** What the panel was told of each of these; null: nothing is known of it, or there is no room for it in one answer. */
  async look(those: { name: string; input?: unknown }[]): Promise<({ value: unknown } | null)[]> {
    const found = await Promise.all(those.map(({ name, input }) => this.#lookFor(name, input)))
    let left = TOLD_AT_ONCE
    return found.map((text) => {
      if (text === null || text.length > left) return null
      left -= text.length
      return { value: JSON.parse(text) }
    })
  }

  async #lookFor(name: string, input: unknown): Promise<string | null> {
    const called = this.#called(name, input)
    if (called === null) return null
    const [known, turn] = [this.#known.get(called), this.#turn]
    if (known !== undefined) {
      this.#put(called, known) // it was asked for last
      return known
    }
    if (!ruleOf(name)!.stored) return null
    const kept = await this.#seen.look<Kept>(called)
    return kept && turn === this.#turn ? JSON.stringify(kept.value) : null
  }

  /** Under which name the answer to this is kept; null: it is not. */
  #called(name: string, input: unknown): string | null {
    const rule = ruleOf(name)
    if (!rule) return null
    const of = rule.of ? rule.of(input as never) : input ?? null
    return of === undefined ? null : of === null ? name : `${name} ${JSON.stringify(of)}`
  }

  /** To be asked for before it is answered: what comes after the login is over is not kept. */
  #keeping(name: string, input: unknown): (answer: Answer<unknown>) => void {
    const [turn, called, keep] = [this.#turn, this.#called(name, input), this.#seen.keeping()]
    return (answer) => {
      if (turn !== this.#turn) return
      // A session that is not shared any more, or not with this person: what was said in it is not theirs to read.
      if (name === 'session.get' && answer.ok && answer.value === null) this.#drop(`session.page ${JSON.stringify((input as { id: string }).id)}`)
      for (const over of ENDS[name] ?? []) this.#takeAll(over)
      if (called === null) return
      if (!answer.ok) {
        // It is not there any more, or not for this person.
        if (answer.kind === 'refused') this.#drop(called)
        return
      }
      const { take, stored, less } = ruleOf(name)!
      const value = take ? take(answer.value as never) : answer.value
      if (value === undefined) return
      this.#put(called, JSON.stringify(value))
      if (stored) keep<Kept>(called, { at: Date.now(), value: stored(value as never) }, less && ((kept) => ({ ...kept, value: less(kept.value as never) })))
    }
  }

  #put(called: string, text: string): void {
    this.#take(called)
    if (text.length > MOST.one) return
    this.#known.set(called, text)
    this.#size += text.length
    for (const longestAgo of this.#known.keys()) {
      if (this.#size <= MOST.all) return
      this.#take(longestAgo)
    }
  }
  #take(called: string): void {
    this.#size -= this.#known.get(called)?.length ?? 0
    this.#known.delete(called)
  }
  #takeAll(start: string): void {
    for (const called of [...this.#known.keys()]) if (called.startsWith(start)) this.#take(called)
  }
  #drop(called: string): void {
    this.#take(called)
    if (ruleOf(called.split(' ')[0])?.stored) void this.#seen.drop([called]).catch(() => {})
  }

  /** Somebody else is signed in to a part of it, or nobody any more: nothing of what was read there is known. `start`: how its requests begin. */
  forgetPart(start: string): void {
    this.#turn++
    this.#takeAll(start)
  }

  /** Nothing that was read with one login is there for the next. */
  forget(): Promise<void> {
    this.#turn++
    this.#known.clear()
    this.#size = 0
    return this.#seen.forget()
  }

  /** What was not stored yet. */
  save(): Promise<void> {
    return this.#seen.save()
  }
}
