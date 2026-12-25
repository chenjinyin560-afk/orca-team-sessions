/**
 * How the code in a session's folder stands for whoever is to go on with it elsewhere: what is not committed, and
 * which commits no remote has. Git counts that; where it cannot, this says so and does not call it nothing.
 */
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

const run = promisify(execFile)
const LIMIT = 10_000
/** Counting a large repository takes a moment, and most of the time nothing has changed. */
const COUNT_EVERY = 10_000

/**
 * - `changed`: how many files have changes that are not committed, new files that Git does not ignore among them
 * - `unpushed`: how many commits of what is checked out no remote has
 * - `pushed`: `before`: this branch is on a remote, as far as this repository knows; `never`: there are remotes, and
 *   this branch was pushed to none; `nowhere`: the repository has no remote; `outside`: the folder is in no
 *   repository, or gone
 *
 * null: Git did not say. That is not known then, which is not the same as none.
 * @typedef {{ changed: number | null, unpushed: number | null, pushed: 'before' | 'never' | 'nowhere' | 'outside' | null }} CodeState
 */

/**
 * Counts for one folder at most every `pause` ms: sessions in the same folder, and whoever asks again soon, get what
 * was counted last.
 * @returns {(cwd: string) => Promise<CodeState>}
 */
export function codeCounter(pause = COUNT_EVERY) {
  /** @type {Map<string, { at: number, state: Promise<CodeState> }>} */
  const counted = new Map()
  return (cwd) => {
    const now = Date.now()
    for (const [folder, { at }] of counted) if (now - at >= pause) counted.delete(folder)
    if (!counted.has(cwd)) counted.set(cwd, { at: now, state: codeState(cwd) })
    return counted.get(cwd).state
  }
}

/** @returns {Promise<CodeState>} */
export async function codeState(cwd) {
  if (!existsSync(cwd)) return { changed: 0, unpushed: 0, pushed: 'outside' }
  const [status, unpushed, remotes] = await Promise.all([statusOf(cwd), ask(cwd, 'rev-list', '--count', 'HEAD', '--not', '--remotes'), ask(cwd, 'remote')])
  if (status === 'outside') return { changed: 0, unpushed: 0, pushed: 'outside' }
  if (!status) return { changed: null, unpushed: null, pushed: null }
  const { changed, head, upstream, hasCommits } = status
  return {
    changed,
    unpushed: !hasCommits ? 0 : /^\d+$/.test(unpushed ?? '') ? Number(unpushed) : null,
    pushed: remotes === null ? null : remotes === '' ? 'nowhere' : await wasPushed(cwd, head, upstream)
  }
}

/** A branch that follows one on a remote was pushed; so was one that a remote has under its name, however it got there. */
async function wasPushed(cwd, head, upstream) {
  if (upstream || head === '(detached)') return 'before'
  const there = await ask(cwd, 'for-each-ref', '--count=1', '--format=%(refname)', `refs/remotes/*/${head}`)
  return there === null ? null : there ? 'before' : 'never'
}

/** What Git answers; null when it does not. */
const ask = (cwd, ...args) => run('git', ['-C', cwd, ...args], { timeout: LIMIT }).then(({ stdout }) => stdout.trim(), () => null)

/**
 * What is not committed, read line by line: Git writes one for each file, and there is no end to how many.
 * It is asked not to write to the repository meanwhile: refreshing the index would lock it, and whoever runs
 * `git add` in that moment is refused.
 * @returns {Promise<{ changed: number, head: string, upstream: string, hasCommits: boolean } | 'outside' | null>} null: Git did not get through it
 */
async function statusOf(cwd) {
  const git = spawn('git', ['-C', cwd, '--no-optional-locks', 'status', '--porcelain=v2', '--branch', '--untracked-files=all'], {
    stdio: ['ignore', 'pipe', 'pipe'], timeout: LIMIT, env: { ...process.env, LC_ALL: 'C' } // its complaints in English, to know one of them below
  })
  const ended = new Promise((resolve) => void git.on('error', () => resolve(null)).on('close', resolve))
  let [changed, complaint] = [0, '']
  const heads = {}
  git.stderr.on('data', (chunk) => void (complaint.length < 2_000 && (complaint += chunk)))
  for await (const line of createInterface({ input: git.stdout })) {
    const [, name, value] = /^# branch\.(\w+) (.*)$/.exec(line) ?? []
    if (name) heads[name] = value
    else changed++
  }
  if (await ended !== 0) return /not a git repository/.test(complaint) ? 'outside' : null
  return { changed, head: heads.head ?? '', upstream: heads.upstream ?? '', hasCommits: heads.oid !== '(initial)' }
}
