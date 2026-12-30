/**
 * The tools that DeepSeek's agent gets on the team server, and what holds it to its folder. This runs inside of DeepSeek's own program
 * (dsh), as a plugin of it, and not in the team server: `deepseek.mjs` puts it beside the program's settings, where it has to stand by itself.
 *
 * The program's own file tools are not there: they refuse to write elsewhere, but read whatever they are asked for
 * (packages/fs/fs-sandbox of github.com/deepseek-ai/deepseek-harness: “every mode permits reading”). Instead there are these five, and each finds
 * its file in the one place here that asks where it really lies. Any other tool, whatever a program brings along, is refused after
 * all else has had its say; the program lets nobody allow that again (`ctx.tools.guard`). `deepseek.mjs` has it start only with this plugin, and Node itself holds the program to the same folders.
 *
 * What the program prints of a call it cuts off after 8 KB, and what an answer has used it leaves out where a try before that had failed. So both are
 * said here, each in a line of JSON among those of the program: `has`, `shown`, `used`.
 */
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const name = 'team-fence'
export const inject = ['tools']

/** Of a file so much at once, as Claude's own tool gives it; and of what was found. */
const [MOST_LINES, MOST_IN_LINE, MOST_AT_ONCE] = [2_000, 2_000, 50_000]
const [MOST_FOUND, MOST_OF_FOUND] = [250, 500]

/** Where something really is, whatever links lead there; of what is not there yet, where it would be. */
function realPlace(place) {
  if (lstatSync(place, { throwIfNoEntry: false })) return realpathSync.native(place)
  const above = path.dirname(place)
  return above === place ? place : path.join(realPlace(above), path.basename(place))
}

function isInside(folder, place) {
  const from = path.relative(folder, place)
  return from === '' || (!from.startsWith('..') && !path.isAbsolute(from))
}

/** @param {string} folder the one that the agent was given @returns {{ [tool: string]: object }} as the program wants them */
export function toolsIn(folder) {
  const root = realpathSync.native(folder)
  const result = path.join(root, 'result')

  /** The file or folder that a call is about; throws where the agent may not go there. */
  function placeOf(place, { toWrite = false } = {}) {
    if (typeof place !== 'string' || place === '') throw new Error('没有说是哪个文件')
    let real = null
    try {
      real = realPlace(path.resolve(root, place))
    } catch { /* Node does not let it look there either */ }
    if (real === null || !isInside(root, real)) throw new Error('不许：这在给你的文件夹外面')
    if (toWrite && (!isInside(result, real) || real === result)) throw new Error('不许：只能写 result/ 里的文件')
    return real
  }

  const nameOf = (place) => path.relative(root, place).replaceAll('\\', '/')
  /** Every file under a folder, by its path. No link is followed. */
  function* filesUnder(place) {
    if (lstatSync(place).isFile()) return void (yield place)
    for (const entry of readdirSync(place, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (entry.isDirectory()) yield* filesUnder(path.join(place, entry.name))
      else if (entry.isFile()) yield path.join(place, entry.name)
    }
  }
  const cut = (text, most) => (text.length > most ? `${text.slice(0, most)}…` : text)

  function read({ file_path: file, offset = 1, limit = MOST_LINES }) {
    const lines = readFileSync(placeOf(file), 'utf8').replace(/\n$/, '').split('\n')
    const first = Math.max(1, Math.trunc(offset))
    if (first > lines.length) throw new Error(`这个文件只有 ${lines.length} 行`)
    const shown = []
    let size = 0
    for (let nth = first; nth <= lines.length && shown.length < Math.min(limit, MOST_LINES); nth++) {
      const line = `${nth}\t${cut(lines[nth - 1], MOST_IN_LINE)}`
      size += line.length
      if (size > MOST_AT_ONCE && shown.length > 0) break
      shown.push(line)
    }
    const next = first + shown.length
    return shown.join('\n') + (next <= lines.length ? `\n（一共 ${lines.length} 行，接着读从第 ${next} 行起）` : '')
  }

  function glob({ pattern, path: place = '.' }) {
    const from = placeOf(place)
    const found = []
    for (const file of filesUnder(from)) if (path.matchesGlob(pattern.includes('/') ? path.relative(from, file) : path.basename(file), pattern)) found.push(nameOf(file))
    return told(found, '没有这样的文件')
  }

  function grep({ pattern, path: place = '.', ignore_case: isLoose = false }) {
    const words = new RegExp(pattern, isLoose ? 'i' : '')
    const found = []
    for (const file of filesUnder(placeOf(place))) {
      for (const [nth, line] of readFileSync(file, 'utf8').split('\n').entries()) if (words.test(line)) found.push(`${nameOf(file)}:${nth + 1}:${cut(line, MOST_OF_FOUND)}`)
    }
    return told(found, '没有找到')
  }
  const told = (found, none) => (found.length === 0 ? none : found.slice(0, MOST_FOUND).join('\n') + (found.length > MOST_FOUND ? `\n（一共 ${found.length} 处，只列了前 ${MOST_FOUND} 处，搜得再窄一点）` : ''))

  function write({ file_path: file, content }) {
    const place = placeOf(file, { toWrite: true })
    if (typeof content !== 'string') throw new Error('没有说写什么')
    mkdirSync(path.dirname(place), { recursive: true })
    writeFileSync(place, content)
    return `写好了 ${nameOf(place)}`
  }

  function edit({ file_path: file, old_string: before, new_string: after, replace_all: isAll = false }) {
    const place = placeOf(file, { toWrite: true })
    if (typeof before !== 'string' || before === '' || typeof after !== 'string') throw new Error('没有说把哪几个字换成什么')
    const parts = readFileSync(place, 'utf8').split(before)
    if (parts.length === 1) throw new Error('文件里没有这几个字')
    if (parts.length > 2 && !isAll) throw new Error(`这几个字有 ${parts.length - 1} 处，多写几个字，说清是哪一处`)
    writeFileSync(place, parts.join(after))
    return `改好了 ${nameOf(place)}`
  }

  const [text, number, yes] = ['string', 'integer', 'boolean'].map((type) => (description) => ({ type, description }))
  const FILE = text('文件的路径，从你的文件夹算起，例如 sessions/s01/2026-01-31.md')
  const IN = text('在哪个文件夹或者文件里找，不写就是全部')
  const tool = (own, description, properties, required, does) => ({
    name: own, description, parameters: { type: 'object', additionalProperties: false, properties, required },
    output: { schema: { type: 'string' }, render: (_, value) => [{ type: 'text', text: value }] },
    execute: async (given) => does(given ?? {})
  })
  return Object.fromEntries([
    tool('read', `读一个文件，每一行前面是行号。一次最多 ${MOST_LINES} 行，没读完的会说从哪一行接着读。`, { file_path: FILE, offset: number('从第几行读起，不写就是第 1 行'), limit: number('读几行') }, ['file_path'], read),
    tool('glob', '列出名字对得上的文件，例如 sessions/**/*.short.md。', { pattern: text('文件名的样子，可以用 * 和 **'), path: IN }, ['pattern'], glob),
    tool('grep', '在文件里搜，给出文件、行号和那一行。', { pattern: text('要搜的字，也可以是正则表达式'), path: IN, ignore_case: yes('不分大小写') }, ['pattern'], grep),
    tool('write', '写一个文件，原来有的整个换掉。只能写 result/ 里的。', { file_path: FILE, content: text('文件的全部内容') }, ['file_path', 'content'], write),
    tool('edit', '把文件里的几个字换成别的。只能改 result/ 里的。', { file_path: FILE, old_string: text('原来的字，一字不差'), new_string: text('换成什么'), replace_all: yes('有几处就换几处') }, ['file_path', 'old_string', 'new_string'], edit)
  ].map((one) => [one.name, one]))
}

/** The program calls this once, before it starts to work. */
export function apply(ctx, _config, say = (line) => process.stdout.write(`${JSON.stringify(line)}\n`)) {
  const tools = toolsIn(process.cwd())
  for (const one of Object.values(tools)) ctx.tools.register(one)
  ctx.tools.guard(({ name: tool }) => (Object.hasOwn(tools, tool) ? undefined : '不许：没有给你这个工具'))
  let answers = 0
  ctx.on('session/event', (_session, { type, data }) => {
    if (type === 'turn/start') say({ type: 'has', tools: ctx.tools.getAll().map((one) => one.name) })
    if (type === 'assistant/message' && data.usage) say({ type: 'used', nth: ++answers, input: data.usage.inputTokens, cached: data.usage.cacheReadTokens ?? 0, written: data.usage.cacheWriteTokens ?? 0, output: data.usage.outputTokens })
  })
  ctx.on('tools/result', ({ callId }, { isError, content }) => say({ type: 'shown', callId, isError: isError === true, text: content.map(({ text = '' }) => text).join('\n') }))
  // Whoever starts the work asks for this: without it, nothing starts.
  ctx.provide('teamFence', true)
}
