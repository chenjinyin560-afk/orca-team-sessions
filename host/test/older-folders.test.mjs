/**
 * What a program from before noted of a folder that is gone: which project that was, and no more. Reviews: Codex, all agents,
 * fix 2, 3 (`team/web` can be on a server, or a folder beside the one that was looked at).
 */
import assert from 'node:assert/strict'
import path from 'node:path'
import { test } from 'node:test'
import { Folders } from '../folders.mjs'
import { nameOfRemote, repositoryName } from '../repository.mjs'

const GONE = path.join(path.sep, 'gone-from-here', 'work')

test('of what was noted before, only the name of the project counts', async () => {
  for (const noted of ['team/web', 'git.example.com/team/web', 'C:/Users/ann/web', '/home/ann/web.git', 'web']) {
    const remote = await new Folders({}, () => {}, { [GONE]: noted }).repositoryOf(path.join(GONE, 'src'))
    assert.equal(remote, 'web', noted)
  }
})

test('what is noted now goes before what was noted then', async () => {
  const folders = new Folders({ [GONE]: 'git.example.com/team/web' }, () => {}, { [GONE]: 'team/shop' })
  assert.equal(await folders.repositoryOf(GONE), 'git.example.com/team/web')
})

test('where Git has a repository tells whether it is on a server; only of one in a folder the way to it is left out', () => {
  const addresses = {
    'git@gitserver:team/web.git': 'gitserver/team/web', 'https://ann:x@git.example.com/team/web.git': 'git.example.com/team/web', 'ssh://git@git.example.com:2222/team/web': 'git.example.com/team/web',
    'team/web': 'web', '../team/web.git': 'web', 'C:\\Users\\ann\\web': 'web', '\\\\share\\team\\web': 'web', '/srv/web.git': 'web', 'file:///srv/web': 'web', '': ''
  }
  for (const [address, name] of Object.entries(addresses)) assert.equal(nameOfRemote(address), name, address)
  assert.equal(repositoryName('git.example.com/team/web'), 'git.example.com/team/web')
})
