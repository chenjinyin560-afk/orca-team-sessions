/**
 * In which workspace a session from Feishu begins.
 * Against: “先选一个工作区：不知道这件事是哪个项目的”, said to somebody in Feishu, where nobody can choose one.
 */
import { assert, test } from 'orca/testing'
import type { WorkspaceChoice } from '../../protocol'
import type { Parts } from '../../worker/parts'
import { BeginWhere } from './begin-where'

const at = (id: string, about: Partial<WorkspaceChoice> = {}): WorkspaceChoice => ({ id, name: id, project: 'web', branch: 'main', computer: '我的电脑', ready: true, here: true, ...about })
const home = at('home', { name: 'Home', project: 'Home', branch: '' })
/** `last`: where this person began something last. */
function where(workspaces: WorkspaceChoice[], last: string | null = null) {
  const kept = new Map<string, unknown>()
  const parts = {
    orca: { storage: { get: async (key: string) => kept.get(key) ?? null, set: async (key: string, value: unknown) => { kept.set(key, value) } } },
    computers: { workspaces: async () => workspaces }, hands: { usual: async () => ({ workspace: last && { id: last, name: last } }) }
  } as unknown as Pick<Parts, 'orca' | 'computers' | 'hands'>
  return new BeginWhere(parts)
}
const now = async (one: BeginWhere) => (await one.all()).workspaceId

test('it is the one that was chosen for it; before that the one that was used last; and without either, the folder of Orca’s that is in no project', async () => {
  const all = [at('shop'), at('web'), at('notes', { project: 'notes', branch: '' }), home]
  const one = where(all, 'web')
  assert.equal(await now(one), 'web')
  await one.keep('shop')
  assert.equal(await now(one), 'shop')
  assert.equal(await now(where(all)), 'home')
  assert.equal(await now(where([at('shop'), at('web')])), 'shop', 'any is better than an answer that nobody in Feishu can do anything about')
  assert.equal(await now(where([])), null)
})

test('the chosen one is gone, or its computer is not connected: it is another one, and that one cannot be chosen', async () => {
  const all = [at('shop'), at('far', { ready: false })]
  const one = where(all)
  await one.keep('shop')
  all.splice(0, 1, at('web'))
  assert.equal(await now(one), 'web')
  await assert.rejects(one.keep('far'), /没有连上/)
})
