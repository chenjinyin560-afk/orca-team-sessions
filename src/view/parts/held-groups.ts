/** The groups of a list as they are drawn: read anew, the same list keeps its rows where they are as long as somebody is at it. */
import { useRef } from '../lib/preact-htm.mjs'
import { heldGroups, type Group } from '../logic/groups'
import { useEngaged } from './engaged'

/**
 * @param contents what the list shows, see `contentsOf`: of another list, nothing is held
 * @param runs whether the session of this key runs
 * @returns `box` is for the element around the rows
 */
export function useHeldGroups(next: Group[], contents: string | null, runs: (key: string) => boolean): { box: { current: HTMLElement | null }; groups: Group[] } {
  const box = useRef<HTMLElement | null>(null)
  const isEngaged = useEngaged(box)
  const shown = useRef<{ of: string | null; groups: Group[] }>({ of: null, groups: [] })
  shown.current = { of: contents, groups: shown.current.of === contents ? heldGroups(shown.current.groups, next, isEngaged, runs) : next }
  return { box, groups: shown.current.groups }
}
