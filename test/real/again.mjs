/** A command that does what the real program did in one of the samples: the same lines, in the order and at the pace that they had, only faster. */
import { chmod, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** So many times faster. */
export const FASTER = 40

/**
 * @param {string} home a folder of the test's own @param {'claude' | 'codex'} name @param {string[]} [features] what it says to `features list`
 * @returns {Promise<(run: ReturnType<typeof import('./like.mjs').runOfClaude>) => Promise<void>>} what it is to do the next time that it is started
 */
export async function realAgain(home, name, features = []) {
  const [bin, play] = [path.join(home, 'bin'), path.join(home, `${name}.json`)]
  await mkdir(bin, { recursive: true })
  await writeFile(path.join(bin, name), `#!${process.execPath}
if (process.argv[2] === 'features') return console.log(${JSON.stringify(features.join('\n'))})
const { code, beside, lines, ms } = JSON.parse(require('node:fs').readFileSync(${JSON.stringify(play)}, 'utf8'))
const began = Date.now()
const at = (moment, work) => setTimeout(work, Math.max(0, moment / ${FASTER} - (Date.now() - began)))
for (const { ms, said } of lines) at(ms, () => console.log(typeof said === 'string' ? said : JSON.stringify(said)))
at(ms, () => { process.stderr.write(beside); process.exitCode = Number.isInteger(code) ? code : 1 })
`)
  await chmod(path.join(bin, name), 0o755)
  return (run) => writeFile(play, JSON.stringify(run))
}
