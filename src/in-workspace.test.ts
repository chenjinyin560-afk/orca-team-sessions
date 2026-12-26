/** Where a session works, as its owner knows the place: the workspace of Orca's, by the name it has there, or the folder that it was begun in. */
import { assert, test } from 'orca/testing'
import { spaceOf, workspaceOf, type Told } from './in-workspace'

const told = (name: string, folder: string, id?: string): Told => ({ name, project: 'web', branch: '', folder, ...(id && { id }) })
const THERE = [told('登录页', '/home/li/web', 'w1'), told('fix-login', '/home/li/web/.worktrees/fix-login', 'w2')]

test('a session goes by the workspace around it, the nearest, with the name that Orca has for it; also one that was begun further in', () => {
  assert.deepEqual(spaceOf({ folder: '/home/li/web' }, THERE), { name: '登录页', folder: '/home/li/web', project: 'web' })
  assert.deepEqual(spaceOf({ folder: '/home/li/web/packages/app' }, THERE), { name: '登录页', folder: '/home/li/web', project: 'web' })
  assert.deepEqual(spaceOf({ folder: '/home/li/web/.worktrees/fix-login' }, THERE), { name: 'fix-login', folder: '/home/li/web/.worktrees/fix-login', project: 'web' }, 'a worktree is a place of its own')
  assert.deepEqual(spaceOf({ workspaceId: 'w2' }, THERE), { name: 'fix-login', folder: '/home/li/web/.worktrees/fix-login', project: 'web' }, 'Orca says which one, and no folder')
})

test('one that is in no workspace goes by its folder, as that is called, on Windows too, and also where nobody says which workspaces there are', () => {
  assert.deepEqual(spaceOf({ folder: '/home/li/notes', workspaceId: null }, THERE), { name: 'notes', folder: '/home/li/notes' })
  assert.deepEqual(spaceOf({ folder: 'D:\\work\\报表' }, THERE), { name: '报表', folder: 'D:\\work\\报表' })
  assert.deepEqual(spaceOf({ folder: '/home/li/web' }, undefined), { name: 'web', folder: '/home/li/web' })
  assert.deepEqual(spaceOf({ folder: '/' }, []), { name: '/', folder: '/' })
})

test('nobody says where it is: then nothing is said, and it is in no workspace only where Orca says that', () => {
  assert.deepEqual([spaceOf({ workspaceId: null }, THERE), spaceOf({}, THERE), spaceOf({ folder: '' }, THERE)], [undefined, undefined, undefined])
  assert.deepEqual([workspaceOf({ workspaceId: null }, THERE), workspaceOf({}, THERE), workspaceOf({ folder: '/home/li/web' }, undefined)], [null, undefined, undefined])
})
