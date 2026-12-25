/** What a key is for while a session is open, by the same rules as in Orca's own chat. */

export type Key = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing'>

/** Ctrl+F, on a Mac Cmd+F: to look for something in the conversation. */
export const isToFind = ({ key, ctrlKey, metaKey, altKey, shiftKey }: Key): boolean => key.toLowerCase() === 'f' && (ctrlKey || metaKey) && !altKey && !shiftKey

/**
 * Typed while nothing takes words: they belong into the box, and so does what is pasted; taking something away leads
 * there as well. A space alone turns a page of the conversation or presses what has the focus.
 */
export function isForBox({ key, ctrlKey, metaKey, altKey, shiftKey, isComposing }: Key): boolean {
  if (isComposing || altKey) return false
  if (ctrlKey || metaKey) return key.toLowerCase() === 'v'
  return (key.length === 1 && key !== ' ') || (!shiftKey && (key === 'Backspace' || key === 'Delete')) || (shiftKey && key === 'Insert')
}

/** What has keys of its own: they are not for anything else. */
export const OWN_KEYS = 'input, textarea, select, [contenteditable], [role=menuitem], [role=radio]'

/** One page of a conversation up or down, from the box as well: nothing there needs these keys. */
export const pageOf = ({ key, ctrlKey, metaKey, altKey, shiftKey }: Key): -1 | 0 | 1 => (
  ctrlKey || metaKey || altKey || shiftKey ? 0 : key === 'PageUp' ? -1 : key === 'PageDown' ? 1 : 0
)
