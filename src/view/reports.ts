/**
 * What goes wrong in the panel is told to the worker, and by that to the team's server, so that nobody has to take a picture
 * of it. It needs nothing of what is on the page, which may be what is broken. The worker takes out what is not to leave this
 * computer; here nothing is put in that somebody wrote: no title, no name, no words.
 */
import type { OrcaFrameApi } from 'orca/frame'
import { Steps } from '../../host/reports/steps.mjs'
import type { Code, Level, Noted } from '../reports/protocol'
import type { Clock } from './clock'
import type { State, Store } from './store'

/** A request that takes longer is told of. */
export const SLOW = 10_000
/** So long the panel may take until it shows what it opens with, or to draw anything. */
export const DRAWN_WITHIN = 2_000
/** The same once more is only counted for so long: an error while drawing comes back with everything that is drawn. */
const ONCE_IN = 10_000
/** While the worker does not take them, or Orca says that it is too much. */
const [AGAIN, MOST_KEPT] = [30_000, 30]
/** Orca takes 64 KB at once. */
const [MOST_TEXT, MOST_STACK] = [4_000, 12_000]
/** Chromium says it where something was measured again; nothing is wrong then. */
const MEANS_NOTHING = /^ResizeObserver loop/

export type About = { level?: Level; /** In front of what the error says. */ text?: string; ms?: number }
/** Something went wrong. `error`: what was thrown, whatever that is; null where nothing was. It never throws, and nobody has to wait for it. */
export type Note = (code: Code, error: unknown, about?: About) => void
export type Reports = {
  note: Note
  /** What was done, by its name alone. */
  step(what: string, ms?: number, ok?: boolean): void
  /** The same of a request, which is told of by itself where it took too long. */
  asked(name: string, ms: number, ok: boolean): void
  /** Hears what nobody caught, for as long as the page is there. @returns ends that */
  listen(window: Pick<Window, 'addEventListener' | 'removeEventListener'>): () => void
}

function saidBy(error: unknown): string {
  if (error === null || error === undefined) return ''
  const { name, message } = error as Error
  return typeof message === 'string' ? `${name}: ${message}` : String(error)
}

export function createReports(orca: Pick<OrcaFrameApi, 'plugin'>, clock: Clock): Reports {
  const steps = new Steps(clock.now)
  const lately = new Map<string, { more: number }>()
  let kept: Noted[] = []
  let isGoing = false

  const send = async () => {
    if (isGoing) return
    isGoing = true
    try {
      for (let next = kept[0]; next; next = kept[0]) {
        await orca.plugin.request('reports.note', next)
        kept = kept.filter((one) => one !== next)
      }
    } catch (error) {
      // A panel that was open while the plugin was put back to an older one has a worker that does not know it.
      if ((error as { code?: string }).code === 'unknown_method') kept = []
      else clock.later(AGAIN, () => void send())
    } finally {
      isGoing = false
    }
  }
  const keep = (noted: Noted) => {
    kept = [...kept, noted].slice(-MOST_KEPT)
    void send()
  }

  const note: Note = (code, error, { level = 'error', text = '', ms } = {}) => {
    try {
      const said = [text, saidBy(error)].filter(Boolean).join('：').slice(0, MOST_TEXT)
      const key = `${code} ${said}`
      const before = lately.get(key)
      if (before) return void before.more++
      const stack = (error as Error | null)?.stack
      const noted: Noted = { code, level, text: said, at: clock.now(), ...(typeof stack === 'string' && { stack: stack.slice(0, MOST_STACK) }), ...(ms !== undefined && { ms: Math.round(ms) }) }
      const once = { more: 0 }
      lately.set(key, once)
      clock.later(ONCE_IN, () => {
        lately.delete(key)
        if (once.more > 0) keep({ ...noted, at: clock.now(), times: once.more })
      })
      keep(level === 'error' ? { ...noted, trail: steps.list() } : noted)
    } catch {
      // What cannot be told of is not to be in the way as well.
    }
  }

  return {
    note,
    step: (what, ms, ok) => steps.add(what, ms, ok),
    asked(name, ms, ok) {
      steps.add(`panel.ask ${name}`, ms, ok)
      if (ms > SLOW) note('panel.slow', null, { level: 'warn', text: `${name} ${ok ? '答得慢' : '等了很久，没有成'}`, ms })
    },
    listen(window) {
      const failed = (event: Event) => {
        const { error, message = '', filename = '', lineno = 0, colno = 0 } = event as ErrorEvent
        if (MEANS_NOTHING.test(message)) return
        // Without the error itself, where it was is all there is.
        note('panel.uncaught', error ?? Object.assign(new Error(message), { stack: `Error\n    at ${filename}:${lineno}:${colno}` }))
      }
      const refused = (event: Event) => note('panel.uncaught', (event as PromiseRejectionEvent).reason, { text: '没有人接的 Promise' })
      window.addEventListener('error', failed)
      window.addEventListener('unhandledrejection', refused)
      return () => {
        window.removeEventListener('error', failed)
        window.removeEventListener('unhandledrejection', refused)
      }
    }
  }
}

/** Where in the panel somebody is, in the panel's own words. */
const placesIn = ({ page, halves, tab, inSettings, open, beside, dialog }: State): Record<string, string> => ({
  'panel.page': [page, page === 'sessions' ? tab : page === 'todo' ? '' : halves[page]].filter(Boolean).join(' '),
  'panel.settings': inSettings ? 'open' : 'closed',
  'panel.session': open ? 'open' : 'closed',
  'panel.beside': beside.at(-1)?.kind ?? 'closed',
  'panel.dialog': dialog?.kind ?? 'closed'
})

/** Notes where they go. @returns ends it */
export function followPlaces(store: Store, reports: Pick<Reports, 'step'>): () => void {
  let before = placesIn(store.get())
  reports.step(`panel.page ${before['panel.page']}`)
  return store.watch(() => {
    const now = placesIn(store.get())
    for (const [name, value] of Object.entries(now)) if (value !== before[name]) reports.step(`${name} ${value}`)
    before = now
  })
}
