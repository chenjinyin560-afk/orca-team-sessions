/**
 * What the pages beside 会话 have at the worker: each in a folder of its own (`src/feishu` …), with one line in `PAGES`.
 * The names of its requests begin with its own, as `feishu.project.iterations`; what goes over the line to the panel is declared
 * in its folder, in a `protocol.ts` with `declare module 'orca' { interface PluginRequests { … } }`, as protocol.ts here does.
 */
import { chatNow } from '../chat-now'
import { cli } from '../cli'
import { feishu } from '../feishu'
import { knowledge } from '../knowledge'
import { orcaSide } from '../orca-side'
import type { Change } from '../protocol'
import { sessionCircle } from '../session-circle'
import { shelves } from '../shelves'
import { sideActs } from '../side-acts'
import { skills } from '../skills'
import type { Parts } from './parts'

/** What a page may do besides answering: tell the panels that it has something new, which they hear as a `PageChange`. */
export type Telling = { tell(about?: string): void }
export type WorkerPage = {
  name: string
  /** Begins it, once for as long as the plugin runs: hands `orca.panels.handle` its requests (`reading` and `changing` in answers.ts). */
  answer(parts: Parts & Telling): void
  /** What the team server sent to this person's Orca under a name that begins with that of the page: `live.send('user:…', 'feishu.project.changed', data)` there. */
  hear?(type: string, data: Record<string, unknown>, parts: Parts & Telling): void
  /** The team server is there, for the first time or again: of what it told until then, nothing was heard here. */
  back?(): void
  /**
   * What the team server asks this Orca to do, by its name, which begins with that of the page: `live.call('user:…', 'feishu.project.read', params)`
   * there. When it fails, the next computer of this person's is asked, unless it is a `BegunError` (begun.ts). `claim`: for what is not to be done twice, or not any
   * more; asked right before it is done, it fails when the server does not want it now (`mayStart` there).
   */
  calls?: Record<string, (params: Record<string, unknown>, parts: Parts & Telling, claim: () => Promise<unknown>) => Promise<unknown>>
  /** The plugin stops: what goes on by itself ends. */
  stop?(): void
}

const PAGES: WorkerPage[] = [feishu, knowledge, skills, sessionCircle, cli, orcaSide, sideActs, shelves, chatNow]

const pageOf = (name: string) => PAGES.find((page) => name.startsWith(`${page.name}.`))
const withTelling = (parts: Parts, page: string): Parts & Telling => ({
  ...parts,
  tell: (about) => parts.team.tell({ what: 'page', page, ...(about !== undefined && { about }) } satisfies Change)
})

export function answerPages(parts: Parts): void {
  for (const page of PAGES) page.answer(withTelling(parts, page.name))
  parts.team.whenHeard((type, data) => {
    const page = pageOf(type)
    page?.hear?.(type, data, withTelling(parts, page.name))
  })
}

/** What does a thing that the team server asks for; undefined when no page knows it. */
export function callOf(method: string, parts: Parts): ((params: Record<string, unknown>, claim: () => Promise<unknown>) => Promise<unknown>) | undefined {
  const page = pageOf(method)
  const call = page?.calls?.[method]
  return call && ((params, claim) => call(params, withTelling(parts, page!.name), claim))
}

/** The team server is there, or there again. */
export function pagesAreBack(): void {
  for (const page of PAGES) page.back?.()
}

export function stopPages(): void {
  for (const page of PAGES) page.stop?.()
}
