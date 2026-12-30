/**
 * What waits for this person at the server, and what is handed to a session. As everywhere in the panel, a press only asks
 * the worker, and what is on screen changes when that has answered.
 */
import type { Change } from '../../protocol'
import type { InboxItem } from '../../session-circle/protocol'
import { createBase, type Needs } from './base'
import { createBoxActs } from './box-acts'
import { BLOCK, hasCircle } from './state'

export type CircleActs = ReturnType<typeof createCircleActs>['acts']

export function createCircleActs(needs: Needs) {
  const { store, asker, openSession } = needs
  const base = createBase(needs)
  const { get, set, recOf } = base
  const { readBox, ...box } = createBoxActs(needs, base)

  async function readInbox(): Promise<void> {
    // Turned off at the server, nothing of it can be done any more: no row of it stays.
    if (!hasCircle(store.get())) return set({ inbox: [], isInboxKnown: true, unread: null })
    const answer = await (get().isInboxKnown ? asker.ask('session-circle.inbox') : asker.askWithLast('session-circle.inbox', undefined, (inbox) => set((now) => (now.isInboxKnown ? {} : { inbox, isInboxKnown: true }))))
    set(answer.ok ? { inbox: answer.value, isInboxKnown: true, unread: null } : { unread: answer })
  }

  function away(items: InboxItem[]): void {
    if (items.length === 0) return
    const ids = items.map(({ id }) => id)
    set(({ inbox }) => ({ inbox: inbox.filter(({ id }) => !ids.includes(id)) }))
    void asker.ask('session-circle.away', { ids })
  }

  return {
    acts: {
      ...box,
      /** The one thing about this that is in the box; a part that has a row of its own for it says so there. */
      readyFor: (about: string) => get().ready.find((one) => one.about === about),
      /** What waits for this person of one block of the server, for the page that puts it in there. */
      inboxOf: (block: string) => get().inbox.filter((item) => item.block === block),
      putAway: away,
      /** To the session that it tells of. */
      goToItem({ sessionId }: InboxItem): void {
        if (sessionId) openSession(recOf(sessionId)?.key ?? sessionId)
      }
    },
    /** When the panel opens or is seen again. */
    read: () => Promise.all([readInbox(), readBox()]),
    hear(change: Change): void {
      if (change.what !== 'page' || change.page !== BLOCK) return
      void (change.about === 'hands' ? readBox() : readInbox())
    }
  }
}
