/** What is not committed and not pushed, counted in real repositories by the Git of this machine. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { promisify } from 'node:util'
import { codeCounter, codeState } from '../code.mjs'

const run = promisify(execFile)
const root = mkdtempSync(path.join(tmpdir(), 'team-code-'))
after(() => rmSync(root, { recursive: true, force: true }))

const git = (cwd, ...args) => run('git', ['-C', cwd, '-c', 'user.name=李', '-c', 'user.email=li@example.com', ...args], { maxBuffer: 64 * 1024 * 1024 }).then(({ stdout }) => stdout.trim())
const write = (cwd, name, text = `${name}\n`) => {
  mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true })
  writeFileSync(path.join(cwd, name), text)
}
const commit = async (cwd, name) => {
  write(cwd, name, `${name} ${Math.random()}\n`)
  await git(cwd, 'add', name)
  await git(cwd, 'commit', '--quiet', '-m', name)
}

/** A repository with one commit; with `remote`, another one that it was cloned from, which has that commit. */
async function repository(name, { remote = true } = {}) {
  const cwd = path.join(root, name)
  if (remote) {
    await git(root, 'init', '--quiet', '--bare', '--initial-branch=main', `${name}.git`)
    await git(root, 'clone', '--quiet', `${name}.git`, name)
  } else await git(root, 'init', '--quiet', '--initial-branch=main', name)
  await commit(cwd, 'README.md')
  if (remote) await git(cwd, 'push', '--quiet', '--set-upstream', 'origin', 'main')
  return cwd
}

test('a file that was changed, staged, deleted or moved is not committed, and neither is a new one that Git was never told of', async () => {
  const cwd = await repository('files')
  for (const name of ['changed.ts', 'staged.ts', 'deleted.ts', 'moved.ts']) write(cwd, name)
  write(cwd, '.gitignore', 'node_modules\n')
  await git(cwd, 'add', '.')
  await git(cwd, 'commit', '--quiet', '-m', '几个文件')
  await git(cwd, 'push', '--quiet')
  assert.deepEqual(await codeState(cwd), { changed: 0, unpushed: 0, pushed: 'before' })

  write(cwd, 'changed.ts', '改了\n')
  write(cwd, 'staged.ts', '改了，也加了\n')
  await git(cwd, 'add', 'staged.ts')
  rmSync(path.join(cwd, 'deleted.ts'))
  await git(cwd, 'mv', 'moved.ts', 'moved to.ts')
  assert.equal((await codeState(cwd)).changed, 4)
  write(cwd, 'new.ts')
  write(cwd, 'new folder/one.ts')
  write(cwd, 'new folder/deeper/two.ts')
  write(cwd, 'node_modules/package/index.js')
  assert.equal((await codeState(cwd)).changed, 7, 'each new file counts, also those in a folder that is new as a whole; what Git is told to ignore does not')
})

test('commits that no remote has are counted, also on a branch that was never pushed, which is said', async () => {
  const cwd = await repository('branches')
  await commit(cwd, 'one.ts')
  await commit(cwd, 'two.ts')
  assert.deepEqual(await codeState(cwd), { changed: 0, unpushed: 2, pushed: 'before' })
  await git(cwd, 'push', '--quiet')
  assert.deepEqual(await codeState(cwd), { changed: 0, unpushed: 0, pushed: 'before' })

  await git(cwd, 'switch', '--quiet', '--create', 'feature/login')
  assert.deepEqual(await codeState(cwd), { changed: 0, unpushed: 0, pushed: 'never' }, 'a new branch without commits of its own')
  for (const name of ['three.ts', 'four.ts', 'five.ts']) await commit(cwd, name)
  assert.deepEqual(await codeState(cwd), { changed: 0, unpushed: 3, pushed: 'never' })
  await git(cwd, 'push', '--quiet', 'origin', 'feature/login') // without saying that the branch follows the one there
  assert.deepEqual(await codeState(cwd), { changed: 0, unpushed: 0, pushed: 'before' })
  await commit(cwd, 'six.ts')
  assert.deepEqual(await codeState(cwd), { changed: 0, unpushed: 1, pushed: 'before' })

  await git(cwd, 'switch', '--quiet', '--detach')
  await commit(cwd, 'seven.ts')
  assert.deepEqual(await codeState(cwd), { changed: 0, unpushed: 2, pushed: 'before' }, 'on no branch')
})

test('in a repository without a remote every commit is only there, and that is said; a folder outside Git has nothing to count', async () => {
  const cwd = await repository('local', { remote: false })
  await commit(cwd, 'one.ts')
  write(cwd, 'new.ts')
  assert.deepEqual(await codeState(cwd), { changed: 1, unpushed: 2, pushed: 'nowhere' })

  const begun = path.join(root, 'begun')
  await git(root, 'init', '--quiet', 'begun')
  write(begun, 'first.ts')
  assert.deepEqual(await codeState(begun), { changed: 1, unpushed: 0, pushed: 'nowhere' }, 'before the first commit')

  const plain = path.join(root, 'plain')
  write(plain, 'notes.md')
  const outside = { changed: 0, unpushed: 0, pushed: 'outside' }
  assert.deepEqual([await codeState(plain), await codeState(path.join(root, 'gone'))], [outside, outside])
})

test('more files than Git can list in a megabyte are counted, each of them', async () => {
  const cwd = await repository('many')
  const folder = 'generated files that nobody has added to Git yet, in a folder with a long name'
  mkdirSync(path.join(cwd, folder))
  for (let number = 0; number < 14_000; number++) writeFileSync(path.join(cwd, folder, `${number}.txt`), '')
  assert.ok((await git(cwd, 'status', '--porcelain', '--untracked-files=all')).length > 1024 * 1024, 'the list is that long')
  assert.deepEqual(await codeState(cwd), { changed: 14_000, unpushed: 0, pushed: 'before' })
})

test('what Git cannot count is not known, which is not none', async () => {
  const cwd = await repository('broken')
  write(cwd, 'README.md', '改了\n')
  writeFileSync(path.join(cwd, '.git', 'index'), '这不是 Git 写的')
  assert.deepEqual(await codeState(cwd), { changed: null, unpushed: null, pushed: null })
})

test('whoever runs git add while the files are counted is not refused', async () => {
  const cwd = await repository('busy')
  for (let number = 0; number < 3_000; number++) write(cwd, `src/${number % 30}/${number}.ts`)
  await git(cwd, 'add', '.')
  await git(cwd, 'commit', '--quiet', '-m', '很多文件')
  // Counted without a pause, by three at once: with the lock that Git takes when it is not told otherwise, about every second `git add` fails.
  let counting = true
  const count = async () => {
    let times = 0
    for (; counting; times++) await codeState(cwd)
    return times
  }
  const counted = [count(), count(), count()]
  const refused = []
  for (let number = 0; number < 60; number++) {
    write(cwd, `src/${number % 30}/${number}.ts`, `改了 ${number}\n`)
    await git(cwd, 'add', '.').catch((error) => refused.push(error.stderr))
  }
  counting = false
  assert.ok((await Promise.all(counted)).every((times) => times > 5), 'it was counted all the while')
  assert.deepEqual(refused, [])
})

test('one folder is counted once in ten seconds, whoever asks, and again after that', async (t) => {
  const cwd = await repository('often')
  const other = await repository('another')
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const count = codeCounter()
  const changed = async (folder = cwd) => (await count(folder)).changed
  assert.equal(await changed(), 0)
  write(cwd, 'new.ts')
  write(other, 'new.ts')
  assert.deepEqual([await changed(), await changed(other)], [0, 1], 'another folder is counted for itself')
  t.mock.timers.tick(9_900)
  assert.equal(await changed(), 0)
  t.mock.timers.tick(100)
  assert.equal(await changed(), 1)
})
