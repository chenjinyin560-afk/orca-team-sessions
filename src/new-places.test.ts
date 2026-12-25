/** Folders of a project that Orca does not have: found by the sessions that were in them, and added only when somebody goes on there. Orca, Git and the computer are stand-ins. */
import { homedir } from 'node:os'
import type { OrcaWorkerApi } from 'orca/worker'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { NewPlaces } from './new-places'
import { wayInto } from './places'

const HERE = { id: 'here', kind: 'worktree', name: 'here', path: '/orca/web', branch: 'main', hostId: 'local' }

/** `did`: what Orca's command was asked to do. `repositories`: the folders that Git knows as the top of one. */
async function mount({ repositories = [] as string[], gone = [] as string[], refuses = false } = {}) {
  const did: string[][] = []
  const host = mockHost()
  host.respond('workspace.list', () => ({ truncated: false, workspaces: [HERE, ...did.map((words, nth) => ({ ...HERE, id: `added-${nth}`, path: words[3] }))] }))
  const computer = {
    hasFolder: async (folder: string) => !gone.includes(folder),
    isMounted: async (folder: string) => folder === '/mnt/disk',
    git: async (folder: string, what: string) => {
      const top = repositories.filter((one) => wayInto(one, folder) !== null).toSorted((a, b) => b.length - a.length)[0] ?? ''
      return what === 'rev-parse' ? top : top && '修/登录'
    },
    askOrca: async (...words: string[]) => {
      if (refuses) throw new Error('no')
      did.push(words)
      return {}
    }
  } as unknown as ConstructorParameters<typeof NewPlaces>[1]
  let places!: NewPlaces
  await mountWorker({ default: (orca: OrcaWorkerApi) => { places = new NewPlaces(orca, computer) } }, { host })
  return { places, did }
}
/** Sessions as the program on the computer tells of them, the newest first. */
const inFolders = (...folders: (string | undefined)[]) => folders.map((folder, nth) => ({ id: `${nth}`, project: 'web', folder })) as unknown as Parameters<NewPlaces['of']>[1]

test('9 号：the folders of a project are those that its sessions were in, all of the repository for one that was further inside, each once and the one used last first', async () => {
  const { places, did } = await mount({ repositories: ['/code/我的 web', '/code/it\'s web'] })
  const sessions = [...inFolders('/code/我的 web/packages/app', '/notes/web', '/code/我的 web', undefined, '/code/it\'s web'), { ...inFolders('/code/api')[0], project: 'api' }]
  assert.deepEqual(await places.of('web', sessions, ['/orca/web']), [
    { id: 'new:/code/我的 web', folder: '/code/我的 web', branch: '修/登录' },
    { id: 'new:/notes/web', folder: '/notes/web', branch: '' },
    { id: 'new:/code/it\'s web', folder: '/code/it\'s web', branch: '修/登录' }
  ])
  assert.deepEqual(did, [], 'to look for them adds nothing')
})

test('9 号：none that is gone, that Orca has already, or that is all of a home folder or a disk; and no more than three', async () => {
  const { places } = await mount({ repositories: [homedir(), '/orca/web'], gone: ['/code/gone'] })
  // Whoever has their home folder in Git: the top of what a session was in is all of that.
  assert.deepEqual(await places.of('web', inFolders('/code/gone', '/orca/web/packages/app', homedir(), `${homedir()}/web`, '/', '/mnt/disk'), ['/orca/web']), [])
  const many = await places.of('web', inFolders('/a/web', '/b/web', '/c/web', '/d/web'), [])
  assert.deepEqual(many.map(({ folder }) => folder), ['/a/web', '/b/web', '/c/web'])
})

test('9 号：one is added when a session goes on there, as that very folder, and not a second time; where that cannot be, it is said which one and why', async () => {
  const { places, did } = await mount({ gone: ['/code/我的 web/.git', '/code/gone'] })
  const first = await places.added('new:/code/我的 web')
  assert.deepEqual([first.workspace.id, first.folder], ['added-0', '/code/我的 web'])
  assert.equal((await places.added('new:/code/我的 web')).workspace.id, 'added-0')
  assert.deepEqual(did, [['repo', 'add', '--path', '/code/我的 web', '--kind', 'folder']])
  // Orca has a folder around it: another place, in which the agent would work on other files.
  assert.equal((await places.added('new:/orca/web/packages/app')).workspace.id, 'added-1')
  await assert.rejects(places.added('new:/code/gone'), /^Error: 文件夹 \/code\/gone 不在了，可能删掉、改名或者挪走了$/)
  const refused = await mount({ refuses: true })
  await assert.rejects(refused.places.added('new:/code/web'), /Orca 没有加上文件夹 \/code\/web。到 Orca 左边栏里自己添加它/)
})
