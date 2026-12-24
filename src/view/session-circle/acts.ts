/**
 * What a press leads to where people have to do with each other's sessions, and in the box of what is handed to a session.
 * As everywhere in the panel, a press only asks the worker, and what is on screen changes when that has answered.
 */
import type { Change } from '../../protocol'
import type { InboxItem, Wish } from '../../session-circle/protocol'
import { createBase, type Needs } from './base'
import { createBoxActs } from './box-acts'
import { createPassingActs } from './passing-acts'
import { BLOCK, hasCircle, type CircleState } from './state'

export type CircleActs = ReturnType<typeof createCircleActs>['acts']

export function createCircleActs(needs: Needs) {
  const { store, asker, tell, isInSight, openSession, writeDraft, giveBack: wordsBack } = needs
  const base = createBase(needs)
  const { get, set, openDialog, closeDialog, recOf, doing } = base
  const { readBox, ...box } = createBoxActs(needs, base)
  const isOn = () => hasCircle(store.get())

  // ----- what waits for this person -----

  async function readInbox(): Promise<void> {
    // Turned off at the server, nothing of it can be done any more: no row of it stays.
    if (!isOn()) return set({ inbox: [], passes: [], left: [] })
    const [inbox, passes, left] = await Promise.all([asker.ask('session-circle.inbox'), asker.ask('session-circle.passes'), asker.ask('session-circle.left')])
    if (inbox.ok) set({ inbox: inbox.value })
    if (passes.ok) set({ passes: passes.value })
    if (left.ok) set(({ leftNames }) => ({ left: left.value, leftNames: { ...leftNames, ...Object.fromEntries(left.value.map(({ owner }) => [owner.id, owner.name])) } }))
    if (inbox.ok) seen(inbox.value)
  }

  /** What tells of the session that this person has in front of them right now need not wait for them. */
  function seen(items: InboxItem[]): void {
    const { open, records } = store.get()
    const id = open && isInSight() ? records[open]?.id : null
    const known = items.filter(({ block, kind, sessionId }) => block === BLOCK && kind === 'answered' && sessionId === id)
    if (id && known.length > 0) away(known)
  }

  function away(items: InboxItem[]): void {
    if (items.length === 0) return
    const ids = items.map(({ id }) => id)
    set(({ inbox }) => ({ inbox: inbox.filter(({ id }) => !ids.includes(id)) }))
    void asker.ask('session-circle.away', { ids })
  }

  /** What the page of a session shows of this. */
  async function readAbout(sessionId: string): Promise<void> {
    if (!isOn()) return
    const answer = await asker.ask('session-circle.about', { id: sessionId })
    if (answer.ok) set(({ abouts }) => ({ abouts: { ...abouts, [sessionId]: answer.value } }))
  }

  // ----- between two people -----

  /** `wish`: the words that are on screen. If there are others by now, nothing goes in, and those come on screen. */
  function answerWish(sessionId: string, wish: string, person: { id: string; name: string }, allow: boolean): void {
    void doing(`wish ${sessionId} ${person.id}`, () => asker.ask('session-circle.answerWish', { id: sessionId, wish, allow }), ({ sent, for: what, why }) => {
      if (!allow) tell('ok', `告诉 ${person.name} 了。`)
      else if (sent === 'no') tell('warn', `${person.name} 以后能直接说了，但这一句没有送进去：${why}`)
      else if (sent === 'held') tell('warn', `同意了，但你停止了智能体：在这个会话里点“继续”，${person.name} 的话才送进去。`)
      else if (sent === 'waits') tell('ok', `同意了。${what === 'computer' ? '那台电脑现在没有连上，连上以后' : 'AI 正忙，等它停下来'}，${person.name} 的话自己送进去。`)
      else tell('ok', `${sent === 'yes' ? '送进去了' : '正在送进去'}，以后 ${person.name} 能直接说。`)
    }).finally(() => {
      void readAbout(sessionId)
      void readInbox()
    })
  }

  const acts = {
    ...box, ...createPassingActs(needs, base, {
      readInbox, away, handToSession: box.handToSession,
      async showInBox(about) {
        await readBox()
        const one = get().ready.find((ready) => ready.about === about)
        if (one) box.openBox(one.id)
      }
    }),
    /** The one thing about this that is in the box; a part that has a row of its own for it says so there. */
    readyFor: (about: string) => get().ready.find((one) => one.about === about),
    /** What waits for this person of one block of the server, for the page that puts it in there. */
    inboxOf: (block: string) => get().inbox.filter((item) => item.block === block),
    putAway: away, openCircle: openDialog,
    /** To what is told of. Once it is on screen, nothing has to tell of it. */
    goToItem(item: InboxItem): void {
      if (!item.sessionId) return
      const { at } = item.about
      set({ sought: typeof at === 'number' ? { sessionId: item.sessionId, at } : null })
      openSession(recOf(item.sessionId)?.key ?? item.sessionId)
      if (item.isNews || item.kind === 'answered') away([item])
    },
    /** Words that did not get into a session are in its box again. Only once they are written down there, nothing has to tell of them. */
    async sayAgain(item: InboxItem, words: string): Promise<void> {
      acts.goToItem(item)
      if (await wordsBack(item.sessionId!, words)) away([item])
    },
    foundIt: (what: CircleState['sought']) => set(({ sought }) => (sought === what ? { sought: null } : {})),
    /** The card for it is on the page of the session; null: no more. */
    makeDefect(key: string | null): void {
      set({ defectOf: key })
      if (key && store.get().open !== key) openSession(key)
    },
    /** What a part of another page is given to ask with that stands on a session. */
    asking: { ask: asker.ask, openLink: asker.openLink, tell },
    readCircle: (sessionId: string) => void readAbout(sessionId),
    wish(sessionId: string, text: string, owner: string): void {
      void doing(`wish ${sessionId}`, () => asker.ask('session-circle.wish', { id: sessionId, text }), () => {
        if (store.get().drafts[sessionId]?.trim() === text) void writeDraft(sessionId, '') // whichever session is open by now
        tell('ok', `问过 ${owner} 了，他同意以后这句话自己送进去。`)
        void readAbout(sessionId)
      })
    },
    /** By whoever wrote it, who has their words in the box again, or by the session's owner. */
    takeBackWish: (sessionId: string, { id, wish, text }: Wish) => void doing(`wish ${sessionId}`, () => asker.ask('session-circle.takeBackWish', { id: sessionId, wish }), () => {
      if (id === store.get().status.value?.me?.id) void wordsBack(sessionId, text)
      void readAbout(sessionId)
    }),
    answerWish,
    remind: (sessionId: string, owner: string) => void doing(`remind ${sessionId}`, () => asker.ask('session-circle.remind', { id: sessionId }), () => {
      tell('ok', `提醒 ${owner} 了。`)
      void readAbout(sessionId)
    }),
    /** `then`: also when it was refused, as something else than what is on screen holds by now. */
    setRole: (sessionId: string, person: { id: string; name: string }, role: 'view' | 'edit', then: () => void) => void doing(`role ${sessionId} ${person.id}`, () => asker.ask('session-circle.setRole', { id: sessionId, userId: person.id, role }), () => {
      tell('ok', role === 'edit' ? `${person.name} 现在能看，也能发话。` : `${person.name} 现在只能看。`)
    }).then(then),
    tellAgain: (sessionId: string, person: { id: string; name: string }) => void doing(`again ${sessionId} ${person.id}`, () => asker.ask('session-circle.tellAgain', { id: sessionId, userId: person.id }), () => tell('ok', `又告诉了 ${person.name} 一次。`)),
    write: (to: { id: string; name: string }, text: string, sessionId?: string, about?: InboxItem) => void doing(`write ${to.id}`, () => asker.ask('session-circle.write', { userId: to.id, text, ...(sessionId && { sessionId }) }), () => {
      closeDialog()
      tell('ok', `问过 ${to.name} 了。`)
      if (about) away([about])
    }),
    closeNote(sessionId: string): void {
      set(({ abouts }) => ({ abouts: { ...abouts, [sessionId]: { ...abouts[sessionId], note: null } } }))
      void asker.ask('session-circle.closeNote', { id: sessionId })
    }
  }

  return {
    acts,
    /** When the panel opens or is seen again. */
    read: () => Promise.all([readInbox(), readBox()]),
    hear(change: Change): void {
      if (change.what !== 'page' || change.page !== BLOCK) return
      if (change.about === 'hands') return void readBox()
      void readInbox()
      const { open, records } = store.get()
      const id = open ? records[open]?.id ?? null : null
      if (id) void readAbout(id)
    }
  }
}

