/**
 * The groups in the team's list, which are the same for everybody, and what this person calls a session, for themselves: the team server
 * keeps both (`server/shelves/`). What is on screen changes once the server has it; the list is read anew after that.
 */
import type { Shelf } from '../../protocol'
import type { Asker } from '../ask'
import type { Rec } from '../logic/records'
import type { Notice, State, Store, TeamList } from '../store'

/**
 * The field that is open in the list. Of a group: `id` null is a new one, and `key` the session that is to be in it. Of a
 * session: what this person calls it. `was`: what it began with. `failed`: these words the server did not take.
 */
export type ShelfField = ({ kind: 'shelf'; id: string | null; key?: string } | { kind: 'note'; key: string }) & { words: string; was: string; isSaving?: boolean; failed?: string }

type Opened = ({ kind: 'shelf'; id: string | null; key?: string } | { kind: 'note'; key: string }) & { words: string }

type Needs = {
  store: Store
  asker: Asker
  tell(tone: Notice['tone'], text: string): void
  /** Reads the team's list anew. */
  refresh(): void
}

export function createShelfActs({ store: { get, set }, asker, tell, refresh }: Needs) {
  /** To be called before something is asked, and again after it: false once somebody else is here, whom nothing of it is for. */
  const sameOne = () => {
    const me = () => get().status.value?.me?.id
    const before = me()
    return () => me() === before
  }
  const shelves = (): Shelf[] => get().team.value?.shelves ?? []
  const changeList = (change: (list: TeamList) => Partial<TeamList>) => set(({ team }) => (team.value ? { team: { ...team, value: { ...team.value, ...change(team.value) } } } : {}))
  const changeSession = (key: string, change: Pick<Rec, 'note'> | Pick<Rec, 'shelf'>) => set(({ records }) => (records[key] ? { records: { ...records, [key]: { ...records[key], ...change } } } : {}))
  const setFolded = (id: string, isFolded: boolean) => set(({ foldedShelves }) => ({ foldedShelves: [...foldedShelves.filter((one) => one !== id), ...(isFolded ? [id] : [])] }))

  /** The group is unfolded: whoever put something into it sees it there. */
  function isIn(key: string, shelf: string | null): void {
    changeSession(key, { shelf })
    changeList(({ shelved }) => ({ shelved: [...shelved.filter((one) => one !== key), ...(shelf ? [key] : [])] }))
    if (shelf) setFolded(shelf, false)
    refresh()
  }

  async function putInShelf(key: string, shelf: string | null): Promise<void> {
    const session = get().records[key]?.id
    if (!session) return
    const isStill = sameOne()
    const answer = await asker.ask('shelves.put', { session, shelf })
    if (!isStill()) return
    if (!answer.ok) return tell('danger', `没有移动：${answer.text}`)
    isIn(key, shelf)
  }

  /** @returns why it was not saved; null once it is, or once that is nobody's here any more */
  async function save(field: ShelfField, words: string): Promise<string | null> {
    const isStill = sameOne()
    if (field.kind === 'note') {
      const answer = await asker.ask('shelves.note', { session: get().records[field.key].id!, note: words })
      if (!isStill()) return null
      if (!answer.ok) return `备注没有改成：${answer.text}`
      changeSession(field.key, { note: words || null })
      return null
    }
    const { id, key } = field
    if (id !== null) {
      const answer = await asker.ask('shelves.name', { id, name: words })
      if (!isStill()) return null
      if (!answer.ok) return `分组没有改名：${answer.text}`
      changeList(() => ({ shelves: shelves().map((one) => (one.id === id ? { ...one, name: words } : one)) }))
      return null
    }
    const session = key && get().records[key]?.id
    const answer = await asker.ask('shelves.make', { name: words, ...(session && { session }) })
    if (!isStill()) return null
    if (!answer.ok) return `分组没有建成：${answer.text}`
    changeList(() => ({ shelves: [answer.value, ...shelves().filter((one) => one.id !== answer.value.id)] }))
    if (key && session) isIn(key, answer.value.id)
    return null
  }

  /** What the field began with, or nothing at all where a group needs a name: there is nothing to save. By now it may be called something else, in another panel of this person's. */
  const isAsItWas = (field: ShelfField, words: string): boolean => words === field.was || (field.kind === 'note' ? !get().records[field.key]?.id : words === '')

  /** `isLeft`: they went on to something else, which does not ask the server again for what it has just refused. */
  async function saveShelfField(isLeft = false): Promise<void> {
    const field = get().shelfField
    if (!field || field.isSaving) return
    const words = field.words.trim()
    if (isAsItWas(field, words) || (isLeft && field.failed === words)) return set({ shelfField: null })
    const saving = { ...field, isSaving: true }
    set({ shelfField: saving })
    const why = await save(field, words)
    if (get().shelfField === saving) set({ shelfField: why === null ? null : { ...field, failed: words } })
    if (why !== null) return tell('danger', why)
    refresh()
  }

  /** The groups in this order, once the server has it. */
  async function order(next: Shelf[]): Promise<void> {
    const isStill = sameOne()
    const answer = await asker.ask('shelves.order', { ids: next.map((one) => one.id) })
    if (!isStill()) return
    if (!answer.ok) return tell('danger', `分组没有移动：${answer.text}`)
    changeList(() => ({ shelves: next }))
    refresh()
  }

  return {
    putInShelf: (key: string, shelf: string | null) => void putInShelf(key, shelf),
    /** `words`: what stands in it to begin with. null closes it. */
    openShelfField: (field: Opened | null) => set({ shelfField: field && { ...field, was: field.words } }),
    typeShelfField: (words: string) => set(({ shelfField }) => ({ shelfField: shelfField && { ...shelfField, words } })),
    saveShelfField: (isLeft?: boolean) => void saveShelfField(isLeft),
    foldShelf: (id: string) => setFolded(id, !get().foldedShelves.includes(id)),
    /** Over the one before it, or under the one after it. */
    async moveShelf(id: string, by: -1 | 1): Promise<void> {
      const all = shelves()
      const at = all.findIndex((one) => one.id === id)
      if (at < 0 || !all[at + by]) return
      await order(all.with(at, all[at + by]).with(at + by, all[at]))
    },
    /** Dragged onto another group, it takes that one's place: under it when it came from above, over it when from below. */
    async placeShelf(id: string, onto: string): Promise<void> {
      const all = shelves()
      const [moved, at] = [all.find((one) => one.id === id), all.findIndex((one) => one.id === onto)]
      if (!moved || at < 0 || id === onto) return
      await order(all.filter((one) => one !== moved).toSpliced(at, 0, moved))
    },
    async removeShelf(id: string): Promise<void> {
      const name = shelves().find((one) => one.id === id)?.name
      const count = Object.values(get().records).filter(({ shelf }) => shelf === id).length
      const isStill = sameOne()
      const answer = await asker.ask('shelves.remove', { id })
      if (!isStill()) return
      if (!answer.ok) return tell('danger', `分组没有删掉：${answer.text}`)
      set(({ records, foldedShelves }): Partial<State> => ({
        records: Object.fromEntries(Object.entries(records).map(([key, rec]) => [key, rec.shelf === id ? { ...rec, shelf: null } : rec])), foldedShelves: foldedShelves.filter((one) => one !== id)
      }))
      changeList(({ shelved }) => ({ shelves: shelves().filter((one) => one.id !== id), shelved: shelved.filter((key) => get().records[key]?.shelf) }))
      tell('ok', count > 0 ? `分组“${name}”删掉了，里面的 ${count} 个会话都还在，回到下面了。` : `分组“${name}”删掉了。`)
      refresh()
    }
  }
}
