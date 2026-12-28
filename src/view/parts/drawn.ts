/**
 * When the page is drawn: once whatever changed it is through, and never in the middle of that. What a part does as soon as
 * it is on screen (`useEffect`), Preact does at the latest when it draws something around that part, before anything else:
 * if a change drew the page at once, it was drawn in the middle of being drawn. That left pieces of a dialog behind that
 * nobody could take away, and went round for ever where a part asked for something each time.
 */

/** Drawn once for all that changes in one go. `stop`: not any more, also what was asked for already. */
export function drawnLater(draw: () => void): { ask(): void; stop(): void } {
  let [isAsked, isOver] = [false, false]
  return {
    ask() {
      if (isAsked) return
      isAsked = true
      queueMicrotask(() => {
        isAsked = false
        if (!isOver) draw()
      })
    },
    stop() { isOver = true }
  }
}

/** For what has to be on the page first: whoever has just changed something, and goes on with what is drawn from it. */
export const onceDrawn = (then: () => void): void => queueMicrotask(then)
