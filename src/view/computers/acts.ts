/**
 * Adding a computer, and giving one a name. While somebody adds one, it is looked now and then what is there: a computer
 * that connects, or a folder that is opened in Orca, shows by itself.
 */
import type { Computer } from '../../protocol'
import type { Asker } from '../ask'
import type { Clock } from '../clock'
import type { Notice, State, Store } from '../store'
import type { Adding, AddingAt, AddingState } from './state'

const LOOK_EVERY = 5_000
/** How the places begin of computers with an Orca of their own, see `Computer`. */
const OTHER = 'other:'

type Needs = {
  store: Store
  asker: Asker
  clock: Clock
  /** Somebody who is in the team looks at the panel. */
  isWanted(): boolean
  tell(tone: Notice['tone'], text: string): void
  /** Makes the string for another computer with an Orca. */
  invite(): Promise<void>
  /** Reads the list of computers anew. */
  readComputers(): Promise<void>
}

export function createComputerActs({ store: { get, set }, asker, clock, isWanted, tell, invite, readComputers }: Needs) {
  const change = (part: Partial<AddingState>) => set(({ computersMore }) => ({ computersMore: { ...computersMore, ...part } }))
  const now = () => get().computersMore
  let isLooking = false

  async function readReachable(): Promise<void> {
    change({ reachable: { ...now().reachable, reading: true } })
    const answer = await asker.ask('computers.reachable')
    change({ reachable: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...now().reachable, reading: false, failure: answer } })
  }

  async function look(): Promise<void> {
    const kind = now().adding?.kind
    if (!kind) {
      isLooking = false
      return
    }
    if (isWanted()) await Promise.all([readComputers(), kind === 'reached' && readReachable()])
    clock.later(LOOK_EVERY, () => void look())
  }

  function chooseKind(kind: NonNullable<Adding['kind']>): void {
    const { adding } = now()
    if (!adding) return
    change({ adding: { ...adding, kind } })
    // Each string works once, and nobody can tell from here whether the one from before was used.
    if (kind === 'orca' && adding.kind !== 'orca') void invite()
    if (isLooking) return
    isLooking = true
    void look()
  }

  async function saveName(): Promise<void> {
    const { naming } = now()
    if (!naming || naming.isSaving) return
    change({ naming: { ...naming, isSaving: true } })
    const answer = await asker.ask('computers.rename', { hostId: naming.hostId, name: naming.name.trim() })
    change({ naming: answer.ok ? null : { ...naming, isSaving: false } })
    if (!answer.ok) return tell('danger', `没有改成：${answer.text}`)
    await readComputers()
  }

  return {
    /** Opens it in that place, or closes it there. */
    addComputer(at: AddingAt): void {
      const { computersMore: { adding }, computers } = get()
      const isOpen = adding?.at === at
      change({ adding: isOpen ? null : { at, kind: null, before: computers.value ?? [] }, counts: {} })
    },
    closeAdding: () => change({ adding: null }),
    chooseKind, readReachable: () => void readReachable(),
    /** Another string, as the one before was used or has run out. */
    newString: () => void invite(),
    async countSessions({ place, hostId }: Pick<Computer, 'place' | 'hostId'>): Promise<void> {
      const answer = hostId ? await asker.ask('computers.allSessions', { hostId }) : null
      if (answer?.ok) change({ counts: { ...now().counts, [place]: answer.value.sessions.length } })
    },
    /** null: it keeps the name it has. */
    nameComputer(naming: { hostId: string; name: string } | null): void {
      change({ naming: naming && { ...naming, isSaving: false } })
    },
    saveName: () => void saveName()
  }
}

/**
 * Computers that connected since somebody began to add one. Whoever took a string to another Orca waits for the one that signs in
 * with it: one that was there before, and is only switched on meanwhile, comes with the login that it had.
 */
export function newOnes<C extends Pick<Computer, 'place' | 'online' | 'joinedAt'>>(all: C[], { computersMore: { adding } }: Pick<State, 'computersMore'>): C[] {
  if (!adding) return []
  const { kind, before } = adding
  const asBefore = (place: string) => before.find((one) => one.place === place)
  if (kind === 'reached') return all.filter(({ place, online }) => online && place !== 'local' && !asBefore(place)?.online)
  return all.filter(({ place, online, joinedAt }) => online && place.startsWith(OTHER) && (!asBefore(place) || asBefore(place)!.joinedAt !== joinedAt))
}
