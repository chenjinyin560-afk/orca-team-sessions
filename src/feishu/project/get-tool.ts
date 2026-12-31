/**
 * Fetches the official command-line tool of Feishu Project for whoever does not have it: they press once, and need no npm.
 * It is the package that its makers publish, in one certain version, and it is not run unless it is that to the last
 * byte. Of it only the program for this computer is kept, in the plugin's own folder; nothing else on the computer changes.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { onceFree } from '../../../host/in-use.mjs'
import { ownTools, PROGRAM } from './tool'

/** To be changed together: the second is what `npm view @lark-project/meegle@<version> dist.integrity` says. */
const VERSION = '1.0.30'
const SHA512 = 'i3B5P4aQ6A6mbTBdFhxkCUf9uWC8xW/TQ3izm/z7ymoV769vaVtDBD+LGTtZt1iz066WYC44pI+ep90Epp41RA=='
/** The second one has the same files, for where the first cannot be reached. As they are checked, it does not matter whose they are. */
const PLACES = ['https://registry.npmjs.org', 'https://registry.npmmirror.com']
/** It has the programs for all systems in it, about 30 MB together. */
const LIMIT = 5 * 60_000
const FOR = ['win32', 'darwin', 'linux'].flatMap((system) => ['x64', 'arm64'].map((processor) => `${system}-${processor}`))

async function download(place: string): Promise<Buffer> {
  const response = await fetch(`${place}/@lark-project/meegle/-/meegle-${VERSION}.tgz`, { signal: AbortSignal.timeout(LIMIT) })
  if (!response.ok) throw new Error(`${new URL(place).host} 返回 ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  if (createHash('sha512').update(bytes).digest('base64') !== SHA512) throw new Error(`从 ${new URL(place).host} 下载的不是官方发布的那一份，没有用它`)
  return bytes
}

export async function getTool(): Promise<void> {
  if (!FOR.includes(`${process.platform}-${process.arch}`)) throw new Error('官方没有给这种电脑的版本')
  const whyNot: string[] = []
  for (const place of PLACES) {
    const bytes = await download(place).catch((error: Error) => {
      whyNot.push(error.name === 'TypeError' ? `连不上 ${new URL(place).host}` : error.message)
      return null
    })
    if (bytes) return unpack(bytes)
  }
  throw new Error(whyNot.join('；'))
}

/** With the `tar` that every one of these systems has. It is given names without a folder in front: one kind of it takes `C:` for another computer. */
async function unpack(bytes: Buffer): Promise<void> {
  await mkdir(ownTools(), { recursive: true, mode: 0o700 })
  const folder = await mkdtemp(path.join(ownTools(), '.new-'))
  try {
    await writeFile(path.join(folder, 'tool.tgz'), bytes)
    await promisify(execFile)('tar', ['-xzf', 'tool.tgz', `package/bin/${PROGRAM}`], { cwd: folder, windowsHide: true })
    const program = path.join(folder, 'package', 'bin', PROGRAM)
    await chmod(program, 0o755)
    const there = path.join(ownTools(), `meegle-${VERSION}`)
    await rm(there, { recursive: true, force: true })
    await onceFree(() => rename(path.join(folder, 'package', 'bin'), there))
  } catch (error) {
    throw new Error('下载好了，但是没能解开', { cause: error })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
