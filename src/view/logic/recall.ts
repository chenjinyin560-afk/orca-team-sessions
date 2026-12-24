/** What this person said in a session, called back into its empty box with the arrow keys, as in Orca's chat and in a terminal. */
import type { TextPlace } from '../../protocol'
import { isSaidBy, type GivenTurn } from './conversation'

/** `of`: the page has only the beginning of it, and all of it is to be asked for by this. */
export type Said = { text: string; of?: TextPlace }

/** Oldest first. The same words twice in a row are one stop. */
export function saidBy(me: string, isOwner: boolean, turns: GivenTurn[], outgoing: string[]): Said[] {
  const mine = turns.filter((turn) => isSaidBy(turn, me, isOwner)).map(({ text, cut }): Said => ({ text, ...(cut && { of: cut.of }) }))
  return [...mine, ...outgoing.map((text): Said => ({ text }))].filter(({ text }, at, all) => text.trim() !== '' && text !== all[at - 1]?.text)
}

/** Where one is among them. It ends as soon as the words in the box are others than those that were called back. */
export type Recalled = { nth: number; text: string }

/**
 * Up goes back, and begins only in an empty box; down comes forward again, and past the newest the box is empty.
 * @returns null: the key is for the caret. `of`: `draft` is only the beginning, see `Said`
 */
export function recall(said: Said[], draft: string, now: Recalled | null, key: 'ArrowUp' | 'ArrowDown'): { now: Recalled | null; draft: string; of?: TextPlace } | null {
  const isActive = now !== null && now.text === draft
  if (!isActive && (key === 'ArrowDown' || draft !== '')) return null
  const nth = isActive ? now.nth + (key === 'ArrowUp' ? -1 : 1) : said.length - 1
  if (said[nth] !== undefined) return { now: { nth, text: said[nth].text }, draft: said[nth].text, ...(said[nth].of && { of: said[nth].of }) }
  return key === 'ArrowDown' ? { now: null, draft: '' } : null
}

/** Whether an arrow key would leave the words: in those of several lines it moves the caret first. */
export const isAtEdge = ({ value, selectionStart, selectionEnd }: Pick<HTMLTextAreaElement, 'value' | 'selectionStart' | 'selectionEnd'>, key: 'ArrowUp' | 'ArrowDown'): boolean => (
  key === 'ArrowUp' ? !value.slice(0, selectionStart).includes('\n') : !value.slice(selectionEnd).includes('\n')
)
