/**
 * One part of the panel that is drawn by itself: where something in it throws while it is drawn, that part alone says so and
 * can be opened again, and everything around it goes on.
 *
 * An error that nobody takes leaves Preact in the middle of the page. With the next change it begins a second page beside the
 * one that is on screen, below it and out of sight, and whatever is drawn from then on is drawn there: the tabs can still be
 * pressed, and under them there is nothing, on every page. So no error is to get out of `Frame`.
 */
import type { App } from '../acts'
import { html, useErrorBoundary, useRef, type Child } from '../lib/preact-htm.mjs'
import { Problem } from '../ui/states'

/** Where that is known, what goes wrong is written down, see reports.ts. */
type Noting = { note?: (code: 'panel.draw', error: unknown, about: { text: string }) => void }
const note = (app: App, error: unknown, part: string): void => (app as Noting).note?.('panel.draw', error, { text: part })

type Given = {
  app: App
  /** What it is called, on screen and in the log: words of ours alone, never a title or a name. */
  part: string
  /** What is drawn in it now. Once that is another one, it is tried anew. */
  of?: string
  /** The class of the element around it, which is thrown away with all that is left in it. Without one, that takes no part in how the page is laid out. */
  look?: string
  /** What is to be put back first, so that what broke it is not there again. @returns once what it shows was read anew */
  again?: () => unknown
  /** What stands around the words that say so, as the way back to the lists. */
  around?: (said: Child) => Child
  children?: Child
}

export function Safe({ app, part, of = '', look = 'safe', again, around = (said) => said, children }: Given) {
  const failedAt = useRef<string | null>(null)
  const [error, forget] = useErrorBoundary((thrown) => {
    failedAt.current = of
    note(app, thrown, part)
  })
  const isFailed = error !== undefined && failedAt.current === of
  // At once, and once more when it was read anew: what broke it can be in what was read before.
  const retry = async () => {
    const read = again?.()
    forget()
    await read
    forget()
  }
  // Another element for each of the two: of what was half drawn Preact does not know any more what is on the page.
  return html`<div key=${isFailed ? 'failed' : 'drawn'} class=${look}>${isFailed ? around(html`<${NotDrawn} part=${part} error=${error} retry=${retry} />`) : children}</div>`
}

const NotDrawn = ({ part, error, retry }: { part: string; error: unknown; retry: () => void }) => html`
  <${Problem} what=${`${part}没画出来`} why=${`插件自己出了错（${(error as Error | null)?.name ?? '不知道是哪一种'}），不是你点错了。`}><button class="btn sm" onClick=${retry}>重新打开</button><//>`

/** For a small thing that is asked of every page each time that the tabs are drawn: where one of them cannot say it, the tabs are there all the same. */
export function saidOr<T>(app: App, part: string, say: () => T, otherwise: T): T {
  try {
    return say()
  } catch (error) {
    note(app, error, part)
    return otherwise
  }
}
