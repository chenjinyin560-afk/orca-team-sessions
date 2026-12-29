/** Where a session goes on whose folder is gone, and that this is done once. Orca, the program on the computer and what opens sessions are stand-ins. */
import { assert, test } from 'orca/testing'
import { MovesOn } from './moves-on'
import { NoWayInError } from './session-opener'

const at = (id: string, path: string, project: string, hostId: string | null = 'local') => ({ id, path, project, name: id, hostId })
const ALL = [at('there', '/srv/web', 'web', 'ssh:box'), at('shop', '/work/shop', 'shop'), at('main', '/work/web', 'web')]

/** `like`: the folder in which it can go on. */
function play({ like = '/work/web' as string | null, all = ALL, inFront = 'shop' as string | null } = {}) {
  const did: unknown[][] = []
  const movesOn = new MovesOn({
    orca: { host: { call: async (what: string) => (what === 'workspace.list' ? { workspaces: all } : inFront && { workspaceId: inFront }) }, log: () => {} } as never,
    team: {
      placeLike: async (id: string, folders: string[]) => { did.push(['like', id, folders]); return like },
      moveTo: async (id: string, folder: string | null, place: string) => { did.push(['move', id, folder, place]); return { goesOnIn: 'codex:new', said: `现在在 ${place} 里接着做` } }, tell: (what: object) => did.push(['tell', what])
    } as never,
    opener: {
      needsPlace: async () => true,
      openBehind: async (agent: string, id: string, find: () => Promise<unknown>) => { did.push(['behind', agent, id, await find()]); return true }
    } as never
  })
  return { did, movesOn }
}
const names = (did: unknown[][]) => did.map(([what]) => what)

test('words have it go on in the workspace of its repository on this computer, behind whatever is in front; once for all that write meanwhile', async () => {
  const { did, movesOn } = play()
  const both = await Promise.all([movesOn.forWords('codex:old'), movesOn.forWords('codex:old')])
  assert.deepEqual(both[0], { goesOnIn: 'codex:new', isInChat: true })
  assert.deepEqual([both[1], names(did).filter((what) => what === 'move').length], [both[0], 1])
  assert.deepEqual(did.slice(0, 3), [['like', 'codex:old', ['/work/shop', '/work/web']], ['move', 'codex:old', '/work/web', 'web · main'], ['tell', { what: 'agents' }]])
  assert.deepEqual(did[3], ['behind', 'codex', 'new', { workspaceId: 'main', isOpen: false }])
})

test('where Orca has no workspace of its repository, words do not get in, and nothing is written; its owner is asked to press', async () => {
  const { did, movesOn } = play({ like: null })
  assert.equal(await movesOn.needsOwner('old'), true)
  const why = await movesOn.forWords('old').catch((error: Error) => error)
  assert.ok(why instanceof NoWayInError && why.why === 'gone')
  assert.deepEqual([...new Set(names(did))], ['like'])
  assert.equal(await play().movesOn.needsOwner('old'), false, 'else they write as ever')
})

test('for a press it goes on in the workspace in front where there is no other one of its repository, and it is said where, by the words that stand in the conversation', async () => {
  assert.deepEqual(await play().movesOn.forPress('old'), { said: '现在在 web · main 里接着做', workspaceId: 'main', sessionId: 'new' })
  assert.equal((await play({ like: null }).movesOn.forPress('old')).said, '现在在 shop 里接着做', 'as the line under the title has it')
  await assert.rejects(play({ like: null, all: ALL.slice(0, 1) }).movesOn.forPress('old'), /Orca 里没有打开这台电脑上的工作区/)
})

test('one whose folder is there stays in it: no other place is looked for, and it is said that the chat is a new one', async () => {
  const { did, movesOn } = play()
  const { said, ...next } = await movesOn.forPress('codex:old', 'main')
  assert.deepEqual([next, did[0], names(did)], [{ workspaceId: 'main', sessionId: 'new' }, ['move', 'codex:old', null, 'web · main'], ['move', 'tell']])
  assert.match(said, /换了一个聊天接着用，以前说的都在/)
  await assert.rejects(play().movesOn.forPress('codex:old', 'taken-out-again'), /再点一次/)
  const words = play()
  assert.deepEqual(await words.movesOn.forWords('codex:old', 'main'), { goesOnIn: 'codex:new', isInChat: true })
  assert.deepEqual([words.did[0], words.did.at(-1)], [['move', 'codex:old', null, 'web · main'], ['behind', 'codex', 'new', { workspaceId: 'main', isOpen: false }]])
})
