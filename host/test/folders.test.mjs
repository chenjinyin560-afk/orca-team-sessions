/** Which repository a folder belongs to, asked of real git, also once the folder is gone. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { Folders } from '../folders.mjs'

let home
let repository
let saved
let folders

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-folders-'))
  repository = path.join(home, 'web')
  execFileSync('git', ['init', '--quiet', '-b', 'main', repository])
  restart()
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

/** What the program does on this computer when it starts, with what it noted before. */
function restart(seen = {}) {
  saved = []
  folders = new Folders(seen, (now) => saved.push(structuredClone(now)))
}
const git = (...args) => execFileSync('git', ['-C', repository, ...args])
const remote = (name, project = 'team/web') => git('remote', 'add', name, `git@git.example.com:${project}.git`)

test('a repository goes by its origin, whatever other addresses it has', async () => {
  remote('fork', 'ann/web')
  remote('origin')
  assert.equal(await folders.repositoryOf(repository), 'git.example.com/team/web')
})

test('without an origin, the only address there is counts', async () => {
  assert.equal(await folders.repositoryOf(repository), '')
  remote('upstream')
  assert.equal(await folders.repositoryOf(repository), 'git.example.com/team/web')
})

test('of several addresses, the one counts that the current branch follows; without one, nobody knows', async () => {
  remote('upstream')
  remote('fork', 'ann/web')
  assert.equal(await folders.repositoryOf(repository), '')
  git('config', 'branch.main.remote', 'upstream')
  assert.equal(await folders.repositoryOf(repository), 'git.example.com/team/web')
  git('config', 'branch.main.remote', '.')
  assert.equal(await folders.repositoryOf(repository), '', 'it follows another branch here')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--allow-empty', '-m', 'first')
  git('config', 'branch.main.remote', 'upstream')
  git('checkout', '--quiet', '--detach')
  assert.equal(await folders.repositoryOf(repository), '', 'on no branch')
})

// Against: while agents were at work a list of sessions had git look at every folder anew every three seconds, 720 programs in half a minute (2026-12-26).
test('for a list, a folder goes by what was found out lately, and by what was noted before the program began, which is looked at behind that', async () => {
  remote('origin')
  assert.equal(await folders.lately(repository), 'git.example.com/team/web')
  git('remote', 'set-url', 'origin', 'git@git.example.com:team/shop.git')
  assert.equal(await folders.lately(repository), 'git.example.com/team/web')
  restart({ [repository]: 'git.example.com/team/web' })
  assert.equal(await folders.lately(repository), 'git.example.com/team/web')
  for (const end = Date.now() + 10_000; await folders.lately(repository) !== 'git.example.com/team/shop';) {
    assert.ok(Date.now() < end, 'it goes by the old one for ever')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
})

test('of other folders, the one like it: that around it, then where the repository was checked out first, then any other checkout of it; none of another repository', async () => {
  const other = path.join(home, 'shop')
  execFileSync('git', ['init', '--quiet', other])
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--allow-empty', '-m', 'first')
  const [login, pay] = ['login', 'pay'].map((name) => path.join(home, 'work', name))
  for (const one of [login, pay]) git('worktree', 'add', '--quiet', one, '-b', path.basename(one))
  assert.deepEqual([await folders.homeOf(login), await folders.homeOf(repository), await folders.homeOf(home)], [repository, repository, ''])
  rmSync(login, { recursive: true })
  assert.equal(await folders.likeOf(login, [other, pay, repository]), repository, 'which has no address')
  assert.equal(await folders.likeOf(path.join(login, 'src'), [other, pay]), pay)
  assert.equal(await folders.likeOf(path.join(pay, 'gone'), [repository, pay]), pay)
  assert.deepEqual([await folders.likeOf(login, [other, home]), await folders.likeOf(path.join(home, 'never seen'), [repository])], [null, null])
  // A clone is another checkout as well, by its address.
  remote('origin')
  const clone = path.join(home, 'clone')
  execFileSync('git', ['clone', '--quiet', repository, clone])
  execFileSync('git', ['-C', clone, 'remote', 'set-url', 'origin', 'https://git.example.com/team/web'])
  await folders.repositoryOf(pay)
  rmSync(pay, { recursive: true })
  assert.equal(await folders.likeOf(pay, [other, clone]), clone)
})

test('a folder that is gone from a repository still belongs to it', async () => {
  remote('origin')
  assert.equal(await folders.repositoryOf(path.join(repository, 'packages', 'old')), 'git.example.com/team/web')
})

test('a folder that was seen is known after it is gone and after a restart, with what was in it; others are not guessed', async () => {
  remote('origin')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--allow-empty', '-m', 'first')
  const workspace = path.join(home, 'workspaces', 'web', 'topic')
  git('worktree', 'add', '--quiet', workspace)
  assert.equal(await folders.repositoryOf(workspace), 'git.example.com/team/web')
  await folders.repositoryOf(workspace)
  assert.equal(saved.length, 1, 'only what is new is noted')
  rmSync(workspace, { recursive: true })
  restart(saved[0])
  assert.equal(await folders.repositoryOf(workspace), 'git.example.com/team/web')
  assert.equal(await folders.repositoryOf(path.join(workspace, 'src')), 'git.example.com/team/web')
  for (const other of ['workspaces/web/another', 'workspaces/web', 'nowhere/web']) assert.equal(await folders.repositoryOf(path.join(home, other)), '', other)
})

test('what is in a folder now counts, not what was there before', async () => {
  remote('origin')
  await folders.repositoryOf(repository)
  git('remote', 'set-url', 'origin', 'https://git.example.com/team/shop.git')
  assert.equal(await folders.repositoryOf(repository), 'git.example.com/team/shop')
  rmSync(repository, { recursive: true })
  assert.equal(await folders.repositoryOf(repository), 'git.example.com/team/shop')
  mkdirSync(repository) // for something else
  assert.equal(await folders.repositoryOf(repository), '')
})
