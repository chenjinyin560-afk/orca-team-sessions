/** The groups of a list as they are drawn: read anew, the same list keeps its rows where they are as long as somebody is at it. */
import { useRef } from '../lib/preact-htm.mjs'
import { heldGroups, type Group } from '../logic/groups'
import { useEngaged } from './engaged'

/**
 * @param contents what the list shows, see `contentsOf`: of another list, nothing is held
 * @param runs whether the session of this key runs
 * @param own groups that this person makes themselves: what they put into one, or take out, is seen at once, so each of these holds its rows by itself, and all of them are there, also with none
 * @returns `box` is for the element around the rows
 */
export function useHeldGroups(next: Group[], contents: string | null, runs: (key: string) => boolean, own: Group[] = []): { box: { current: HTMLElement | null }; groups: Group[]; own: Group[] } {
  const box = useRef<HTMLElement | null>(null)
  const isEngaged = useEngaged(box)
  const shown = useRef<{ of: string | null; groups: Group[]; own: Group[] }>({ of: null, groups: [], own: [] })
  const before = shown.current
  const heldAlone = (one: Group): Group => heldGroups(before.own.filter(({ name }) => name === one.name), [one], isEngaged, runs)[0] ?? { ...one, keys: [] }
  shown.current = before.of === contents ? { of: contents, groups: heldGroups(before.groups, next, isEngaged, runs), own: own.map(heldAlone) } : { of: contents, groups: next, own }
  return { box, groups: shown.current.groups, own: shown.current.own }
}
