/**
 * For tests of scrolling: gives the conversation of the open session heights, as only a real page has them, so that it
 * can be scrolled and says so, and lets the test make the panel narrower. What lies in a turn is where the turn is.
 */
import { settle, type Page } from './kit'

export type Ruler = {
  /** The height of what is seen, and of one turn: make the turns higher, and the panel is narrower. */
  seen: number
  turn: number
  readonly top: number
  readonly end: number
  /** Its reader scrolls to there. */
  scroll(top: number): Promise<void>
  /** What is at the upper edge: the words of that turn, and how far the edge is below its beginning. */
  atEdge(): [words: string | undefined, below: number]
  /** The panel became wider or narrower. */
  resized(): Promise<void>
  /** Everything has no size again. */
  putAway(): void
}

export function ruler(page: Page): Ruler {
  const view = page.root.ownerDocument.defaultView as unknown as { ResizeObserver: unknown; Event: typeof Event }
  /** Where the page's elements have a property from. */
  const owner = (name: string): object => {
    let one: object = page.root
    while (!Object.hasOwn(one, name)) one = Object.getPrototypeOf(one)
    return one
  }
  const names = ['clientHeight', 'scrollHeight', 'scrollTop', 'getBoundingClientRect']
  const before = names.map((name) => [owner(name), name, Object.getOwnPropertyDescriptor(owner(name), name)!] as const)
  const watchers = new Set<() => void>()
  const tops = new WeakMap<Element, number>()
  const isBody = (element: Element) => element.matches('.talk .body')
  const body = () => page.root.querySelector<HTMLElement>('.talk .body')!
  const heightOf = (child: Element) => (child.matches('.turn') ? now.turn : child.matches('.older') ? 32 : child.matches('.newline') ? 24 : 0)
  const all = (element: Element) => [...element.children].reduce((sum, child) => sum + heightOf(child), 0)

  view.ResizeObserver = class {
    readonly #tell: () => void
    constructor(tell: () => void) { this.#tell = tell }
    observe() { watchers.add(this.#tell) }
    disconnect() { watchers.delete(this.#tell) }
  }
  const has = (name: string, property: PropertyDescriptor) => Object.defineProperty(owner(name), name, { configurable: true, ...property })
  has('clientHeight', { get(this: Element) { return isBody(this) ? now.seen : 0 } })
  has('scrollHeight', { get(this: Element) { return isBody(this) ? Math.max(all(this), now.seen) : 0 } })
  has('scrollTop', {
    get(this: Element) { return Math.min(tops.get(this) ?? 0, Math.max(0, this.scrollHeight - this.clientHeight)) },
    set(this: Element, top: number) {
      const [was, is] = [this.scrollTop, Math.max(0, Math.min(top, this.scrollHeight - this.clientHeight))]
      tops.set(this, is)
      // A real page tells of it a moment later, whoever moved it.
      if (was !== is) setTimeout(() => this.dispatchEvent(new view.Event('scroll')), 0)
    }
  })
  has('getBoundingClientRect', {
    value(this: Element) {
      const at = (top: number, height: number) => ({ top, height, bottom: top + height, left: 0, right: 100, width: 100 })
      const around = this.closest('.talk .body')
      if (!around) return at(0, 0)
      if (this === around) return at(0, now.seen)
      let child: Element = this
      while (child.parentElement !== around) child = child.parentElement!
      const over = [...around.children].slice(0, [...around.children].indexOf(child))
      return at(over.reduce((sum, one) => sum + heightOf(one), -around.scrollTop), heightOf(child))
    }
  })

  const now: Ruler = {
    seen: 400, turn: 100,
    get top() { return body().scrollTop },
    get end() { return body().scrollHeight - body().clientHeight },
    async scroll(top) {
      body().scrollTop = top
      await settle()
    },
    atEdge() {
      const turn = [...body().querySelectorAll('.turn')].find((one) => one.getBoundingClientRect().bottom > 0)
      return [turn?.querySelector('.words')?.textContent ?? undefined, 0 - (turn?.getBoundingClientRect().top ?? 0)]
    },
    async resized() {
      for (const tell of [...watchers]) tell()
      await settle()
    },
    putAway() {
      for (const [from, name, property] of before) Object.defineProperty(from, name, property)
    }
  }
  return now
}
