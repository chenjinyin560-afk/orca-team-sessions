/** What the page 知识 reads, and when it does so anew. */
import type { Coming, KnowledgePage } from '../../knowledge/protocol'
import type { Answer } from '../../protocol'
import { LIST_EVERY, paced } from '../clock'
import type { Needs, PageChange } from '../shell/page'
import { unread } from '../store'
import { tickedIn } from './publishing'
import type { KnowledgeState } from './state'

export type Reading = ReturnType<typeof createReading>
/** The kind of what is open beside 待办: all that was found. */
export const FOUND = 'found'

export function createReading(needs: Needs<KnowledgeState>) {
  const { get, set, ask, clock } = needs
  const isFoundOpen = () => needs.panel().beside.some(({ by, kind }) => by === 'knowledge' && kind === FOUND)
  const isInSight = () => needs.isShown() || isFoundOpen()
  /** The newest question of each kind; an answer to an older one comes too late. */
  const newest = new Map<string, number>()

  type Reads = { page: KnowledgePage; coming: Coming } & { [K in 'versions' | 'standard' | 'history' | 'agent' | 'reading']: NonNullable<KnowledgeState[K]['value']> }
  /** @param join what is made of the answer; without it, that is what is known then */
  async function read<K extends keyof Reads>(name: K, asked: () => Promise<Answer<Reads[K]>>, join: (value: Reads[K]) => Reads[K] = (value) => value): Promise<void> {
    const mine = (newest.get(name) ?? 0) + 1
    newest.set(name, mine)
    set((now) => ({ [name]: { ...now[name], reading: true } }))
    const answer = await asked()
    if (mine !== newest.get(name)) return
    set((now) => ({ [name]: { ...now[name], reading: false, ...(answer.ok ? { value: join(answer.value), failure: null } : { failure: answer }) } }))
  }

  async function readPage(): Promise<void> {
    await read('page', () => ask('knowledge.page'))
    await readComing()
  }

  /** Read anew with the page, and with each tick. */
  async function readComing(): Promise<void> {
    const { value } = get().page
    if (!value || !isAdmin() || !isInSight() || (!value.skill?.draft && value.proposals.length === 0)) return
    await read('coming', () => ask('knowledge.coming', { ids: tickedIn(get(), value).map(({ id }) => id) }))
  }

  const readStandard = () => read('standard', () => ask('knowledge.standard'))
  const readReading = () => read('reading', () => ask('knowledge.reading'))
  /** Only administrators are told of it. */
  const readAgent = async () => { if (isAdmin()) await read('agent', () => ask('knowledge.agent')) }
  const isAdmin = () => Boolean(needs.panel().status.value?.me?.isAdmin)

  // ----- what goes a long way back: the newest first, and older ones when somebody goes there -----

  const readVersions = () => read('versions', () => ask('knowledge.versions', { before: 0 }))
  async function readOlderVersions(): Promise<void> {
    const { value } = get().versions
    if (value?.hasMore) await read('versions', () => ask('knowledge.versions', { before: value.versions.at(-1)!.id }), ({ versions, hasMore }) => ({ versions: [...value.versions, ...versions], hasMore }))
  }

  async function readHistory(repository: string): Promise<void> {
    if (get().history.repository !== repository) set({ history: { ...unread(), repository } })
    await read('history', () => ask('knowledge.standardHistory', { repository, before: 0 }))
  }
  async function readOlderHistory(): Promise<void> {
    const { value, repository } = get().history
    if (value?.hasMore) await read('history', () => ask('knowledge.standardHistory', { repository, before: value.changes.at(-1)!.id }), ({ changes, hasMore }) => ({ changes: [...value.changes, ...changes], hasMore }))
  }

  async function readEntry(id: number): Promise<void> {
    set(({ entry }) => ({ entry: { ...(entry.id === id ? entry : unread()), id, reading: true } }))
    const answer = await ask('knowledge.entry', { id })
    if (get().entry.id !== id) return
    set(({ entry }) => ({ entry: { id, ...(answer.ok ? { value: answer.value, reading: false, failure: null } : { value: entry.value, reading: false, failure: answer }) } }))
  }

  /** What is open on the right. */
  function readBeside(): void {
    const open = needs.panel().beside.filter(({ page }) => page === 'knowledge')
    const [entry, standard] = ['entry', 'standard'].map((kind) => open.findLast((one) => one.kind === kind))
    if (entry) void readEntry(Number(entry.id))
    if (standard) void readHistory(standard.id)
  }

  const readShown = (half: string) => {
    readBeside()
    return Promise.all([readPage(), ...(half === 'todo' ? [readVersions()] : half === 'standard' ? [readStandard()] : half === 'night' ? [readReading(), readAgent()] : [])])
  }

  const again = paced(clock, LIST_EVERY, () => {
    void readPage()
    if (!isInSight()) return
    readBeside()
    if (get().versions.value) void readVersions()
  })

  function hear({ about }: PageChange): void {
    if (about === 'reading') return void readReading()
    if (about === 'ai') void readAgent()
    // What a run is at changes all the time, and is nothing to whoever does not look at it.
    if (about === 'step' && !isInSight()) return
    if (about === 'standard' && get().standard.value) void readStandard()
    again()
  }

  return { isFoundOpen, readPage, readComing, readShown, readBeside, readStandard, readVersions, readOlderVersions, readHistory, readOlderHistory, readReading, readAgent, readEntry, hear, isAdmin }
}
