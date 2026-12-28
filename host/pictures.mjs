/**
 * The pictures and other files that somebody gave an agent, or that one of its steps gave. What is in them is never stored on
 * the team server: nobody can take a password out of a picture. So an item only says that there was one, and
 * where the session is on this very computer, whoever goes on with it here gets the files beside the record. A colleague
 * who may write into the session sees one while they look at it: session-files/ reads it for them then.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

/** Stands in what a step gave for a picture that was in it. */
export const PICTURE_LEFT_OUT = '[图片没有随会话共享]'
/** So much for one; what is larger is no picture that an agent was given. */
const LARGEST = 32 * 1024 * 1024
/** How a file begins, by what it is then. Nothing else is written: it would be a file that nobody knows. */
const KINDS = [['png', /^\x89PNG/], ['jpg', /^\xff\xd8\xff/], ['gif', /^GIF8/], ['webp', /^RIFF[^]{4}WEBP/], ['pdf', /^%PDF/]]
const SOURCES = Symbol('sources')

/**
 * Where a block has its pictures from: `{ type: 'base64' | 'text', data }`, `{ url }` or `{ path }`, in the order of them. Nobody
 * who copies the block, writes it down or compares it has that with it: it goes nowhere from here.
 */
export function withPictures(block, sources) {
  return sources.length > 0 ? Object.defineProperty(block, SOURCES, { value: sources }) : block
}

/** @returns {object[]} */
export const picturesIn = ({ blocks }) => blocks.flatMap((block) => block[SOURCES] ?? [])

/**
 * Writes them into a folder of their own, and names them where they were given.
 * @param {object[]} items
 * @param {Map<string, object[]>} sources by the id of an item, see `picturesIn`
 * @returns {Promise<{ items: object[], saved: number }>} an image that is there has a `name`; one that could not be had stays as it was
 */
export async function savePictures(items, sources, folder) {
  let saved = 0
  const named = []
  for (const item of items) {
    const its = [...sources.get(item.id) ?? []]
    const blocks = []
    for (const block of item.blocks) blocks.push(its.length > 0 ? await withNames(block, its) : block)
    named.push({ ...item, blocks })
  }
  return { items: named, saved }

  async function withNames(block, its) {
    if (block.t === 'image') {
      const name = await save(its.shift())
      return name ? { ...block, name } : block
    }
    if (block.t !== 'result') return block
    const [first, ...others] = block.text.split(PICTURE_LEFT_OUT)
    let text = first
    for (const words of others) {
      const name = its.length > 0 && await save(its.shift())
      text += `${name ? pictureWords(name) : PICTURE_LEFT_OUT}${words}`
    }
    return { ...block, text }
  }

  async function save(source) {
    const data = await contentsOf(source).catch(() => null)
    const kind = data && kindOf(data, source)
    if (!kind) return ''
    const name = `picture-${saved + 1}.${kind}`
    if (saved === 0) await mkdir(folder, { recursive: true, mode: 0o700 })
    await writeFile(path.join(folder, name), data, { mode: 0o600 })
    saved++
    return name
  }
}

/** What stands in a record where one was given. */
export const pictureWords = (name) => `［图片：${name}］`

/** @returns {Promise<Buffer | null>} null for one that is somewhere in the web: nothing is fetched for this */
export async function contentsOf({ type, data = '', url = '', path: file = '' }) {
  if (file) return (await stat(file)).size <= LARGEST ? readFile(file) : null
  if (type === 'text') return Buffer.from(data)
  const letters = type === 'base64' ? data : /^data:[^,]*;base64,/.test(url) ? url.slice(url.indexOf(',') + 1) : ''
  return letters && letters.length * 3 / 4 <= LARGEST ? Buffer.from(letters, 'base64') : null
}

export function kindOf(data, { type }) {
  if (type === 'text') return 'txt'
  const beginning = data.subarray(0, 16).toString('latin1')
  return KINDS.find(([, begins]) => begins.test(beginning))?.[0]
}
