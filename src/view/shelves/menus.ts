/** What the menus of the team's list have about its groups. Where the server keeps none, there is nothing of it. */
import type { App } from '../acts'
import type { Rec } from '../logic/records'
import type { Entry, MenuShown } from '../menus/entries'

/** Of a session: what they call it, and the group that it is in. */
export function onShelves({ state, acts }: App, { key, id, note, shelf }: Rec): Entry[][] {
  const shelves = state.team.value?.shelves
  if (!shelves || !id) return []
  const own = shelves.find((one) => one.id === shelf)
  return [
    [{ label: '修改备注', act: () => acts.openShelfField({ kind: 'note', key, words: note ?? '' }) }],
    [
      ...shelves.filter((one) => one !== own).map((one): Entry => ({ label: `移至“${one.name}”`, act: () => acts.putInShelf(key, one.id) })),
      { label: '新建分组…', act: () => acts.openShelfField({ kind: 'shelf', id: null, key, words: '' }) },
      ...(own ? [{ label: `移出“${own.name}”`, act: () => acts.putInShelf(key, null) }] : [])
    ]
  ]
}

export function ofShelf({ state, acts }: App, id: string): MenuShown | null {
  const shelves = state.team.value?.shelves ?? []
  const at = shelves.findIndex((one) => one.id === id)
  if (at < 0) return null
  const { name, by, canChange = true } = shelves[at]
  const unlessOthers = canChange ? {} : { why: `这个分组是 ${by} 建的，只有 ${by} 和管理员能改名、删除` }
  return {
    label: name,
    groups: [
      [
        { label: '重命名分组', act: () => acts.openShelfField({ kind: 'shelf', id, words: name }), ...unlessOthers },
        ...(at > 0 ? [{ label: '上移', act: () => void acts.moveShelf(id, -1) }] : []),
        ...(at < shelves.length - 1 ? [{ label: '下移', act: () => void acts.moveShelf(id, 1) }] : [])
      ],
      [{ label: '删除分组…', act: () => acts.openDialog({ kind: 'removeShelf', id }), danger: true, ...unlessOthers }]
    ]
  }
}
