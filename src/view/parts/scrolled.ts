/** What scrolls on the lists' side: one screen of it, at the place where this person left it (see places.ts). */
import type { App } from '../acts'
import type { Child } from '../lib/preact-htm.mjs'
import { html, useLayoutEffect, useRef } from '../lib/preact-htm.mjs'
import { contentsOf, type Screen } from '../places'
import { walkRows } from './rows'

/** So many pixels before the end of what there is, more of it is to come, so that nobody runs into the end. */
const NEAR = 600

/** To be given the screen as its `key`, so that each has a box of its own. `onNearEnd`: whoever scrolls comes near its end. What else is given goes to the box. */
export function Scrolled({ app: { state, acts }, screen, onNearEnd, children, ...rest }: { app: App; screen: Screen; onNearEnd?: () => void; children?: Child; [more: string]: unknown }) {
  const box = useRef<HTMLElement | null>(null)
  /** What was on it when it was drawn last. */
  const before = useRef<string | null>(null)
  const contents = contentsOf(state, screen)
  useLayoutEffect(() => {
    if (contents === null) return
    const isFirst = before.current === null
    before.current = contents
    // Opened for one of their blocks, the settings are at that one already.
    if (screen === 'settings' && state.settings.wanted) return
    box.current!.scrollTop = isFirst ? acts.placeOf(screen) : 0
  }, [contents])
  const onScroll = (event: Event) => {
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget as HTMLElement
    acts.scrolledTo(screen, scrollTop)
    if (scrollHeight - scrollTop - clientHeight < NEAR) onNearEnd?.()
  }
  return html`<div class="body" ref=${box} ...${rest} onKeyDown=${walkRows} onScroll=${onScroll}>${children}</div>`
}
