/**
 * The keys, and the back button of a mouse, that are for the session that is open. They come from anywhere in it, and
 * from the page itself, which has the focus after a press on something that takes none: so the page listens as a whole,
 * and before anything in it. As in Orca's chat, whatever is typed there goes into the box.
 */
import { useLayoutEffect, useRef } from '../lib/preact-htm.mjs'
import { isForBox, isToFind, OWN_KEYS, pageOf } from '../logic/keys'
import type { Field } from './composer'

type Session = {
  /** What scrolls: the conversation. */
  box: { current: HTMLElement | null }
  field: Field
  isFinding: boolean
  onFind(): void
  onFound(): void
  onBack(): void
}

const quietly = { preventScroll: true }

/** The box, or the conversation where nothing can be written: there the keys that turn pages work. */
const focusIn = ({ field, box }: Session) => (field.current ?? box.current)?.focus(quietly)

export function useSessionKeys(session: Session): void {
  const now = useRef(session)
  now.current = session

  // Who opens a session can write into it at once. Whoever is writing somewhere else goes on there.
  useLayoutEffect(() => {
    if (!document.activeElement?.matches(OWN_KEYS)) focusIn(now.current)
  }, [])

  useLayoutEffect(() => {
    /** Not while a dialog lies over it. */
    const isHere = (target: EventTarget | null): boolean => {
      const [pane, element] = [now.current.box.current!.closest('.pane')!, target as Element]
      return (pane.contains(element) || element.contains(pane)) && !document.querySelector('[aria-modal=true]')
    }
    /** What a key does here; null: nothing, it is for whatever has the focus. */
    const actOf = (event: KeyboardEvent): (() => void) | null => {
      const { box, field, isFinding, onFind, onFound } = now.current
      const [body, target] = [box.current!, event.target as Element]
      if (isToFind(event)) return onFind
      if (event.key === 'Escape' && !event.isComposing) {
        if (isFinding) return onFound
        // Out of what one is writing first. An empty box is nothing to leave: there it closes the session, as anywhere.
        return target === field.current && field.current.value !== '' ? () => body.focus(quietly) : null
      }
      const isFull = target === field.current && target.scrollHeight > target.clientHeight
      const page = target === field.current && !isFull ? pageOf(event) : 0
      return page === 0 ? null : () => { body.scrollTop += page * (body.clientHeight - 40) }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isHere(event.target)) return
      const act = actOf(event)
      if (act) {
        event.preventDefault()
        event.stopPropagation()
        return act()
      }
      // The key itself arrives in the box then, as the box has the focus by the time it is typed.
      if (isForBox(event) && !(event.target as Element).matches(OWN_KEYS)) now.current.field.current?.focus(quietly)
    }
    const onRelease = (event: MouseEvent) => {
      if (event.button !== 3 || !isHere(event.target)) return
      event.preventDefault()
      now.current.onBack()
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('mouseup', onRelease, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('mouseup', onRelease, true)
    }
  }, [])
}
