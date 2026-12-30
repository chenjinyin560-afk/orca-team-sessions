/**
 * What is known when something of Feishu Project could not be read, for whoever has to find out why: what was asked for,
 * how the tool ended, and what kind of thing it answered. Neither the command nor the answer is in it, as people wrote
 * what stands there: only the names of fields that the plugin looked for.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

/** What each command of the tool reads, in words. */
const READS: Record<string, string> = {
  'auth status': '有没有登录', 'auth login': '登录', 'user me': '登录的是谁', 'user search': '人的名字', 'project search': '你去过的空间',
  'workitem query': '迭代或缺陷的列表', 'workitem get': '一张单或一个迭代', 'workitem meta-types': '空间里有哪些类型', 'workitem meta-fields': '空间里有哪些栏', 'workitem meta-roles': '空间里有哪些角色',
  'workitem meta-create-fields': '新建一张单要填什么', 'workitem list-op-records': '改动记录', 'comment list': '评论', 'workflow list-state-transitions': '能改成哪些状态', 'workflow list-state-required': '改状态要填什么'
}
/** Its first two words are the tool's own; what comes behind them can be the name of somebody's file. */
export function whatIsRead([about, how]: string[]): string {
  const command = `${about} ${how}`
  return READS[command] ? `${READS[command]}（${command}）` : command
}

const PACKAGE = '@lark-project/meegle'
export const UNKNOWN = '不知道是哪一版'
/** Which one the tool is, as its package or its folder says (`get-tool.ts`). */
export function versionOf(program: string | null): string {
  if (!program) return '没有找到'
  const folder = path.dirname(program)
  try {
    const { name, version } = JSON.parse(readFileSync(path.join(folder, '..', 'package.json'), 'utf8'))
    if (name === PACKAGE) return String(version)
  } catch { /* it came without one */ }
  return /^meegle-(\d+(?:\.\d+)+)$/.exec(path.basename(folder))?.[1] ?? UNKNOWN
}

/** Its help, which it shows in the place of an answer. */
export const isHelp = (text: string): boolean => /^Usage:\s*$/m.test(text) && !/^\s*[[{]/.test(text)

/** What can be in the way to Feishu, by what the tool's own library calls it; the first that fits. */
const IN_THE_WAY: [RegExp, string][] = [
  [/proxyconnect/, '代理连不上'], [/no such host|\blookup /, '查不到飞书的地址'], [/x509|certificate|\btls: /, '这台电脑不认对方的证书'], [/refused/, '对方不接'],
  [/timed? ?out|deadline exceeded/i, '等太久没有回音'], [/\bEOF\b|reset by peer|forcibly closed/, '连上以后断了'], [/invalid character '<'/, '回来的是一个网页，不是飞书的回答'], [/unexpected end of JSON/, '回来的是空的，或者只有一半']
]
/** Where on the way to Feishu it went wrong; '' where it was not on the way. What was asked for, and by which address, is not told. */
export function whereItStuck(message = ''): string {
  const [, step] = /^(?:tool discovery failed;.*: )?(http request|decode response): /.exec(message) ?? []
  if (!step) return ''
  const why = IN_THE_WAY.find(([words]) => words.test(message))?.[1]
  return `${step === 'http request' ? '去飞书的路上' : '读飞书的回答'}（${step}）${why ? `：${why}` : ''}`
}

/** What a command cannot do without, and the tool did not find in it, by the names of its own; '' where it says nothing of that. */
export function whatIsMissing(text: string): string {
  const [, names] = /^(?:Error: )?required flag\(s\) ((?:"[\w-]{1,40}"(?:, )?)+) not set$/m.exec(text.trim()) ?? []
  return names ? `它说少了 ${names.replaceAll('"', '').replaceAll(', ', '、')}` : ''
}

/** What kind of thing the tool wrote, where that is not the JSON that it should be. */
export function shapeOf(text: string): string {
  const said = text.trim()
  if (said === '') return '空的'
  const above = said.split('\n').findIndex((line) => /^[[{]/.test(line))
  const shape = text.startsWith('\uFEFF') ? '开头有一个看不见的记号（BOM）' : said.startsWith('<') ? '不是 JSON，开头像网页' : above === 0 ? '开头是 JSON，但是没有完，或者后面多了别的'
    : above > 0 ? `前面多了 ${above} 行别的文字，后面才像 JSON` : '不是 JSON，开头是文字'
  return `${shape}（共 ${Buffer.byteLength(text)} 个字节）`
}

/** Where something stands in the answer, made of the names of fields: whatever else is used as one is not shown. */
const placeIn = (names: string[]) => names.map((name) => (name === EACH || /^\w{1,40}$/.test(name) ? name : '…')).join('.')
const EACH = '每一项'

/**
 * What `take` did not find in an answer that is JSON: it is done once more, and noted what it looks for. What it looked
 * for last, before it gave up, is what the answer does not have.
 */
export function lackIn(take: (answer: any) => unknown, answer: unknown): string {
  if (typeof answer !== 'object' || answer === null) return `是 JSON，但只是一个 ${answer === null ? 'null' : typeof answer}`
  let last: { at: string[]; of: object; missing: string[]; found: string } = { at: [], of: answer, missing: [], found: '' }
  const watched = <T extends object>(value: T, at: string[]): T => new Proxy(value, {
    get(target, name) {
      const found: unknown = Reflect.get(target, name)
      if (typeof name === 'symbol' || typeof found === 'function') return found
      if (last.of !== target) last = { at, of: target, missing: [], found: '' }
      if (found === undefined || found === null) last.missing.push(name)
      else last.found = name
      return typeof found === 'object' && found !== null ? watched(found, [...at, Array.isArray(target) ? EACH : name]) : found
    }
  })
  try {
    take(watched(answer, []))
  } catch { /* that is what is looked into */ }
  const { at, of, missing, found } = last
  const where = at.length > 0 ? `${placeIn(at)} 里` : '里面'
  // Asked for as one of many, which it is not.
  if (!Array.isArray(of) && missing.length === 1 && missing[0] in Array.prototype) return `是 JSON，但 ${placeIn(at) || '最外面'} 不是一串`
  return missing.length > 0 ? `是 JSON，${where}没有 ${missing.map((name) => placeIn([name])).join('、')}` : `是 JSON，${where}的 ${placeIn([found])} 和原来的不一样`
}
