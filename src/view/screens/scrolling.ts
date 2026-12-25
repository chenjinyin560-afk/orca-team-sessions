/**
 * Where the reader of a conversation is, and keeping them there: at its end while more comes in, or where they read
 * back, whatever changes over it: an older page, something unfolded, a panel that is made narrower. The distances are
 * those of Orca's own chat.
 */
import type { Acts } from '../acts'
import { useLayoutEffect, useRef } from '../lib/preact-htm.mjs'
import type { Opened, Place } from '../opened'

/** Closer to the top than this, the page before is read, so that nobody runs into the top. */
const OLDER_FROM = 600
/**
 * So many pages are read one after the other by themselves: where they hold little that is not folded, there would be no
 * end of it. Whoever scrolls on or asks for more has the next ones read.
 */
const MOST_IN_A_ROW = 4

/** What stands at the upper edge of what is seen, and how much of its height is above that edge. */
type Held = { element: Element; part: number }
const topOf = (element: Element) => element.getBoundingClientRect().top
/** A panel that is put away has no height, and says nothing of where its reader is. */
const isSeen = (body: HTMLElement) => body.clientHeight > 0
/** How far the end of what can be scrolled is below what is seen. */
const fromEnd = (body: HTMLElement) => body.scrollHeight - body.scrollTop - body.clientHeight

/** @param below so many pixels below the upper edge */
function heldIn(body: HTMLElement, below = 0): Held | null {
  const edge = topOf(body) + below
  let element: Element | undefined
  for (let next: Element | undefined = body; next; next = [...next.children].find((child) => child.getBoundingClientRect().bottom > edge)) element = next
  if (!element || element === body) return null
  const { top, height } = element.getBoundingClientRect()
  return { element, part: height > 0 ? (edge - top) / height : 0 }
}

/** The turn at the upper edge, by its time, for whoever comes back to the session later. */
function placeOf(body: HTMLElement, held: Held | null): Place | null {
  const turn = held?.element.closest<HTMLElement>('[data-at]')
  return turn ? { at: Number(turn.dataset.at), offset: topOf(body) - topOf(turn) } : null
}

/** How far down these places are by now, as far as one can get there. A turn may have become part of another one since: it is the last that began by then. */
function topsOf(places: Place[], body: HTMLElement): number[] {
  const turns = [...body.querySelectorAll<HTMLElement>('[data-at]')]
  const [now, edge, end] = [body.scrollTop, topOf(body), Math.max(0, body.scrollHeight - body.clientHeight)]
  return places.map(({ at, offset }) => {
    const turn = turns.findLast((one) => Number(one.dataset.at) <= at)
    return turn ? Math.min(end, Math.max(0, now + topOf(turn) - edge + offset)) : now
  })
}

/** @param oldest names the oldest turn that is shown: another one, and an older page came above */
export function useScrolling({ opened, oldest, hasOlder, acts }: { opened: Opened; oldest: string; hasOlder: boolean; acts: Acts }) {
  const box = useRef<HTMLElement | null>(null)
  const now = useRef({ opened, hasOlder })
  now.current = { opened, hasOlder }
  /** Where the reader was when the page was drawn last: the oldest turn on it, how far from its end they were, and what they had before them. */
  const place = useRef<{ oldest: string; fromEnd: number; held: Held | null }>({ oldest: '', fromEnd: 0, held: null })
  /** Where the panel itself moved the conversation to last: getting there is not the reader's doing. */
  const ours = useRef(-1)
  /** The place that was gone to last, as `opened` asked for. */
  const wentTo = useRef<Place | null>(null)
  const inARow = useRef(0)
  /** The reader is opening or closing something: that is not to move them to the end, where they may be. */
  const isByHand = useRef(false)

  const note = (body: HTMLElement) => {
    Object.assign(place.current, { fromEnd: fromEnd(body), held: heldIn(body) })
    acts.readAt(placeOf(body, place.current.held))
  }
  const goTo = (body: HTMLElement, top: number) => {
    if (Math.abs(top - body.scrollTop) < 1) return
    body.scrollTop = top
    ours.current = body.scrollTop
  }

  /** Who is at the end stays there; who reads back keeps what is before them where it is. */
  const keep = (body: HTMLElement, isOlder: boolean) => {
    const { fromEnd: before, held } = place.current
    const end = Math.max(0, body.scrollHeight - body.clientHeight)
    if (now.current.opened.following.atNewest) goTo(body, end)
    else if (held?.element.isConnected) goTo(body, body.scrollTop + topOf(held.element) + held.part * held.element.getBoundingClientRect().height - topOf(body))
    else if (isOlder) goTo(body, Math.max(0, end - before))
  }

  /** Reads the page before when its reader comes near it, or when what was read does not fill what is seen. */
  const readOlder = () => {
    const body = box.current
    const { opened: { following, older, conversation }, hasOlder: isMore } = now.current
    if (!body || !isSeen(body) || !conversation.value || !isMore || older.reading || older.failure || older.waits || inARow.current === MOST_IN_A_ROW) return
    if (following.atNewest ? body.scrollHeight > body.clientHeight : body.scrollTop >= OLDER_FROM) return
    inARow.current++
    acts.readOlderPage()
  }

  useLayoutEffect(() => {
    const body = box.current
    const isOlder = oldest !== place.current.oldest && place.current.oldest !== ''
    place.current.oldest = oldest
    if (!body || !isSeen(body)) return
    if (opened.place && oldest && opened.place !== wentTo.current) {
      wentTo.current = opened.place
      // Not as the panel's own doing: a place at the very end is the end.
      body.scrollTop = topsOf([opened.place], body)[0]
      acts.moved({ kind: 'scrolled', fromEnd: fromEnd(body) })
    } else if (!isByHand.current) keep(body, isOlder)
    note(body)
    // Once this drawing is done: asking for a page draws again.
    void Promise.resolve().then(readOlder)
  })

  // The panel, and so every line in it, became wider or narrower, or the box to write in took some of the height.
  useLayoutEffect(() => {
    const body = box.current!
    const watcher = new (body.ownerDocument.defaultView!.ResizeObserver)(() => {
      if (!isSeen(body)) return
      keep(body, false)
      moved(body)
      readOlder()
    })
    watcher.observe(body)
    return () => watcher.disconnect()
  }, [])

  /** The reader is somewhere else now, whoever moved them. */
  const moved = (body: HTMLElement) => {
    note(body)
    acts.moved({ kind: 'scrolled', fromEnd: fromEnd(body) })
  }
  return {
    box,
    /** The time of the turn that is so far below the upper edge; null where nothing is drawn. */
    timeAt: (below: number): number | null => (box.current && placeOf(box.current, heldIn(box.current, below))?.at) ?? null,
    /** The nearest of these places over what is at the upper edge, or under it: one that leads somewhere else. */
    nearest(places: Place[], way: 'up' | 'down'): Place | undefined {
      const body = box.current!
      const tops = topsOf(places, body)
      return way === 'up' ? places.findLast((_, nth) => tops[nth] < body.scrollTop - 1) : places.find((_, nth) => tops[nth] > body.scrollTop + 1)
    },
    /** The reader asked for the page before. Where that holds little, those before it are read with it. */
    onOlder(): void {
      inARow.current = 0
      acts.showOlderPage()
    },
    onScroll(event: Event): void {
      const body = event.currentTarget as HTMLElement
      if (Math.abs(body.scrollTop - ours.current) < 1) {
        ours.current = -1
        note(body)
      } else {
        inARow.current = 0
        moved(body)
      }
      readOlder()
    },
    /** `change` opens or closes something by the reader's own hand: what is below it moves. Closed from far down in it, its beginning is in sight. */
    byHand(whole: HTMLElement, change: () => void): void {
      const body = box.current!
      isByHand.current = true
      change()
      isByHand.current = false
      const above = topOf(body) - topOf(whole)
      if (above > 0) body.scrollTop -= above
      moved(body)
    },
    /** Puts this in the middle of what is seen below `under`, unless it is in sight already; also in a box that scrolls by itself. */
    bringUp(range: Range, under: number): void {
      const body = box.current
      if (!body) return
      const middle = ({ top, bottom }: DOMRect) => (top + bottom) / 2
      for (let around = range.startContainer.parentElement; around && around !== body; around = around.parentElement) {
        if (around.scrollHeight > around.clientHeight && around.classList.contains('code')) around.scrollTop += middle(range.getBoundingClientRect()) - middle(around.getBoundingClientRect())
      }
      const [found, seen] = [range.getBoundingClientRect(), body.getBoundingClientRect()]
      if (found.top < seen.top + under || found.bottom > seen.bottom) body.scrollTop += middle(found) - (seen.top + under + seen.bottom) / 2
      moved(body)
    }
  }
}
