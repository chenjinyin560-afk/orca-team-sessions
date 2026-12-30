/**
 * What is looked at before a skill is shared: on the computer that it is on, where nothing has left it yet, and once more
 * on the team server, by the same rules. The rules that clean conversations only find here. They never change a file: a
 * script with a hole in it does not run, and most of what they find in skills stands in an example.
 */
import { createHash } from 'node:crypto'
import path from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { cleanTextAgain } from '../clean.mjs'
import { isEnvFileName } from '../vendor/claude-handoff/envSecrets.js'
import { headIn, headOf, isPlainHead, mayRunAtOnce } from './front-matter.mjs'
import { isReadOnly, isSkillName, markOf, textOf } from './package.mjs'

/**
 * `stop`: it cannot be shared like this. `ask`: its owner says whether it is what it looks like. `note`: nothing is in the
 * way, but whoever gets it should know. `mark` stands for the line, so that nobody is asked twice about the same one;
 * `shown`: the line, without what must not be seen. `other`: another skill that this one needs.
 * @typedef {{ kind: 'stop' | 'ask' | 'with' | 'note', what: string, text: string, file?: string, line?: number, shown?: string, mark?: string, other?: string }} Finding
 */

const MARKER = /\[REDACTED:([a-z-]+)[^\]]*\]/g
/** These are known by their shape, wherever they stand, and by whom they open something: nobody writes one by chance. */
const KNOWN_KEYS = {
  'aws-key': 'AWS 的密钥', 'aws-secret': 'AWS 的密钥', 'github-token': 'GitHub 的令牌', 'github-pat': 'GitHub 的令牌', 'gitlab-token': 'GitLab 的令牌',
  'anthropic-key': 'Anthropic 的密钥', 'openai-key': 'OpenAI 的密钥', 'google-api-key': 'Google 的密钥', 'slack-token': 'Slack 的令牌',
  'slack-webhook': 'Slack 的地址，谁拿到都能往里发', 'openrouter-key': 'OpenRouter 的密钥', 'stripe-key': 'Stripe 的密钥'
}
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY/
/** As the companies themselves write one in their documents. */
const AN_EXAMPLE = /example|x{6,}|\*{4,}|\.{3}|1234567890|<[^>]+>/i
/** Characters that are not seen, and can say something else to an agent than to whoever reads the file. The mark at the very beginning of a file is none. */
export const UNSEEN = /[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\u{e0000}-\u{e007f}]|(?<!^)\ufeff/u
const INSIDE_ONLY = /(?<![\d.])(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}(?![\d.])|\b[\w-]+\.(?:internal|intranet|corp|lan)\b/i
const OF_A_PERSON = /(?:\/home\/|\/Users\/|[A-Za-z]:\\+Users\\+)(?!(?:you|user|username|me|name|xxx?|runner|node|app)\b)[^\s/\\"'`<>$){]+/
const NEXT_TO_IT = /\.\.\/([A-Za-z0-9][\w.-]*)\/(?:SKILL\.md|scripts\/|references\/|[\w./-]+\.\w+)/g
/** Of so many lines somebody can say one by one that they are examples. */
const MOST_ASKED = 30

export const markOfLine = (file, line) => createHash('sha256').update(`${file}\n${line.trim()}`).digest('hex').slice(0, 24)

/** The first bytes of a long line around what was found in it. */
function around(line) {
  const at = Math.max(0, line.search(/••/) - 60)
  return `${at > 0 ? '…' : ''}${line.slice(at, at + 200).trim()}${line.length > at + 200 ? '…' : ''}`
}

/**
 * What one text has in it that looks like a key or a password: all of it, however much that is. One that is known by its
 * shape stops it; of any other line its owner says whether it is an example, each by itself.
 * @returns {Finding[]}
 */
function secretsIn(file, text) {
  const lines = text.split(/\r?\n/)
  const key = lines.findIndex((line) => PRIVATE_KEY.test(line))
  const found = key === -1 ? [] : [{ kind: /** @type {const} */ ('stop'), what: 'private-key', text: '里面有一把私钥，不能共享', file, line: key + 1, shown: `${lines[key].trim().slice(0, 60)}  ••••••••` }]
  const cleaned = lines.map((line, at) => (at === key ? line : cleanTextAgain(line)))
  for (const [at, clean] of cleaned.entries()) if (clean !== lines[at]) found.push(findingIn(file, lines[at], clean, at, markOfLine(file, lines[at])))
  // What goes over several lines, as `password:` and what it is under it, is only seen in all of them together.
  const together = cleaned.join('\n')
  const again = cleanTextAgain(together)
  if (again !== together && key === -1) {
    const other = again.split('\n')
    const at = Math.max(0, cleaned.findIndex((line, nth) => line !== other[nth]))
    // The mark is that of the whole text: which of its lines are meant by it, no line says.
    found.push(findingIn(file, cleaned[at], other[at] ?? '', at, markOfLine(file, text)))
  }
  const asks = found.filter(({ kind }) => kind === 'ask')
  if (asks.length <= MOST_ASKED) return found
  return [...found.filter(({ kind }) => kind === 'stop'), { kind: 'stop', what: 'password', text: `有 ${asks.length} 行像密码，太多了，不能一处一处地认。把它们拿掉再送`, file, line: asks[0].line, shown: asks[0].shown }]
}

/** @param {string} clean the line without what looks like a secret, and a mark in its place that says which kind it was */
function findingIn(file, line, clean, at, mark) {
  const known = [...clean.matchAll(MARKER)].map(([, kind]) => kind).find((kind) => kind in KNOWN_KEYS)
  const shown = around(clean.replace(MARKER, '••••••••'))
  if (known && !AN_EXAMPLE.test(line)) return { kind: /** @type {const} */ ('stop'), what: known, text: `里面有${KNOWN_KEYS[known]}，不能共享`, file, line: at + 1, shown }
  return { kind: /** @type {const} */ ('ask'), what: 'password', text: `第 ${at + 1} 行像密码`, file, line: at + 1, shown, mark }
}

/** What works on one computer only, or in one office. @returns {Finding[]} */
function tiesIn(file, text) {
  const lines = text.split(/\r?\n/)
  const first = (what, pattern, words) => {
    const at = lines.findIndex((line) => pattern.test(line))
    return at === -1 ? [] : [{ kind: /** @type {const} */ ('note'), what, text: words(at + 1), file, line: at + 1 }]
  }
  return [
    ...first('path', OF_A_PERSON, (line) => `${file} 第 ${line} 行写着某个人电脑上的路径，同事那里没有`),
    ...first('inside', INSIDE_ONLY, (line) => `${file} 第 ${line} 行有内网地址，在公司网络里才通`)
  ]
}

/** @returns {Finding[]} what is in no skill, or could do something that whoever installs it does not see */
function oddIn(names, head) {
  const env = names.find((name) => isEnvFileName(path.posix.basename(name)))
  const plugin = names.find((name) => name.startsWith('.claude-plugin/'))
  return [
    ...(env ? [{ kind: /** @type {const} */ ('stop'), what: 'env', text: '里面有 .env 文件，不能共享', file: env, line: 1, shown: `${path.posix.basename(env)}  ••••••••` }] : []),
    ...(plugin ? [{ kind: /** @type {const} */ ('stop'), what: 'plugin', text: '里面带着一个 Claude 插件，不只是技能，不能这样共享', file: plugin }] : []),
    ...(head.hasHooks ? [{ kind: /** @type {const} */ ('stop'), what: 'hooks', text: '开头写了 hooks，会自己运行东西，装的人看不出来，不能共享', file: 'SKILL.md', line: 1 }] : []),
    ...(!head.about ? [{ kind: /** @type {const} */ ('stop'), what: 'about', text: '没有写说明，别人的 AI 不知道什么时候用它。在 SKILL.md 开头加一行 description', file: 'SKILL.md', line: 1 }] : [])
  ]
}

/**
 * @param {import('./package.mjs').PackageFile[]} files
 * @param {{ name?: string }} as
 * @returns {Generator<void, Finding[]>} stops after every file, as looking through a large one takes a while
 */
function* checking(files, { name }) {
  const main = files.find((file) => file.path === 'SKILL.md')
  if (!main) return [{ kind: 'stop', what: 'main', text: '没有 SKILL.md，不是一个技能' }]
  const head = headOf(textOf(main.data) ?? '')
  /** @type {Finding[]} */
  const found = [
    ...(name !== undefined && !isSkillName(name) ? [{ kind: /** @type {const} */ ('stop'), what: 'name', text: '名字只能用字母、数字、短横线，不超过 64 个字', file: 'SKILL.md', line: 1 }] : []),
    ...oddIn(files.map((file) => file.path), head)
  ]
  const others = new Set()
  for (const { path: file, data } of files) {
    const text = textOf(data)
    if (text === null || isEnvFileName(path.posix.basename(file))) continue
    const unseen = text.split(/\r?\n/).findIndex((line) => UNSEEN.test(line))
    if (unseen !== -1) found.push({ kind: 'stop', what: 'unseen', text: '有看不见的字符，装的人看不出它写了什么，不能共享', file, line: unseen + 1 })
    found.push(...secretsIn(file, text), ...tiesIn(file, text))
    for (const [, other] of text.matchAll(NEXT_TO_IT)) if (other !== (name ?? head.name) && isSkillName(other)) others.add(other)
    yield
  }
  found.push(...[...others].map((other) => ({ kind: /** @type {const} */ ('with'), what: 'with', text: `要用到 ${other}`, other })))
  const order = ['stop', 'ask', 'with', 'note']
  return found.sort((one, other) => order.indexOf(one.kind) - order.indexOf(other.kind))
}

/**
 * Everything there is to say about a skill before it is shared, what is in the way first.
 * @param {import('./package.mjs').PackageFile[]} files
 * @param {{ name?: string }} [as] what it is to be called
 * @returns {Finding[]}
 */
export function checkSkill(files, as = {}) {
  const steps = checking(files, as)
  for (;;) {
    const { done, value } = steps.next()
    if (done) return /** @type {Finding[]} */ (value)
  }
}

/** The same, while this program goes on with what else it has to do: a skill can have many megabytes of text. @returns {Promise<Finding[]>} */
export async function checkSkillGently(files, as = {}) {
  const steps = checking(files, as)
  for (;;) {
    const { done, value } = steps.next()
    if (done) return /** @type {Finding[]} */ (value)
    await setImmediate()
  }
}

/** As people write a file of a project in its documents: `scripts/seed.sh`, `./src/db/roles.sql`, with a way up in front or not. */
const IN_A_PROJECT = /(?<![\w/.@:-])(?:\.{1,2}\/)*((?:[\w.-]+\/)+[\w-]+\.[\w.-]+)/g

/**
 * Of a skill that lies in a project: what it uses of that. Whoever has not got the code has none of it.
 * @param {import('./package.mjs').PackageFile[]} files
 * @param {{ name: string, folder: string }} project
 * @param {(file: string) => boolean} exists
 * @returns {Finding[]}
 */
export function tiesToProject(files, { name, folder }, exists) {
  const own = new Set(files.map((file) => file.path))
  const isOwn = (used, file) => own.has(used) || own.has(path.posix.normalize(path.posix.join(path.posix.dirname(file), used)))
  return files.flatMap(({ path: file, data }) => {
    const lines = (textOf(data) ?? '').split(/\r?\n/)
    for (const [at, line] of lines.entries()) {
      const used = line.includes(folder) ? folder : line.length < 5_000 && [...line.matchAll(IN_A_PROJECT)].map(([, one]) => one).find((one) => !isOwn(one, file) && exists(path.join(folder, one)))
      if (used) return [{ kind: /** @type {const} */ ('note'), what: 'project', text: `${file} 第 ${at + 1} 行用到了 ${name} 项目里的${used === folder ? '文件夹' : ` ${used}`}，没拉代码的同事没有`, file, line: at + 1 }]
    }
    return []
  })
}

/**
 * What in a skill is more than words and pictures, so that somebody has to look at it before it is on their computer. What
 * is not known counts as that, too. `what`: a program; a file of any other kind; the head of SKILL.md; or something in it
 * that may run as soon as an agent opens it.
 * @param {import('./package.mjs').PackageFile[]} files
 * @param {import('./package.mjs').PackageFile[]} [before] what is here already, and was looked at: of that only what is different counts
 * @returns {{ path: string, what: 'program' | 'file' | 'head' | 'body' }[]}
 */
export function notWords(files, before = []) {
  const known = new Map(before.map((file) => [file.path, file]))
  return files.flatMap((file) => {
    const was = known.get(file.path)
    if (was && was.mayRun === file.mayRun && markOf(was.data) === markOf(file.data)) return []
    if (!isReadOnly(file)) return [{ path: file.path, what: /** @type {const} */ (file.runs ? 'program' : 'file') }]
    if (file.path !== 'SKILL.md') return []
    const [text, old] = [file, was].map((one) => (one && textOf(one.data)) || '')
    const isSameHead = headIn(old) !== null && headIn(old) === headIn(text)
    return [
      ...(isPlainHead(text) || isSameHead ? [] : [{ path: file.path, what: /** @type {const} */ ('head') }]), ...(mayRunAtOnce(text) ? [{ path: file.path, what: /** @type {const} */ ('body') }] : [])
    ]
  })
}

/** What runs when somebody uses it: its programs by name, and what its own head has an agent do without asking. @param {import('./package.mjs').PackageFile[]} files */
export function whatRuns(files) {
  const main = files.find((file) => file.path === 'SKILL.md')
  const { asksNothingFor, runsAtOnce } = headOf(textOf(main?.data ?? Buffer.alloc(0)) ?? '')
  return { scripts: files.filter(({ runs }) => runs).map((file) => file.path), asksNothingFor, runsAtOnce }
}
