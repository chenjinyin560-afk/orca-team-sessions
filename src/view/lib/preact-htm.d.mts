/** What the panel uses of Preact and htm; see README.md beside this file for where `preact-htm.mjs` comes from. */

export type VNode = { type: unknown; props: Record<string, unknown>; key: unknown }
export type Child = VNode | string | number | boolean | null | undefined | Child[]

export function h(type: unknown, props?: object | null, ...children: Child[]): VNode
/** A template that becomes elements: what is put into it is text, never a piece of page. */
export const html: (strings: TemplateStringsArray, ...values: unknown[]) => VNode
export function render(tree: Child, parent: Element): void

export function useState<T>(initial: T | (() => T)): [T, (next: T | ((now: T) => T)) => void]
export function useReducer<S, A>(reducer: (state: S, action: A) => S, initial: S): [S, (action: A) => void]
export function useEffect(effect: () => void | (() => void), inputs?: readonly unknown[]): void
/** Runs right after the page was changed, before anything is painted: for moving the focus. */
export function useLayoutEffect(effect: () => void | (() => void), inputs?: readonly unknown[]): void
export function useRef<T>(initial: T): { current: T }
export function useMemo<T>(make: () => T, inputs: readonly unknown[]): T
/** Takes what is thrown while anything in this part is drawn; `caught` is called with it. @returns it, until it is let go by the second */
export function useErrorBoundary(caught?: (error: unknown) => void): [error: unknown, forget: () => void]
