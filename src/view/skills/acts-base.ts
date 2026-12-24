/** What all that is done on the page 技能 goes by: what was read, what is said over the list, and where one is. */
import type { Failure } from '../../protocol'
import type { How, Kind, OnComputer } from '../../skills/protocol'
import type { Needs } from '../shell/page'
import { unread, type Read } from '../store'
import { kindOf, type Side, type SkillsState, type Way } from './state'
import { notOn } from './words'

/** What can be taken back stands there for so long. */
const SAID_FOR = 9_000
/** The first time, a server is downloaded before it starts: the worker waits a minute and a half for that alone. */
export const TO_START = { timeoutMs: 180_000 }
export const FIRST_HOW: How = { agents: 'all', where: 'everywhere', computers: ['local'] }

export type Base = ReturnType<typeof createBase>

export function createBase(needs: Needs<SkillsState>) {
  const { get, set, ask, tell, clock, around } = needs
  let [asked, lastSaid] = [0, 0]
  let unsay = () => {}

  // ----- what is read -----

  /** Into one place of the state, with what was there until the answer comes. */
  async function reading<K extends keyof SkillsState>(name: K, work: () => Promise<{ ok: true; value: unknown } | Failure>): Promise<void> {
    const change = (how: (read: Read<unknown>) => Read<unknown>) => set((now) => ({ [name]: how(now[name] as Read<unknown>) }) as Partial<SkillsState>)
    change((read) => ({ ...read, reading: true }))
    const answer = await work()
    change((read) => (answer.ok ? { value: answer.value, reading: false, failure: null } : { ...read, reading: false, failure: answer }))
  }

  /** The same for one of many, by its id. */
  async function readingOne<K extends 'files' | 'suggestions' | 'versions'>(name: K, id: string, work: () => Promise<{ ok: true; value: unknown } | Failure>): Promise<void> {
    const change = (how: (read: Read<unknown>) => Read<unknown>) => set((now) => ({ [name]: { ...now[name], [id]: how(now[name][id] as Read<unknown> ?? unread()) } }) as Partial<SkillsState>)
    change((read) => ({ ...read, reading: true }))
    const answer = await work()
    change((read) => (answer.ok ? { value: answer.value, reading: false, failure: null } : { ...read, reading: false, failure: answer }))
  }

  const readSkills = () => reading('skills', () => ask('skills.list'))
  const readServers = () => reading('servers', () => ask('skills.servers'))
  const read = (half: string) => (kindOf(half) === 'mcp' ? readServers() : readSkills())
  /** `name`: the key of one on this computer, or the id of one of the team behind `team `. */
  const readFiles = (name: string) => readingOne('files', name, () => ask('skills.files', name.startsWith('team ') ? { id: name.slice('team '.length) } : { key: name }))
  /** For what a list of files has left out: see `FileList`. */
  const moreOf = (of: { key: string } | { id: string } | { suggestion: string }) => (path: string, from: number) => ask('skills.more', { ...of, path, from })
  const readSuggestion = (id: string) => readingOne('suggestions', id, () => ask('skills.suggestion', { id }))
  const readVersions = (id: string) => readingOne('versions', id, () => ask('skills.versions', { id }))

  async function readChoices(): Promise<void> {
    await reading('choices', () => ask('skills.choices'))
    set(({ choices, how }) => ({ how: how ?? choices.value?.last ?? null }))
  }

  /** For its rows in 待办, and because the page asks anew now and then while it is on screen: the worker looks at the files only as long as somebody does. */
  function heard(): void {
    const mine = ++asked
    clock.later(300, () => {
      if (mine !== asked) return
      if (!needs.isShown()) return void Promise.all([readSkills(), readServers()])
      void read(needs.panel().halves.skills ?? 'skills')
      for (const name of Object.keys(get().files)) void readFiles(name)
      for (const id of Object.keys(get().versions)) void readVersions(id)
    })
  }

  // ----- what is said -----

  /** `ways`: at most two that lead on, or back. */
  function say(text: string, ...ways: Way[]): void {
    const id = ++lastSaid
    unsay()
    set({ said: { id, text, ways } })
    unsay = clock.later(SAID_FOR, () => set(({ said }) => ({ said: said?.id === id ? null : said })))
  }

  /** Says on its button that it goes on, and what kept it from working on top. */
  async function during<T>(id: string, words: string, work: () => Promise<{ ok: true; value: T } | Failure>, what: string): Promise<T | null> {
    if (get().doing[id]) return null
    set(({ doing }) => ({ doing: { ...doing, [id]: words } }))
    const answer = await work()
    set(({ doing }) => ({ doing: Object.fromEntries(Object.entries(doing).filter(([one]) => one !== id)) }))
    if (answer.ok) return answer.value
    tell(answer.kind === 'unsure' ? 'warn' : 'danger', `${what}：${answer.text}`)
    return null
  }

  /** What went wrong on one of several computers is said by its name. @returns whether it is anywhere now */
  function told(done: OnComputer[] | null, what: string): boolean {
    if (!done) return false
    for (const { note } of done) if (note) tell('warn', `${note}。`)
    const words = notOn(done)
    if (words) tell('danger', `${what}：${words}`)
    return done.some(({ text }) => text === null)
  }

  // ----- where one is on the page -----

  const show = (side: Side) => {
    set({ side, picking: false, picked: [], find: '', choosing: null })
    around.closeBeside()
  }
  const open = (kind: Kind, side: Side, id: string) => around.openBeside({ page: 'skills', kind: `${kind} ${side}`, id })
  const choose = (id: string, isMoving?: true) => {
    const isOpen = get().choosing?.id === id && Boolean(get().choosing?.isMoving) === Boolean(isMoving)
    set({ choosing: isOpen ? null : { id, ...(isMoving && { isMoving }) } })
    if (!isOpen && !get().choices.value) void readChoices()
  }

  return {
    /** Whether the server has the part that says things in groups. */
    hasGroups: () => Boolean(needs.panel().status.value?.blocks?.includes('feishu')),
    get, set, ask, tell, around, openLink: needs.openLink,
    read, readSkills, readServers, readFiles, moreOf, readSuggestion, readVersions, readChoices, heard, say, unsay: () => set({ said: null }), during, told, show, open, choose,
    howNow: (): How => get().how ?? get().choices.value?.last ?? FIRST_HOW, setHow: (how: How) => set({ how }),
    find: (find: string) => set({ find }),
    pick: (id: string) => set(({ picked }) => ({ picked: picked.includes(id) ? picked.filter((one) => one !== id) : [...picked, id] })),
    startPicking: () => { set({ picking: true, picked: [], choosing: null }); around.closeBeside() },
    stopPicking: () => set({ picking: false, picked: [], choosing: null }), pickAll: (picked: string[]) => set({ picked }),
    toggleGroup: (name: string) => set(({ folded }) => ({ folded: folded.includes(name) ? folded.filter((one) => one !== name) : [...folded, name] })),
    toggleRest: () => set(({ isRestOpen }) => ({ isRestOpen: !isRestOpen }))
  }
}
