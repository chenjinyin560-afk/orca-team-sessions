/** What is handed to a session: how it gets into the box, what is changed there, and what became of it once it was sent. */
import { seenOf, type Changed, type Handing, type Ready } from '../../hand-to-session'
import { onceQuiet } from '../clock'
import { BOX, type Base, type Needs } from './base'

/** Typing is kept a moment after it stops. */
const KEPT_AFTER = 600

export function createBoxActs({ store, asker, clock, tell, tellHere, openBeside, closeBeside }: Needs, { get, set, doing }: Base) {
  /** Which of what is in it is on screen. */
  const boxShown = (): string | null => {
    const { open, beside } = store.get()
    const last = beside.at(-1)
    return open === null && last?.page === 'sessions' && last.kind === BOX ? last.id : null
  }

  async function readBox(): Promise<void> {
    const answer = await asker.ask('hands.list')
    if (!answer.ok) return
    const { ready, places } = answer.value
    const before = get().ready
    // What is being typed here is newer than what the worker has.
    set({ ready: ready.map((one) => (typing.isWaiting && one.id === boxShown() ? { ...one, words: before.find(({ id }) => id === one.id)?.words ?? one.words } : one)), places })
    for (const one of ready) ended(one, before.find(({ id }) => id === one.id))
  }

  function ended(now: Ready, before: Ready | undefined): void {
    const isShown = boxShown() === now.id
    if (now.state === 'sent') {
      tell('ok', `「${now.title}」送进去了。`)
      dropBox(now.id)
    } else if (before?.state === 'sending' && now.state !== 'sending' && !isShown) tell('warn', `「${now.title}」没有送进去：${now.why ?? ''}`)
  }

  /** @returns whether it is in the box, or on its way */
  async function handToSession(handing: Handing): Promise<boolean> {
    return doing(`hand ${handing.about}`, () => asker.ask('hands.hand', handing), (ready) => {
      set(({ ready: all }) => ({ ready: [ready, ...all.filter(({ id }) => id !== ready.id)] }))
      if (!handing.send) openBox(ready.id)
    })
  }

  /** Over what it was handed from, which is there again when the box is closed. */
  const openBox = (id: string) => {
    if (boxShown() !== id) openBeside({ page: 'sessions', kind: BOX, id }, store.get().beside.length > 0)
  }

  const patch = (id: string, change: Partial<Ready>) => set(({ ready }) => ({ ready: ready.map((one) => (one.id === id ? { ...one, ...change } : one)) }))

  const typing = Object.assign(onceQuiet(clock, KEPT_AFTER, () => {
    typing.isWaiting = false
    const one = get().ready.find(({ id }) => id === typing.id)
    if (one) void asker.ask('hands.change', { id: one.id, words: one.words }).then((answer) => !answer.ok && tell('danger', answer.text))
  }), { isWaiting: false, id: '' })

  function typeInBox(id: string, words: string): void {
    patch(id, { words })
    Object.assign(typing, { isWaiting: true, id })
    typing.ask()
  }

  const wordsIn = (id: string) => get().ready.find((one) => one.id === id)?.words

  function changeBox(id: string, changed: Changed): void {
    typing.callOff()
    typing.isWaiting = false
    const { along } = changed
    if (along) {
      // Nothing is to be waited for: what was taken off is off at once, and the next can be.
      patch(id, { along: get().ready.find((one) => one.id === id)?.along.filter((one) => one.stays || along.includes(`${one.kind} ${one.id}`)) })
      return void asker.ask('hands.change', { id, words: wordsIn(id), along }).then((answer) => !answer.ok && tell('danger', answer.text))
    }
    void doing(`box ${id}`, () => asker.ask('hands.change', { id, words: wordsIn(id), ...changed }), (ready) => patch(id, { ...ready, words: wordsIn(id) ?? ready.words }))
  }

  function sendBox(id: string): void {
    typing.callOff()
    typing.isWaiting = false
    const shown = get().ready.find((one) => one.id === id)
    if (!shown) return
    void doing(`send ${id}`, () => asker.ask('hands.send', { id, words: shown.words, seen: seenOf(shown) }), (ready) => {
      // It is not on its way: something else stands there than what was pressed on. The words are still those that were typed.
      const isOther = ready.state === shown.state && JSON.stringify(seenOf(ready)) !== JSON.stringify(seenOf(shown))
      patch(id, isOther ? { ...ready, words: shown.words } : ready)
      if (isOther) tellHere('warn', '要发的东西刚才变了，还没有发。看一眼现在的，再点一次。')
    })
  }

  function dropBox(id: string): void {
    if (boxShown() === id) closeBeside()
    set(({ ready }) => ({ ready: ready.filter((one) => one.id !== id) }))
    void asker.ask('hands.drop', { id })
  }

  return { readBox, handToSession, openBox, typeInBox, changeBox, sendBox, dropBox }
}
