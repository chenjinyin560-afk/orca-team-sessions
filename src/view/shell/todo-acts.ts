/** What 待办 asks for by itself: which sessions of this person's wait for them, whatever list is on screen; and what they put aside. */
import { isClaude } from '../../agents'
import { unsharedIn } from '../../unshared'
import type { Asker } from '../ask'
import { LIST_EVERY, paced, type Clock } from '../clock'
import { fromOwn, fromServer, keyOf, keysOf, withRecords, type Rec } from '../logic/records'
import { dayOf } from '../logic/time'
import type { Store } from '../store'

/** More than anybody has open. Where that is all the same not all of them, the oldest are missing in the answer. */
const MANY = 1_000

export function createTodoActs({ get, set }: Store, asker: Asker, clock: Clock) {
  /**
   * Those that wait in this person's Orca, as it said last. That counts, whatever the server says of them later: it hears
   * of a step only from the session's computer, and can be behind. `isSaid`: Orca answered the last time. While it does not,
   * nobody knows whether they wait still, and the server may; but what they were is needed once it answers again.
   */
  let [waited, isSaid]: [Rec[], boolean] = [[], false]

  /** One that is not among those that are open does not wait any more. */
  async function readWaiting(): Promise<void> {
    const me = get().status.value?.me
    if (!me) return
    const answer = await asker.ask('sessions.list', { ownerId: me.id, running: true, limit: MANY })
    if (!answer.ok || get().status.value?.me?.id !== me.id) return // what is known already stays
    const [open, isAll] = [new Set(answer.value.map(keyOf)), answer.value.length < MANY]
    set(({ records }) => {
      const gone = Object.values(records).filter(({ key, id, mine, state }) => isAll && mine && id !== null && state === 'waiting' && !open.has(key))
      return { records: withRecords({ ...records, ...Object.fromEntries(gone.map((rec) => [rec.key, { ...rec, state: 'closed' as const }])) }, [...answer.value.map(fromServer), ...waited.filter(({ ownerId }) => isSaid && ownerId === me.id)]) }
    })
  }

  /**
   * The same of all that is open in this person's Orca, most of which no server knows. What one of them that waits no
   * longer is at, is not known here, but that it is open: the lists say that when they are read, and of one that is on the
   * server, that is asked. It can have waited for less than a second, so that the server never heard of it, or wait on
   * another computer by now.
   */
  async function readWaitingHere(): Promise<void> {
    const me = get().status.value?.me
    if (!me) return
    const answer = await asker.ask('sessions.waiting')
    if (get().status.value?.me?.id !== me.id) return
    set({ notAsked: !answer.ok ? answer.text : answer.value.unsaid?.length === 0 ? null : '' })
    isSaid = answer.ok
    if (!answer.ok) return
    const { sessions, unsaid } = answer.value
    const now = sessions.map((session) => fromOwn(session, me))
    const [isNow, waitedBefore] = [new Set(keysOf(now)), new Set(keysOf(waited))]
    // What waited where Orca did not say it now, may do so still: it is known as before, until that is said again.
    const isUnsaid = ({ workspaceId }: Rec) => unsaid === null || (Boolean(workspaceId) && unsaid.includes(workspaceId!))
    const over = Object.values(get().records).filter((rec) => !isUnsaid(rec)).filter(({ key, id, ownId, mine, state }) => mine && state === 'waiting' && !isNow.has(key) && (waitedBefore.has(key) || (id === null && unsharedIn(ownId ?? '')?.hostId === null)))
    waited = [...now, ...waited.filter((rec) => !isNow.has(rec.key) && isUnsaid(rec))]
    set(({ records }) => ({
      records: withRecords({ ...records, ...Object.fromEntries(over.map((rec) => [rec.key, { ...rec, state: isClaude(rec.agent) ? 'idle' as const : 'unknown' as const, doing: null, isAt: null, waitsFrom: null }])) }, now)
    }))
    if (over.some(({ id }) => id !== null)) readWaitingSoon()
  }

  /** For a change that was heard of, once in so long at most. */
  const readWaitingSoon = paced(clock, LIST_EVERY, () => void readWaiting())

  return {
    readWaiting: () => Promise.all([readWaiting(), readWaitingHere()]),
    /** An agent in Orca is at something else than before. */
    readWaitingHereSoon: paced(clock, LIST_EVERY, () => void readWaitingHere()),
    readWaitingSoon,
    /** Until the next day; those of the days before are forgotten. */
    putAside: (row: string) => set(({ aside, now }) => ({ aside: { ...Object.fromEntries(Object.entries(aside).filter(([, since]) => dayOf(since, now) === '今天')), [row]: clock.now() } }))
  }
}
