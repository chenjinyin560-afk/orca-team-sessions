/** The code that people have now, for tests of how it goes together with what comes next. */
import { execFile } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

/** What people have now: the newest release. Set this anew with every release, and the next line to what was here. */
export const RELEASED = '6d6e15c'
/** The release before that one, which there are still people with, and computers. */
export const OLDER = '2e34475'
const run = promisify(execFile)
const HERE = fileURLToPath(new URL('..', import.meta.url))
const isHere = (commit) => run('git', ['-C', HERE, 'cat-file', '-e', `${commit}^{commit}`]).then(() => true, () => false)
const needs = async (commit) => ({ skip: await isHere(commit) ? false : `${commit} is not in this copy of the repository` })
/** For the tests that need that code: they are skipped where this copy of the repository does not have the commit. */
export const needsReleased = await needs(RELEASED)
export const needsOlder = await needs(OLDER)

/** Puts the server and the program of that release into `folder`, where they are to be had. */
export async function releasedInto(folder, commit = RELEASED) {
  if (!await isHere(commit)) return
  await mkdir(folder)
  await run('git', ['-C', HERE, 'archive', '--format=tar', '-o', `${folder}.tar`, commit, 'host', 'server', 'package.json'])
  await run('tar', ['-xf', `${folder}.tar`, '-C', folder])
}
