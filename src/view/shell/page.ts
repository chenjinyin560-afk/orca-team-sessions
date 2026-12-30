/**
 * What a page of the panel is made of. 待办 and 会话 are the panel's own. Each other one is a folder beside this, whose `index.ts`
 * describes it with `definePage`, and which has one line in `pages.ts`; nothing else in the panel names it.
 *
 * Its state is its own: nobody else looks into it, and it is drawn again with every change. Its styles go into a file of
 * its own folder, with one line in `index.html`, each class beginning with the page's name.
 */
import type { Handing } from '../../hand-to-session'
import type { Change } from '../../protocol'
import type { App } from '../acts'
import type { Asker } from '../ask'
import type { Clock } from '../clock'
import { html, type Child } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import type { MenuShown } from '../menus/entries'
import type { First } from '../first-steps/steps'
import type { Notice, State, Store } from '../store'
import type { TodoRow } from '../todo/rows'
import type { Row } from './todo'

export type PageId = 'feishu' | 'knowledge' | 'skills'
/** The page on screen, by the tabs on top. */
export type Shown = 'todo' | 'sessions' | PageId
/** What is open beside the lists, in the place where a session is otherwise: `kind` and `id` are the page's own words for it. A row that opens it has `keyOfBeside` of it as its `data-key`, and gets the focus back. `by`: another page draws it, whose words these are then, as what is done beside 待办. */
export type Beside = { page: Shown; kind: string; id: string; by?: PageId }
export const keyOfBeside = ({ page, kind, id }: Beside): string => `${page} ${kind} ${id}`
/** One of the parts of a page that its switch chooses between, under the tabs. */
export type Half = { id: string; name: string; hasDot?: boolean; /** So many things wait there for this person. */ count?: number }
/** What a page changed at the worker, or heard from the server there; `about` is the page's own word for it. */
export type PageChange = Extract<Change, { what: 'page' }>

/** What a page may have the panel do around it. */
export type Around = {
  /** To a page, and to one of its halves; without one, to the half that was on screen last. */
  showPage(page: Shown, half?: string): void
  /** Opens it beside the lists of its page, in the place of whatever was open there; from 待办, closing it leads back to that. `deeper`: over what is open, which is there again when this is closed. */
  openBeside(beside: Beside, deeper?: boolean): void
  closeBeside(): void
  /** A session, by the key of its record (`keyOf` in logic/records.ts), or by what the server calls it: in Orca itself, see in-orca.ts. One that opens in the panel lies over what is open beside the lists, on the page that is on screen. */
  openSession(key: string): void
  /** 交给会话: it stands in the box, over what is open beside the lists, until this person sends it; see `src/hand-to-session.ts`. @returns whether it got there */
  handToSession(handing: Handing): Promise<boolean>
  /** The page's own dialog; `about` is given to it. */
  openPageDialog(page: PageId, kind: string, about?: unknown): void
  closeDialog(): void
}

/** What a page is given to work with. */
export type Needs<S> = {
  get(): S
  /** Nothing is changed any more once this person is not in the team. */
  set(change: Partial<S> | ((now: S) => Partial<S>)): void
  ask: Asker['ask']
  /** The same for what is shown as soon as it is opened: what was read the last time is there meanwhile. */
  askWithLast: Asker['askWithLast']
  /** Opens an address in the browser. */
  openLink: Asker['openLink']
  clock: Clock
  /** Says it on top of the panel. What went well goes away by itself, anything else stands there until it is read. `command`: what this person has to run themselves, to be copied; a page has no `job`. */
  tell(tone: Notice['tone'], text: string, job?: undefined, command?: string): void
  /** The same of what is on screen just then: it goes away with that, see said-here.ts. */
  tellHere(tone: Notice['tone'], text: string): void
  /** All that the panel knows. A page only reads it. */
  panel(): State
  /** Whether this page is on screen now. What is not on screen is not read: see `read`. */
  isShown(): boolean
  around: Around
}
/** What a page is given in the dialog about sharing. `isRead`: what was chosen there, which goes with the sharing as `Access` has it; undefined as long as nothing was. */
export type InSharing = { rec: Rec; isRead: boolean | undefined; isLocked: boolean; setRead: (isRead: boolean) => void }
/** What a page has of its own when it is drawn. */
export type Own<S, A> = { state: S; acts: A }
type Drawn<S, A, More = object> = (given: { app: App; own: Own<S, A>; half: string } & More) => Child

export type PageDef<S extends object, A> = {
  id: PageId
  /** As its tab says. */
  name: string
  /** The block of the server that it needs, by its name there (`server/blocks.mjs`). A server that has none, or has it turned off, does not show the page. */
  block: string
  /** What the switch chooses between, for whoever cannot see it. */
  label: string
  /** The first is on screen until another one was chosen; none: no switch, as where something else takes its place. */
  halves(own: Own<S, A>): Half[]
  initial: S
  /** What of its state is there again after Orca was started anew. Never a password or a login. */
  kept?: (keyof S & string)[]
  /** What can be done on it. */
  createActs(needs: Needs<S>): A
  /** Reads what is on screen: when the page or another half comes there, when the panel is seen again, and when the server is back; and with `isAsked` when somebody presses 刷新, who is not to get what was read a moment ago. */
  read?(own: Own<S, A>, half: string, isAsked: boolean): unknown
  /** Reads what its dots and its rows in 待办 are made of, whatever is on screen: when the panel opens or is seen again. Together with the other pages, so only a little. */
  readTodo?(own: Own<S, A>): unknown
  /** Called while the panel is in sight, whether the page is on screen or not. */
  hear?(own: Own<S, A>, change: PageChange): void
  /** Whether there is something new there: a dot on its tab. Not for what it has in 待办, which is counted there. */
  hasDot?(own: Own<S, A>): boolean
  /** What it has for 待办: see todo/rows.ts. */
  todo?(own: Own<S, A>, app: App): TodoRow[]
  rows?(own: Own<S, A>, app: App): Row[]
  /** What somebody who is new here can do first on it, as signing in: see first-steps/steps.ts. null while it is not known whether they did. */
  first?(own: Own<S, A>, app: App): First | null

  /** The menu of one of its things, by the page's own word for that, which the thing says with `menuOn({ kind: 'page', page, what })`; null once it is gone. */
  menu?(own: Own<S, A>, app: App, what: string): MenuShown | null

  /** Its switch stands over both sides, as each part of it is a page of its own; else over the list. */
  isAcross?: true
  /** Which of its halves a thing belongs to that it opens beside the lists, by its kind: that one comes on screen with it, wherever it was opened from. */
  halfOf?(kind: string): string
  /**
   * What it has in the settings of the panel, as a login: a section there, with `name` for whoever is sent to it. `half`: what
   * the page calls that way; whoever asks for this half of the page comes to the settings. `needsLook`: something is to be done there.
   */
  settings?: { name: string; half: string; needsLook?(own: Own<S, A>): boolean; read?(own: Own<S, A>): unknown; Section: Drawn<S, A> }

  /** Beside the switch, on its right: a button or two. */
  Tools?: Drawn<S, A>
  /** Under the switch; stays while the page scrolls. */
  Head?: Drawn<S, A>
  Body: Drawn<S, A>
  /** Under what scrolls, and always in sight: what is chosen or changed on the page, and the buttons for that (`SaveBar` in ui/form.ts). */
  Foot?: Drawn<S, A>
  /** What is open beside the lists; it draws the head with its way back, too (`BesideHead` in beside.ts). */
  Beside?: Drawn<S, A, { beside: Beside }>
  Dialog?: Drawn<S, A, { kind: string; about: unknown }>
  /** What it has to say about one session, on the page of that, under what was said there. */
  OnSession?: Drawn<S, A, { rec: Rec }>
  /** What there is to know, and to choose, before one of this person's sessions is for the whole team; in the dialog about that. */
  OnSharing?: Drawn<S, A, InSharing>
}

/**
 * For a page that is made of parts by different hands, as 飞书 is: what one of them is given to work with. Its state is one
 * entry of the page's, and it sees no other.
 */
export function needsOf<S extends object, K extends keyof S>(needs: Needs<S>, name: K): Needs<S[K]> {
  return {
    ...needs,
    get: () => needs.get()[name],
    set: (change) => needs.set((all) => ({ [name]: { ...all[name], ...(typeof change === 'function' ? change(all[name]) : change) } } as Partial<S>))
  }
}

/** What the panel gives to all pages. */
export type Panel = { store: Store; asker: Asker; clock: Clock; tell: Needs<object>['tell']; tellHere: Needs<object>['tellHere']; isShown(page: PageId): boolean; around: Around }
/** A page once the panel has begun it. What is its own is only known inside. */
export type Started = Pick<PageDef<object, object>, 'id' | 'name' | 'block' | 'label' | 'isAcross' | 'halfOf'> & {
  halves(state: State): Half[]
  hasDot(state: State): boolean
  todo(app: App): TodoRow[]
  rows(app: App): Row[]
  first(app: App): First | null
  read(half: string, isAsked: boolean): Promise<unknown>
  /** What it has in the settings; null: nothing. */
  settings: { name: string; half: string; needsLook(state: State): boolean; read(): Promise<unknown>; draw(app: App): Child } | null
  readTodo(): Promise<unknown>
  /** Lets go of what is there again after Orca was started anew. What was read, and what was written, stays. */
  forget(): void
  hear(change: PageChange): void
  menu(app: App, what: string): MenuShown | null
  tools(app: App, half: string): Child
  head(app: App, half: string): Child
  body(app: App, half: string): Child
  foot(app: App, half: string): Child
  beside(app: App, half: string, beside: Beside): Child
  dialog(app: App, half: string, kind: string, about: unknown): Child
  onSession(app: App, rec: Rec): Child
  onSharing(app: App, sharing: InSharing): Child
}
export type Page = Pick<Started, 'id' | 'name' | 'block'> & { kept: string[]; initial: object; start(panel: Panel): Started }

export function definePage<S extends object, A>(def: PageDef<S, A>): Page {
  const { id, name, block, label, isAcross, halfOf, settings } = def
  const stateIn = ({ pageStates }: State): S => ({ ...def.initial, ...pageStates[id] })
  return {
    id, name, block, kept: def.kept ?? [], initial: def.initial,
    start({ store, asker, clock, tell, tellHere, isShown, around }) {
      const isIn = () => Boolean(store.get().status.value?.me)
      const acts = def.createActs({
        get: () => stateIn(store.get()),
        set(change) {
          if (!isIn()) return
          store.set((all) => {
            const now = stateIn(all)
            return { pageStates: { ...all.pageStates, [id]: { ...now, ...(typeof change === 'function' ? change(now) : change) } } }
          })
        },
        ask: asker.ask, askWithLast: asker.askWithLast, openLink: asker.openLink, clock, tell, tellHere, panel: store.get, isShown: () => isShown(id), around
      })
      const ownIn = (state: State): Own<S, A> => ({ state: stateIn(state), acts })
      const now = () => ownIn(store.get())
      const draw = (Part: unknown, app: App, half: string, more: object = {}): Child => (Part ? html`<${Part} app=${app} own=${ownIn(app.state)} half=${half} ...${more} />` : null)
      return {
        id, name, block, label, isAcross, halfOf,
        halves: (state) => def.halves(ownIn(state)),
        hasDot: (state) => def.hasDot?.(ownIn(state)) ?? false,
        todo: (app) => def.todo?.(ownIn(app.state), app) ?? [],
        rows: (app) => def.rows?.(ownIn(app.state), app) ?? [],
        first: (app) => def.first?.(ownIn(app.state), app) ?? null,
        read: async (half, isAsked) => def.read?.(now(), half, isAsked),
        readTodo: async () => def.readTodo?.(now()),
        settings: settings ? { name: settings.name, half: settings.half, needsLook: (state) => settings.needsLook?.(ownIn(state)) ?? false, read: async () => settings.read?.(now()), draw: (app) => draw(settings.Section, app, '') } : null,
        forget: () => store.set(({ pageStates }) => ({ pageStates: { ...pageStates, [id]: Object.fromEntries(Object.entries(pageStates[id] ?? {}).filter(([name]) => !(def.kept as string[] | undefined)?.includes(name))) } })),
        hear: (change) => def.hear?.(now(), change),
        menu: (app, what) => def.menu?.(ownIn(app.state), app, what) ?? null,
        tools: (app, half) => draw(def.Tools, app, half),
        head: (app, half) => draw(def.Head, app, half),
        body: (app, half) => draw(def.Body, app, half),
        foot: (app, half) => draw(def.Foot, app, half),
        beside: (app, half, beside) => draw(def.Beside, app, half, { beside }),
        dialog: (app, half, kind, about) => draw(def.Dialog, app, half, { kind, about }),
        onSession: (app, rec) => draw(def.OnSession, app, '', { rec }),
        onSharing: (app, sharing) => draw(def.OnSharing, app, '', sharing)
      }
    }
  }
}
