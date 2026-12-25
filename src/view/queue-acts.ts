/**
 * What waits in the session that is open: it is read when that opens and whenever it changes, and what this person does
 * with it is asked of the worker. The list on screen changes only when it was read anew, so it never shows what did not happen.
 */
import type { Change, Failure, QueueAct, QueueAsk, QueueDone, Answer } from '../protocol'
import type { Asker } from './ask'
import type { Clock } from './clock'
import { besides, entriesOf, firstToGo, isStillThere, LOST_EDIT, NO_QUEUE, type Editing, type QueueView } from './logic/queue'
import type { Notice, Store } from './store'

/** The server stops telling whoever has not asked for a while, see `server/queues.mjs`. */
const STILL_LOOKING = 30_000
/**
 * Orca holds a message for whoever changes it, and all behind it, whoever wrote those: for two minutes after it was told so
 * last. Only somebody who types has it told again, so that nobody is kept waiting by a box that was left open.
 */
const STILL_EDITING = 45_000

type Needs = {
  store: Store; asker: Asker; clock: Clock; tell(tone: Notice['tone'], text: string): void
  /** The same of the session on screen: it goes away with that. */
  tellHere(tone: Notice['tone'], text: string): void
  isInSight(): boolean
  /** Puts words into the box of a session, behind what is there, and writes that down. */
  giveBack(id: string, words: string): void
}

export function createQueueActs({ store, asker, clock, tell, tellHere, isInSight, giveBack }: Needs) {
  const { get, set } = store
  /** What the server calls the session whose queue is on screen, and what is done later for it. */
  let looking: { id: string; again: () => void } | null = null
  let holding: () => void = () => {}
  /** The newest question for the queue; an answer to an older one comes too late. */
  let newest = 0
  let lastEdit = 0

  const change = (now: Partial<QueueView>) => set(({ queue }) => ({ queue: { ...queue, ...now } }))
  const sessionId = () => {
    const { opened, records } = get()
    return opened ? records[opened.key]?.id ?? null : null
  }

  // ----- looking -----

  /** Another session is open, or none: whatever is on screen of the one before goes. */
  function follow(): void {
    const id = sessionId()
    if (id === (looking?.id ?? null)) return
    looking?.again()
    // One that is being saved right now is not let go of: that has an answer of its own.
    if (get().queue.editing && !get().queue.editing!.saving && looking) void stopEditing()
    looking = id ? { id, again: () => {} } : null
    set({ queue: NO_QUEUE })
    if (id) void read()
  }

  async function read(): Promise<void> {
    const now = looking
    if (!now) return
    now.again()
    // While somebody looks, its owner's Orca reads it each second. Out of sight nobody does.
    if (!isInSight()) return
    now.again = clock.later(STILL_LOOKING, () => void read())
    const mine = ++newest
    const answer = await asker.ask('session.queue', { id: now.id })
    if (mine !== newest || looking !== now) return
    // A server from before there were queues does not know the question: there is no list then. What was read before stays, whatever else is wrong.
    if (!answer.ok) return answer.kind === 'old_server' ? change({ value: null }) : undefined
    change({ value: answer.value })
    const { editing } = get().queue
    if (editing && !editing.saving && !isStillThere(answer.value, editing)) loseEdit(editing, 'gone')
  }

  /** The panel is in sight again, or put away. */
  function sightChanged(): void {
    if (looking) void read()
  }

  function hear(heard: Change): void {
    if (heard.what === 'queue' && heard.sessionId === looking?.id) void read()
    if (heard.what === 'status' && looking) void read() // connected again: something may have changed that nobody told of
  }

  // ----- doing something with a message -----

  /** @returns the answer, or null when it is being done something with already */
  async function ask(what: QueueAsk, doing: QueueAct | 'resume', key: string): Promise<Answer<QueueDone> | null> {
    if (get().queue.doing[key]) return null
    change({ doing: { ...get().queue.doing, [key]: doing } })
    const answer = await asker.ask('session.queueAct', what)
    const { [key]: _, ...others } = get().queue.doing
    change({ doing: others })
    await read()
    return answer
  }

  const refused = ({ text }: Failure) => tellHere('warn', text)

  async function simply(what: QueueAsk, doing: QueueAct | 'resume', key: string): Promise<void> {
    const answer = await ask(what, doing, key)
    if (!answer) return
    if (!answer.ok) refused(answer)
    else if ('lost' in answer.value) tellHere('warn', `${answer.value.text}。`)
    else if (answer.value.done === 'waits') tellHere('warn', '智能体这会儿收不了插进来的话，队伍又刚变过，没能排到最前。这条还在排着，可以再点一次。')
    else if (answer.value.done === 'next') tellHere('ok', '智能体这会儿收不了插进来的话。这条排到了最前，它一能收就送。')
  }

  /** What stands there now is what is meant: if it says something else by the time that this gets to the server, it does not go, and the list is read anew. */
  function sendNow(entry: string): void {
    const version = entriesOf(get().queue.value).find(({ id }) => id === entry)?.version
    if (looking) void simply({ id: looking.id, act: 'now', entry, ...(version && { version }) }, 'now', entry)
  }
  /** For the key that Orca has for it, while nothing is typed. */
  function sendFirstNow(): void {
    const first = firstToGo(get().queue.value)
    if (first) sendNow(first)
  }
  function remove(entry: string): void {
    if (looking) void simply({ id: looking.id, act: 'delete', entry }, 'delete', entry)
  }
  /** `where`: a step up or down, or onto the place of another one; without it, before all others. */
  function move(entry: string, where?: Parameters<typeof besides>[2]): void {
    const beside = where ? besides(entriesOf(get().queue.value), entry, where) : {}
    if (looking && beside) void simply({ id: looking.id, act: 'move', entry, ...beside }, 'move', entry)
  }
  function resume(): void {
    if (looking) void simply({ id: looking.id, act: 'resume' }, 'resume', 'resume')
  }

  // ----- changing one -----

  /** From here on it does not go in, until it is saved or left alone. Its words come from Orca, as they are there now. */
  async function edit(entry: string): Promise<void> {
    if (!looking || get().queue.editing) return
    const { id } = looking
    const editId = `edit-${clock.now().toString(36)}-${++lastEdit}-${Math.random().toString(36).slice(2)}`
    const answer = await ask({ id, act: 'hold', entry, editId }, 'edit', entry)
    if (!answer) return
    if (!answer.ok) return refused(answer)
    if ('lost' in answer.value) return tellHere('warn', `${answer.value.text}。`)
    if (looking?.id !== id) return void asker.ask('session.queueAct', { id, act: 'release', entry, editId })
    const { seen = '', text = '' } = answer.value
    change({ editing: { sessionId: id, id: entry, editId, seen, text, saving: false } })
    holdOn(text)
  }

  /** @param before what was typed when it was held last */
  function holdOn(before: string): void {
    holding = clock.later(STILL_EDITING, () => {
      const [now, { editing }] = [looking, get().queue]
      if (!now || !editing) return
      holdOn(editing.text)
      if (editing.text === before) return
      void asker.ask('session.queueAct', { id: now.id, act: 'renew', entry: editing.id, editId: editing.editId }).then((answer) => {
        const still = get().queue.editing
        if (!answer.ok || still?.editId !== editing.editId || still.saving) return
        if ('lost' in answer.value) loseEdit(still, answer.value.lost)
        else if (answer.value.seen && answer.value.seen !== still.seen) loseEdit(still, 'changed')
      })
    })
  }

  function typeEdit(text: string): void {
    const { editing } = get().queue
    if (editing) change({ editing: { ...editing, text } })
  }

  async function saveEdit(): Promise<void> {
    const [now, { editing }] = [looking, get().queue]
    if (!now || !editing || editing.saving || !editing.text.trim()) return
    change({ editing: { ...editing, saving: true } })
    const { id: entry, editId, seen, text } = editing
    const answer = await ask({ id: now.id, act: 'edit', entry, editId, seen, text }, 'edit', entry)
    // Whoever has gone to another session meanwhile has nothing of this one on screen any more.
    const isShown = get().queue.editing?.editId === editId
    if (answer?.ok && !('lost' in answer.value)) return isShown ? endEdit() : undefined
    if (answer?.ok) return loseEdit(editing, (answer.value as { lost: keyof typeof LOST_EDIT }).lost)
    if (isShown) change({ editing: { ...editing, saving: false } })
    else giveBack(editing.sessionId, text) // it was not saved, and stands nowhere else
    if (answer) refused(answer)
  }

  /** Left as it was: it may go in again. */
  async function stopEditing(): Promise<void> {
    const [now, { editing }] = [looking, get().queue]
    endEdit()
    if (now && editing) await asker.ask('session.queueAct', { id: now.id, act: 'release', entry: editing.id, editId: editing.editId })
  }

  function endEdit(): void {
    holding()
    change({ editing: null })
  }

  /** What was typed goes into the box of the session that it is of, whichever is on screen by now, behind what is there. */
  function loseEdit({ sessionId, editId, text }: Editing, why: keyof typeof LOST_EDIT): void {
    if (get().queue.editing?.editId === editId) endEdit()
    giveBack(sessionId, text)
    tell('warn', LOST_EDIT[why])
  }

  store.watch(follow)
  return {
    hear, sightChanged,
    acts: { sendNow, sendFirstNow, remove, move, resume, edit, typeEdit, saveEdit, stopEditing, fold: (folded: boolean) => change({ folded }) }
  }
}
