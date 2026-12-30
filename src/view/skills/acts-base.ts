/** What all that is done on the page 技能 goes by: what was read, what is said over the list, and where one is. */
import type { Failure } from '../../protocol'
import type { How, Kind, OnComputer } from '../../skills/protocol'
import type { Needs } from '../shell/page'
import { notSo } from '../still-so'
import { unread, withLast, type Read } from '../store'
import { localOf, teamOf, type Filter, type Side, type SkillsState, type Way } from './state'
import { notOn } from './words'

/** What can be taken back stands there for so long. */
const SAID_FOR = 9_000
/** The first time, a server is downloaded before it starts: the worker waits a minute and a half for that alone. */
export const TO_START = { timeoutMs: 180_000 }
export const FIRST_HOW: How = { agents: 'all', where: 'everywhere', computers: ['local'] }

export type Base = ReturnType<typeof createBase>

export function createBase(needs: Needs<SkillsState>) {
  const { get, set, ask, askWithLast, tell, clock, around } = needs
  let [asked, lastSaid] = [0, 0]
  let unsay = () => {}

  // ----- what is read -----

  /** `show`: what was read the last time. */
  type Asked = (show: (last: unknown) => void) => Promise<{ ok: true; value: unknown } | Failure>
  type Change = (how: (read: Read<unknown>) => Read<unknown>) => void
  /** Of each place in the state, when that was asked for which is there now. */
  const isFrom = new Map<string, number>()
  let nth = 0

  /**
   * What was there stays until the answer comes. The same is asked for again before that, as with each change: an answer
   * that is overtaken by the one to a later question tells of what is no longer so, and is left out.
   */
  async function reads(place: string, change: Change, work: Asked): Promise<void> {
    const mine = ++nth
    change((read) => ({ ...read, reading: true }))
    const answer = await work((last) => change((read) => withLast(read, last)))
    if (mine < (isFrom.get(place) ?? 0)) return
    if (answer.ok) isFrom.set(place, mine)
    change((read) => (answer.ok ? { value: answer.value, reading: false, failure: null } : { ...read, reading: false, failure: answer }))
  }

  /** Into one place of the state. */
  const reading = (name: keyof SkillsState, work: Asked) => reads(name, (how) => set((now) => ({ [name]: how(now[name] as Read<unknown>) }) as Partial<SkillsState>), work)
  /** The same for one of many, by its id. */
  const readingOne = (name: 'files' | 'suggestions' | 'versions', id: string, work: Asked) => reads(`${name} ${id}`, (how) => set((now) => ({ [name]: { ...now[name], [id]: how(now[name][id] as Read<unknown> ?? unread()) } }) as Partial<SkillsState>), work)

  const readSkills = () => reading('skills', (show) => askWithLast('skills.list', undefined, show))
  const readServers = () => reading('servers', (show) => askWithLast('skills.servers', undefined, show))
  /** Both stand in one list. */
  const read = () => Promise.all([readSkills(), readServers()])
  /** `name`: the key of one on this computer, or the id of one of the team behind `team `. */
  const readFiles = (name: string) => readingOne('files', name, (show) => askWithLast('skills.files', name.startsWith('team ') ? { id: name.slice('team '.length) } : { key: name }, show))
  /** For what a list of files has left out: see `FileList`. */
  const moreOf = (of: { key: string } | { id: string } | { suggestion: string }) => (path: string, from: number) => ask('skills.more', { ...of, path, from })
  const readSuggestion = (id: string) => readingOne('suggestions', id, (show) => askWithLast('skills.suggestion', { id }, show))
  const readVersions = (id: string) => readingOne('versions', id, (show) => askWithLast('skills.versions', { id }, show))
  /** Before one is taken off, by its key here, or is no longer the team's, by its id: where the list that it was seen in is of the last time, that is read first. */
  const notAsSeen = (kind: Kind, names: string[]) => notSo(() => ({
    isLast: get()[kind === 'mcp' ? 'servers' : 'skills'].isLast,
    what: [...localOf(get(), kind).filter(({ key }) => names.includes(key)), ...teamOf(get(), kind).filter(({ id }) => names.includes(id))]
  }), kind === 'mcp' ? readServers : readSkills)

  async function readChoices(): Promise<void> {
    await reading('choices', (show) => askWithLast('skills.choices', undefined, show))
    set(({ choices, how }) => ({ how: how ?? choices.value?.last ?? null }))
  }

  /** For its dot, and because the page asks anew now and then while it is on screen: the worker looks at the files only as long as somebody does. */
  function heard(): void {
    const mine = ++asked
    clock.later(300, () => {
      if (mine !== asked) return
      void read()
      if (!needs.isShown()) return
      for (const name of Object.keys(get().files)) void readFiles(name)
      for (const id of Object.keys(get().versions)) void readVersions(id)
    })
  }

  // ----- what is said -----

  /** `way`: how it is taken back. */
  function say(text: string, way?: Way): void {
    const id = ++lastSaid
    unsay()
    set({ said: { id, text, ...(way && { way }) } })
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
    set({ isPicking: false, picked: [], find: '' })
    around.showPage('skills', side)
  }
  /** `what`: `skill local`, `mcp team` or `suggestion admin`, which is what opens beside the list. */
  const open = (what: string, id: string) => around.openBeside({ page: 'skills', kind: what, id })

  return {
    get, set, ask, tell, around, openLink: needs.openLink,
    read, readSkills, readServers, readFiles, moreOf, readSuggestion, readVersions, readChoices, notAsSeen, heard, say, unsay: () => set({ said: null }), during, told, show, open,
    howNow: (): How => get().how ?? get().choices.value?.last ?? FIRST_HOW,
    find: (find: string) => set({ find }), narrow: (filter: Filter) => set({ filter }),
    pick: (id: string) => set(({ picked }) => ({ picked: picked.includes(id) ? picked.filter((one) => one !== id) : [...picked, id] })),
    startPicking: () => set({ isPicking: true, picked: [] }), stopPicking: () => set({ isPicking: false, picked: [] })
  }
}
