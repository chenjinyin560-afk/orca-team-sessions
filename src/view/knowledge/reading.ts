/** What the page 知识 reads, and when it does so anew. */
import type { Coming, KnowledgePage } from '../../knowledge/protocol'
import type { Answer } from '../../protocol'
import { LIST_EVERY, paced } from '../clock'
import type { Needs, PageChange } from '../shell/page'
import { unread } from '../store'
import { isFound, tickedIn } from './publishing'
import type { KnowledgeState } from './state'

export type Reading = ReturnType<typeof createReading>

export function createReading(needs: Needs<KnowledgeState>) {
  const { get, set, ask, clock } = needs
  /** The newest question of each kind; an answer to an older one comes too late. */
  const newest = new Map<string, number>()

  type Reads = { page: KnowledgePage; coming: Coming } & { [K in 'versions' | 'standard' | 'agent' | 'reading']: NonNullable<KnowledgeState[K]['value']> }
  async function read<K extends keyof Reads>(name: K, asked: () => Promise<Answer<KnowledgeState[K]['value']>>): Promise<void> {
    const mine = (newest.get(name) ?? 0) + 1
    newest.set(name, mine)
    set((now) => ({ [name]: { ...now[name], reading: true } }))
    const answer = await asked()
    if (mine !== newest.get(name)) return
    set((now) => ({ [name]: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...now[name], reading: false, failure: answer } }))
  }

  async function readPage(): Promise<void> {
    await read('page', () => ask('knowledge.page'))
    await readComing()
  }

  /** Read anew with the page, and with each tick. */
  async function readComing(): Promise<void> {
    const { value } = get().page
    if (!value || !isAdmin() || !needs.isShown() || (!value.skill?.draft && !value.proposals.some(isFound))) return
    await read('coming', () => ask('knowledge.coming', { ids: tickedIn(get(), value).map(({ id }) => id) }))
  }

  const readStandard = () => read('standard', () => ask('knowledge.standard'))
  const readVersions = () => read('versions', () => ask('knowledge.versions'))
  const readReading = () => read('reading', () => ask('knowledge.reading'))
  /** Only administrators are told of it. */
  const readAgent = async () => { if (isAdmin()) await read('agent', () => ask('knowledge.agent')) }
  const isAdmin = () => Boolean(needs.panel().status.value?.me?.isAdmin)

  async function readEntry(id: number): Promise<void> {
    set(({ entry }) => ({ entry: { ...(entry.id === id ? entry : unread()), id, reading: true } }))
    const answer = await ask('knowledge.entry', { id })
    if (get().entry.id !== id) return
    set(({ entry }) => ({ entry: { id, ...(answer.ok ? { value: answer.value, reading: false, failure: null } : { value: entry.value, reading: false, failure: answer }) } }))
  }

  /** What the agents did, from where it was read last. It is only added to. */
  async function readLog(run: number): Promise<void> {
    set(({ log }) => ({ log: { ...(log.run === run ? log : unread()), run, reading: true } }))
    const answer = await ask('knowledge.log', { run, after: get().log.value?.lines.at(-1)?.id ?? 0 })
    if (get().log.run !== run) return
    set(({ log }) => {
      if (!answer.ok) return { log: { ...log, reading: false, failure: answer } }
      const last = log.value?.lines.at(-1)?.id ?? 0
      const lines = [...log.value?.lines ?? [], ...answer.value.lines.filter(({ id }) => id > last)]
      return { log: { run, value: { lines: answer.value.why ? [] : lines, why: answer.value.why }, reading: false, failure: null } }
    })
  }

  /** What is open beside the lists, read anew with the page. */
  function readBeside(): void {
    const open = needs.panel().beside.filter(({ page }) => page === 'knowledge')
    const entry = open.findLast(({ kind }) => kind === 'entry')
    if (entry) void readEntry(Number(entry.id))
    if (open.some(({ kind }) => kind === 'versions')) void readVersions()
    const log = open.findLast(({ kind }) => kind === 'run')
    if (log) void readLog(Number(log.id))
    if (!open.some(({ kind }) => kind === 'night')) return
    void readReading()
    void readAgent()
  }

  const readShown = (half: string) => {
    readBeside()
    return half === 'standard' ? Promise.all([readPage(), readStandard()]) : readPage()
  }

  const again = paced(clock, LIST_EVERY, () => {
    void readPage()
    if (needs.isShown()) readBeside()
  })

  function hear({ about }: PageChange): void {
    if (about === 'reading') return void readReading()
    if (about === 'use') return
    if (about === 'ai') void readAgent()
    // What a run is at changes all the time, and is nothing to whoever does not look at it.
    if (about === 'step' && !needs.isShown()) return
    if (about === 'standard' && get().standard.value) void readStandard()
    // A trial of the standard says what it is at like the nightly run does.
    if ((about === 'night' || about === 'step') && get().standard.value?.trials.some(({ state }) => state === 'waiting' || state === 'running')) void readStandard()
    again()
  }

  return { readPage, readComing, readShown, readBeside, readStandard, readVersions, readReading, readAgent, readEntry, readLog, hear, isAdmin }
}
