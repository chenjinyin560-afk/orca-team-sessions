/** One defect: reading it and what was said about it, and changing its text. What is written under it as a comment, comment-acts.ts has. */
import type { DefectRef, NoteSaved } from '../../../feishu/project/protocol'
import type { Answer } from '../../../protocol'
import { unread, withLast, type Read } from '../../store'
import type { AroundActs } from './around-acts'
import type { Asking, ProjectNeeds } from './asking'
import { idOf, type OpenDefect } from './state'

/** While a defect is open, somebody may write on it, or change it: it is read once more this often. */
const LOOK_AGAIN = 30_000

export function createDefectActs({ get, set, ask, askWithLast, clock, tell, isShown, around }: ProjectNeeds, { asking, doing, loginNow }: Asking, { readGroup, readWork }: AroundActs) {
  const show = (ref: DefectRef, deeper = false) => around.openBeside({ page: 'feishu', kind: 'defect', id: idOf(ref) }, deeper)
  const isOpen = (ref: DefectRef) => get().open?.ref.number === ref.number

  /** Its page is on screen. What was read of it before stays until there is something newer. @returns ends the looking again */
  function opened(ref: DefectRef): () => void {
    if (!isOpen(ref)) {
      set({ open: { ref, page: unread(), comments: unread(), names: unread(), history: null }, moving: null })
      void showSeen(ref)
    }
    let isGone = false
    let callOff = () => {}
    const again = () => {
      if (isGone) return
      if (isShown()) {
        void readDefect(ref)
        void readComments(ref)
      }
      callOff = clock.later(LOOK_AGAIN, again)
    }
    void readDefect(ref)
    void readComments(ref)
    callOff = clock.later(LOOK_AGAIN, again)
    return () => {
      isGone = true
      callOff()
    }
  }

  /** What stood on it the last time, for as long as nothing newer is there. */
  async function showSeen(ref: DefectRef): Promise<void> {
    const isNewest = asking('seen defect')
    const answer = await ask('feishu.project.seenDefect', ref)
    if (!isNewest() || !answer.ok) return
    const before = <T>(read: Read<T>, value: T | null): Read<T> => (read.value || read.failure?.kind === 'no_defect' ? read : { ...read, value })
    set(({ open }) => (open && isOpen(ref) ? { open: { ...open, page: before(open.page, answer.value.page), comments: before(open.comments, answer.value.comments) } } : {}))
  }

  async function readPart<K extends 'page' | 'comments' | 'names' | 'history'>(ref: DefectRef, part: K, question: (show: (last: unknown) => void) => Promise<Answer<unknown>>): Promise<void> {
    const isNewest = asking(`${part} ${ref.number}`)
    const patch = (change: Partial<Read<unknown>>) => set(({ open }) => (
      open?.ref.number === ref.number ? { open: { ...open, [part]: { ...(open[part] ?? unread()), ...change } } } : {}
    ))
    patch({ reading: true })
    const show = (last: unknown) => { if (isNewest()) set(({ open }) => (open?.ref.number === ref.number ? { open: { ...open, [part]: withLast<unknown>(open[part] ?? { ...unread(), reading: true }, last) } } : {})) }
    const answer = await question(show)
    if (!isNewest()) return
    // It is not there any more, or not for this person: what was read before does not stay either.
    patch(answer.ok ? { value: answer.value, reading: false, failure: null, isLast: undefined } : { reading: false, failure: answer, ...(answer.kind === 'no_defect' && { value: null }) })
  }
  /** @returns what there is of it now, where it was read just now and is still open */
  function readOf<K extends 'page' | 'comments'>(ref: DefectRef, part: K): OpenDefect[K]['value'] {
    const { open } = get()
    return open && isOpen(ref) && !open[part].failure ? open[part].value : null
  }
  async function readDefect(ref: DefectRef): Promise<void> {
    await readPart(ref, 'page', () => ask('feishu.project.defect', { ...ref, isAlone: true }))
    const page = readOf(ref, 'page')
    if (page) await Promise.all([readWork([ref.number]), page.iteration && readGroup({ space: ref.space, iteration: page.iteration.id })])
  }
  async function readComments(ref: DefectRef): Promise<void> {
    await readPart(ref, 'comments', () => ask('feishu.project.comments', ref))
    await readNames(ref)
  }
  /** Of whom nobody knows yet what they are called. */
  async function readNames(ref: DefectRef): Promise<void> {
    const keys = [...new Set((readOf(ref, 'comments')?.comments ?? []).filter(({ by }) => !by.name).map(({ by }) => by.key))]
    if (keys.length > 0) await readPart(ref, 'names', () => ask('feishu.project.names', { keys }))
  }
  const readHistory = (ref: DefectRef) => readPart(ref, 'history', (show) => askWithLast('feishu.project.history', ref, show))
  const hideHistory = () => set(({ open }) => (open ? { open: { ...open, history: null } } : {}))

  /** After something was changed there. The page and the lists that it stands in are read as soon as the worker tells of it. */
  function changed(ref: DefectRef): void {
    if (isOpen(ref) && get().open?.history) void readHistory(ref)
  }

  // ----- its text -----

  /** `add`: it goes under what is there. @returns null when it did not work, and why was said; `password`: there seems to be one in it */
  async function saveNote(ref: DefectRef, what: { way: 'add' | 'edit'; text: string; mark: string; asIs: boolean }): Promise<NoteSaved | 'password' | null> {
    const login = loginNow()
    if (!login) return null
    let isHeld = false
    const saved = await doing('note', async (): Promise<Answer<NoteSaved | null>> => {
      const answer = await ask('feishu.project.saveNote', { ...ref, login, ...what })
      isHeld = !answer.ok && answer.kind === 'password'
      return isHeld ? { ok: true, value: null } : answer
    })
    if (isHeld) return 'password'
    // Either way the text that is there now is known: it stands on the page, and the next change goes by it.
    if (saved) set(({ open }) => (open?.ref.number === ref.number && open.page.value ? { open: { ...open, page: { ...open.page, value: { ...open.page.value, note: saved.note, noteMark: saved.mark } } } } : {}))
    if (saved?.outcome === 'saved') tell('ok', what.way === 'add' ? '补在备注的最后了。' : '备注存好了。')
    return saved
  }

  return { show, opened, readDefect, readComments, readNames, readHistory, hideHistory, isOpen, changed, saveNote }
}
export type DefectActs = ReturnType<typeof createDefectActs>
