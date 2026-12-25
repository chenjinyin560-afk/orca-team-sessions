/** What the panel knows of this person's computers besides the list of them: one that is being added, and one that gets a name. */
import type { Reachable } from '../../own-computers/protocol'
import type { Computer } from '../../protocol'
import type { Read } from '../store'

/** Where ＋ 添加电脑 was pressed. */
export type AddingAt = 'settings' | 'mine'
/** `kind`: what is there, another Orca or a computer that this one reaches; null until that is chosen. `before`: the computers as they were when it began, so that a new one is told from them. */
export type Adding = { at: AddingAt; kind: 'orca' | 'reached' | null; before: Pick<Computer, 'place' | 'online' | 'joinedAt'>[] }

export type AddingState = {
  adding: Adding | null
  reachable: Read<Reachable[]>
  /** How many sessions there are on a computer that was just connected, by its place. */
  counts: Record<string, number>
  /** The computer that gets another name, what stands in its field, and whether it is being saved. */
  naming: { hostId: string; name: string; isSaving: boolean } | null
}

export const initialAdding = (): AddingState => ({ adding: null, reachable: { value: null, reading: false, failure: null }, counts: {}, naming: null })

/** The block of the server that keeps the names, and knows when a computer was there last. */
export const NAMES_BLOCK = 'my-computers'
