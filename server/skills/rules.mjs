/**
 * What the team server takes as a skill or as an MCP server. The computer that it comes from has looked at it already;
 * here the same is done once more, by the same rules, as a program that says that it did need not have. Nothing is ever
 * changed on the way: what is not taken is refused, with words that say where and why.
 */
import { CardError, cardFrom, lineOf, markOfCard, SERVER_NAME } from '../../host/mcp/card.mjs'
import { cleanTextAgain } from '../../host/clean.mjs'
import { checkSkill, checkSkillGently, notWords, whatRuns } from '../../host/skills/check.mjs'
import { headOf } from '../../host/skills/front-matter.mjs'
import { fingerprintOf, isSkillName, PackageError, requirePackage, textOf, unpacked } from '../../host/skills/package.mjs'
import { oneOf, readable, Refusal } from '../http.mjs'

/** Values to begin with, from before anyone measured what a team needs. All versions count. `waiting`: of one person, that no administrator has looked at. */
export const SKILL_ROOM = { bytes: 4 * 1024 * 1024 * 1024, count: 2_000, waiting: 20 }
export const KINDS = ['skill', 'mcp']

/** In the middle of a sentence, with the words that follow: a Latin word stands apart from Chinese ones. */
export const wordIn = (kind, after = '') => (kind === 'mcp' ? ` MCP${after && ' '}${after}` : `技能${after}`)

/** What a person writes for others to read, in one line; without what looks like a password. */
export const wordsFrom = (value, most = 300) => cleanTextAgain(readable(value).replace(/\s+/g, ' ')).slice(0, most)

const refused = (error) => {
  if (error instanceof PackageError) return new Refusal(422, 'no_package', error.file ? `${error.message}：${error.file}` : error.message)
  return error instanceof CardError ? new Refusal(422, 'no_card', error.message) : error
}

/** @param {unknown} sent @returns {import('../../host/skills/package.mjs').PackageFile[]} */
function filesFrom(sent) {
  try {
    return unpacked(sent)
  } catch (error) {
    throw refused(error)
  }
}

/**
 * A skill as somebody shares it. `accepted`: the marks of the lines that look like a password, and of which its owner has
 * said that they are examples.
 * @param {{ name: string, files: unknown, accepted?: unknown, source?: unknown }} body
 */
async function skillFrom({ name, files: sent, accepted, source }) {
  const files = filesFrom(sent)
  const settled = new Set(Array.isArray(accepted) ? accepted.map(String) : [])
  const found = await checkSkillGently(files, { name })
  const inTheWay = found.find(({ kind, mark }) => kind === 'stop' || (kind === 'ask' && !settled.has(mark)))
  if (inTheWay) throw new Refusal(422, inTheWay.kind === 'stop' ? 'not_shareable' : 'to_look_at', `${inTheWay.file ? `${inTheWay.file}：` : ''}${inTheWay.text}`)
  const { more, ...short } = inShort(files, source)
  // Whoever decides about it should know that somebody was asked.
  return { name, files, ...short, more: { ...more, examples: found.filter(({ kind }) => kind === 'ask').length } }
}

/** What the list says of one, from its files. */
function inShort(files, source = '') {
  const { about, license, needs } = headOf(textOf(files.find(({ path }) => path === 'SKILL.md').data) ?? '')
  return {
    about: readable(about).slice(0, 1_024), fingerprint: fingerprintOf(files), bytes: files.reduce((sum, { data }) => sum + data.length, 0),
    more: {
      ...whatRuns(files), isWords: notWords(files).length === 0, license: readable(license).slice(0, 200), needs: readable(needs).slice(0, 300), source: wordsFrom(source),
      files: files.map(({ path, data, runs }) => ({ path, size: data.length, runs }))
    }
  }
}

/** Words as the files of a package. @param {{ path: string, text: string }[]} files */
export function asWritten(files) {
  if (!Array.isArray(files) || !files.some(({ path } = {}) => path === 'SKILL.md')) throw new Error('没有 SKILL.md，不是一个技能')
  const all = files.map((file) => ({ path: String(file.path), data: Buffer.from(String(file.text), 'utf8'), runs: false, mayRun: false }))
  requirePackage(all)
  return all
}

/**
 * A skill that a part of the server wrote: words, and nothing that runs, by itself or when it is asked to.
 * @param {{ name: string, files: { path: string, text: string }[], note: string }} written
 * @throws an `Error` with words for a person
 */
export function wordsAlone({ name, files: written, note }) {
  if (!isSkillName(name)) throw new Error('技能的名字只能用字母、数字、短横线，不超过 64 个字')
  const files = asWritten(written)
  const [inTheWay] = checkSkill(files, { name }).filter(({ kind }) => kind === 'stop' || kind === 'ask')
  if (inTheWay) throw new Error(`${inTheWay.file ? `${inTheWay.file}：` : ''}${inTheWay.text}`)
  const [odd] = notWords(files)
  if (odd) throw new Error(odd.what === 'head' ? 'SKILL.md 的开头只能写 name 和 description，一项一行' : odd.what === 'body' ? 'SKILL.md 里不能有一打开就执行的命令' : `只能有文字和图片：${odd.path}`)
  return { kind: /** @type {const} */ ('skill'), name, note: wordsFrom(note), files, ...inShort(files) }
}

/** @param {{ name: string, card: unknown, about?: unknown }} body */
function serverFrom({ name, card: sent, about }) {
  if (!SERVER_NAME.test(name)) throw new Refusal(400, 'bad_input', '名字只能用字母、数字、短横线、下划线，不超过 64 个字')
  let card
  try {
    card = cardFrom(sent)
  } catch (error) {
    throw refused(error)
  }
  const unsaid = card.keys.find(({ how }) => how.trim() === '')
  if (unsaid) throw new Refusal(422, 'no_card', `${unsaid.name} 没有写去哪里拿`)
  return { name, about: wordsFrom(about), fingerprint: markOfCard(card), files: [], bytes: lineOf(card).length, more: { card } }
}

/**
 * @param {Record<string, unknown>} body
 * @returns {Promise<{ kind: 'skill' | 'mcp', name: string, about: string, note: string, fingerprint: string, bytes: number, files: import('../../host/skills/package.mjs').PackageFile[], more: object }>}
 */
export async function sharedFrom(body) {
  const kind = oneOf(body.kind, KINDS, 'kind')
  const name = String(body.name ?? '')
  const said = kind === 'skill' ? await skillFrom({ ...body, name }) : serverFrom({ ...body, name })
  return { ...said, kind, note: wordsFrom(body.note) }
}
