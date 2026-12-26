/** What was changed in the settings and has not been saved. */
import type { State } from '../store'

/** The block of the server with what people change here. */
const BLOCK = 'settings'
/** Whether the server takes another name, and lets pages be turned off from here: one from before it does not. */
export const canChange = ({ status }: Pick<State, 'status'>): boolean => status.value?.blocks?.includes(BLOCK) ?? false

/** `name`: the new one; null: the one that they have. `why`: it cannot be saved yet. */
export type Changes = { name: string | null; isChanged: boolean; why?: string }

export function changesIn({ status, settings: { name: typed } }: Pick<State, 'status' | 'settings'>): Changes {
  const name = typed === null || typed.trim() === status.value?.me?.name ? null : typed.trim()
  return { name, isChanged: name !== null, ...(name === '' && { why: '名字不能空着' }) }
}
