/** For tests of the menus: a mouse with a right button and a wheel, the menu key, and a clipboard; what each does is told as a browser tells it. */
import { settle, wordsIn, type Page } from './kit'

type Types = { MouseEvent: typeof MouseEvent; PointerEvent: typeof PointerEvent; KeyboardEvent: typeof KeyboardEvent; WheelEvent: typeof WheelEvent; Event: typeof Event }
const typesOf = (page: Page) => page.root.ownerDocument.defaultView as unknown as Types
const elementOf = (page: Page, what: string | Element): Element => {
  const element = typeof what === 'string' ? page.find(what) : what
  if (!element) throw new Error(`Nothing on screen is “${what}”: ${page.text().slice(0, 600)}`)
  return element
}

/** Presses the right button. @returns whether the panel has a menu of its own there: otherwise it is for Orca to show one, or nobody */
export async function rightClick(page: Page, what: string | Element, { x = 0, y = 0 } = {}): Promise<boolean> {
  await press(page, what, 2)
  return askForMenu(page, what, { button: 2, clientX: x, clientY: y })
}

/** Only what the browser tells of it: a Mac's Ctrl+click, and the menu key where the browser itself knows that one, name no button. */
export async function askForMenu(page: Page, what: string | Element, how: MouseEventInit = {}): Promise<boolean> {
  const event = new (typesOf(page).MouseEvent)('contextmenu', { bubbles: true, cancelable: true, ...how })
  elementOf(page, what).dispatchEvent(event)
  await settle()
  return event.defaultPrevented
}

/** Only the press itself, with the left button if nothing else is said; what is focused by it, the test says. */
export async function press(page: Page, what: string | Element, button = 0): Promise<void> {
  elementOf(page, what).dispatchEvent(new (typesOf(page).PointerEvent)('pointerdown', { bubbles: true, cancelable: true, button }))
  await settle()
}

/** A key where the focus is. @returns whether the panel did something with it */
export async function type(page: Page, key: string, how: KeyboardEventInit = {}): Promise<boolean> {
  const event = new (typesOf(page).KeyboardEvent)('keydown', { key, bubbles: true, cancelable: true, ...how })
  page.root.ownerDocument.activeElement!.dispatchEvent(event)
  await settle()
  return event.defaultPrevented
}

export async function wheel(page: Page, what: string | Element): Promise<void> {
  elementOf(page, what).dispatchEvent(new (typesOf(page).WheelEvent)('wheel', { bubbles: true, deltaY: 40 }))
  await settle()
}

/** Another window has the focus now. */
export async function lookAway(page: Page): Promise<void> {
  const view = page.root.ownerDocument.defaultView!
  view.dispatchEvent(new (typesOf(page).Event)('blur'))
  await settle()
}

export const menuIn = (page: Page) => page.root.querySelector<HTMLElement>('[role=menu]')
/** The words of each entry of the open menu; none when there is no menu. */
export const entriesIn = (page: Page) => [...menuIn(page)?.querySelectorAll('[role=menuitem]') ?? []].map(wordsIn)

/** Opens the menu of a row and presses the entry that begins so. */
export async function chooseIn(page: Page, row: string | Element, words: string): Promise<void> {
  await rightClick(page, row)
  const entry = [...menuIn(page)?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? []].find((one) => wordsIn(one).startsWith(words))
  if (!entry || entry.disabled) throw new Error(`“${words}” cannot be chosen: ${entriesIn(page).join('、')}`)
  entry.click()
  await settle()
}

/** Stands in for the clipboard: what was selected when it was asked to be copied. */
export function clipboard(page: Page, works = true): { text: string | null } {
  const held: { text: string | null } = { text: null }
  const document = page.root.ownerDocument as Document & { execCommand(name: string): boolean }
  document.execCommand = (name) => {
    if (name === 'copy' && works) held.text = (document.activeElement as HTMLTextAreaElement).value
    return works
  }
  return held
}
