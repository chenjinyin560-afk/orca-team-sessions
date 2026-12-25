/** The panel's page: reads where this person was last time, asks the worker for what is shown first, and draws it. */
import type { OrcaFrameApi } from 'orca/frame'
import { createActs, type Acts } from './acts'
import { createAsker } from './ask'
import { realClock, stoppable, type Clock } from './clock'
import { createKeeper } from './kept'
import { html, render } from './lib/preact-htm.mjs'
import { drawnLater } from './parts/drawn'
import { createReports, DRAWN_WITHIN, followPlaces } from './reports'
import { Frame } from './screens/frame'
import { sightOf } from './sight'
import { createStore, initialState, type Store } from './store'
import { createUnsentKeeper } from './unsent'

/** `stop` ends it as closing its page does: it draws and hears nothing more, and what it was to do later is called off. */
export type Panel = { store: Store; acts: Acts; started: Promise<void>; stop(): void }

/** Draws the panel into `root`. `clock` is the real one unless a test brings its own. */
export function start(root: Element, orca: OrcaFrameApi, clock: Clock = realClock): Panel {
  const time = stoppable(clock)
  const reports = createReports(orca, time)
  const unlisten = reports.listen(root.ownerDocument.defaultView!)
  /** What was begun then took so long that somebody looked at nothing. */
  const sinceThen = (began: number, text: string) => {
    const ms = time.now() - began
    if (ms > DRAWN_WITHIN) reports.note('panel.slow', null, { level: 'warn', text, ms })
  }
  const store = createStore(initialState(time.now()))
  const sight = sightOf(root.ownerDocument)
  const acts = createActs(store, createAsker(orca, time, reports.asked), createKeeper(orca, time), createUnsentKeeper(orca, time.wait), time, sight)
  const draw = () => {
    const began = time.now()
    render(html`<${Frame} app=${{ state: store.get(), acts, note: reports.note }} />`, root)
    sinceThen(began, '画了很久')
  }
  const drawing = drawnLater(draw)
  const unwatch = store.watch(drawing.ask)
  const unfollow = followPlaces(store, reports)
  const unhear = orca.plugin.on('changed', acts.hear)
  // The worker makes sure that it is this panel before anything goes out from it: see src/cli/known-panels.ts.
  const unhearHello = orca.plugin.on('cli.hello', (hello) => void orca.plugin.request('cli.greet', hello).catch(() => {}))
  const unwatchSight = sight.watch(acts.sightChanged)
  const unwatchLeaving = sight.watchLeaving(acts.keepNow)
  draw()
  // Until it is known who this person is, or why not, there is nothing to look at.
  const opened = time.now()
  const unwait = store.watch(() => {
    const { value, failure } = store.get().status
    if (!value && !failure) return
    unwait()
    sinceThen(opened, '打开以后很久才有东西看')
  })
  return {
    store, acts, started: acts.start(),
    stop() {
      acts.stop()
      time.stop()
      unwatch()
      unwait()
      unfollow()
      unlisten()
      drawing.stop()
      unhear.dispose()
      unhearHello.dispose()
      unwatchSight()
      unwatchLeaving()
      render(null, root)
    }
  }
}

// In Orca, the page has `orca` before any of this runs. A test has none, and calls `start` with its own.
const page = globalThis as { orca?: OrcaFrameApi; document?: Document }
if (page.orca && page.document) start(page.document.getElementById('root')!, page.orca)
