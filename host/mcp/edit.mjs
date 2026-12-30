/**
 * Puts one entry into a file of an agent's, or takes one out, and leaves every other character of it as it is: the notes
 * that people wrote, the order, and how it is indented. What comes out is read again and compared: if anything but that
 * one entry were another one, nothing is written.
 */
import { isDeepStrictEqual } from 'node:util'
import { parseLooseJson } from '../loose-json.mjs'
import { parse as parseToml } from '../vendor/smol-toml/parse.js'

export class EditError extends Error {}

const withoutMark = (text) => text.replace(/^\uFEFF/, '')
/** @param {'json' | 'toml'} format @returns {Record<string, any>} */
export function readSettings(text, format) {
  const words = withoutMark(text)
  if (words.trim() === '') return {}
  return JSON.parse(JSON.stringify(format === 'toml' ? parseToml(words) : parseLooseJson(words)))
}

/** What stands under these names, if they lead to something. */
export const under = (settings, names) => names.reduce((all, name) => (all !== null && typeof all === 'object' && Object.hasOwn(all, name) ? all[name] : undefined), settings)

/** The same settings with that one entry, or without it where `entry` is undefined. */
function changed(settings, names, name, entry) {
  const all = structuredClone(settings)
  let at = all
  for (const one of names) at = at[one] ??= {}
  if (entry === undefined) delete at[name]
  else at[name] = entry
  return all
}

/** @param {string} text @param {{ format: 'json' | 'toml', under: string[] }} where @param {string} name @param {object} entry @returns {string} */
export function withEntry(text, { format, under: names }, name, entry) {
  const before = readSettings(text, format)
  const after = format === 'toml' ? withTable(text, names, name, entry) : withProperty(text, names, name, entry)
  return checked(after, format, changed(before, names, name, entry))
}

/** @returns {string} */
export function withoutEntry(text, { format, under: names }, name) {
  const before = readSettings(text, format)
  if (under(before, [...names, name]) === undefined) return text
  const after = format === 'toml' ? withoutTable(text, names, name) : withoutProperty(text, names, name)
  return checked(after, format, changed(before, names, name, undefined))
}

/** A list of servers that was not there before, or has nothing in it any more, is the same as none. */
function checked(text, format, wanted) {
  let is
  try {
    is = readSettings(text, format)
  } catch {
    is = null
  }
  const plain = (settings) => JSON.parse(JSON.stringify(settings, (_, value) => (value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0 ? undefined : value)) ?? '{}') // nothing is in all of it
  if (is === null || !isDeepStrictEqual(plain(is), plain(wanted))) throw new EditError('这个文件的写法比较特别，没有动它')
  return text
}

// ----- JSON -----

/** @typedef {{ start: number, end: number, members?: { name: string, start: number, value: Node }[] }} Node */

/** Where in the text each thing stands that has a name. Notes and a comma too many are passed by. @returns {Node} */
function placesIn(text) {
  let at = 0
  const blank = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)+/y
  const skip = () => {
    blank.lastIndex = at
    if (blank.test(text)) at = blank.lastIndex
  }
  const string = () => {
    const from = at++
    while (at < text.length && text[at] !== '"') at += text[at] === '\\' ? 2 : 1
    at++
    return text.slice(from, at)
  }
  /** @returns {Node} */
  const value = () => {
    skip()
    const start = at
    const open = text[at]
    if (open === '"') string()
    else if (open === '{' || open === '[') {
      const members = []
      at++
      for (skip(); at < text.length && text[at] !== '}' && text[at] !== ']'; skip()) {
        if (text[at] === ',') {
          at++
          continue
        }
        if (open === '[') {
          value()
          continue
        }
        if (text[at] !== '"') throw new EditError('这个文件的写法读不懂，没有动它')
        const from = at
        const name = JSON.parse(string())
        skip()
        at++ // the colon
        members.push({ name, start: from, value: value() })
      }
      at++
      return { start, end: at, ...(open === '{' && { members }) }
    } else while (at < text.length && !/[\s,}\]/]/.test(text[at])) at++
    if (at === start) throw new EditError('这个文件的写法读不懂，没有动它')
    return { start, end: at }
  }
  return value()
}

const indentAt = (text, at) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1))?.[0] ?? ''

function withProperty(text, names, name, entry) {
  if (withoutMark(text).trim() === '') return `${JSON.stringify(names.reduceRight((inside, one) => ({ [one]: inside }), { [name]: entry }), null, 2)}\n`
  let object = placesIn(text)
  let [key, value] = [name, entry]
  for (const [nth, one] of names.entries()) {
    const next = object.members?.find((member) => member.name === one)
    if (next?.value.members) object = next.value
    else if (next) throw new EditError('这个文件的写法读不懂，没有动它')
    else {
      [key, value] = [one, names.slice(nth + 1).reduceRight((inside, each) => ({ [each]: inside }), { [name]: entry })]
      break
    }
  }
  if (!object.members) throw new EditError('这个文件的写法读不懂，没有动它')
  const last = object.members.at(-1)
  const isOneLine = !text.slice(object.start, object.end).includes('\n')
  const outer = indentAt(text, object.start)
  const step = last && !isOneLine ? indentAt(text, last.start).slice(outer.length) || '  ' : '  '
  const indent = `${outer}${step}`
  const line = `${JSON.stringify(key)}: ${JSON.stringify(value, null, step).replaceAll('\n', `\n${indent}`)}`
  if (!last) return `${text.slice(0, object.start + 1)}\n${indent}${line}\n${outer}${text.slice(object.end - 1)}`
  const at = last.value.end
  // Where a comma stands behind the last one already, the new one goes after that.
  const [comma] = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*,/.exec(text.slice(at, object.end)) ?? ['']
  return `${text.slice(0, at)}${comma || ','}\n${indent}${line}${isOneLine ? `\n${outer}` : ''}${text.slice(at + comma.length)}`
}

function withoutProperty(text, names, name) {
  const object = names.reduce((at, one) => at?.members?.find((member) => member.name === one)?.value, placesIn(text))
  const nth = object?.members?.findIndex((member) => member.name === name) ?? -1
  if (nth === -1) return text
  const { members } = object
  const [one, next, before] = [members[nth], members[nth + 1], members[nth - 1]]
  if (next) return text.slice(0, one.start) + text.slice(next.start)
  if (before) return text.slice(0, before.value.end) + text.slice(one.value.end)
  return `${text.slice(0, one.start).trimEnd()}${text.slice(one.value.end).replace(/^\s*,?\s*/, '')}`
}

// ----- TOML -----

/** A text in TOML's quotes, which are those of JSON but for one character that JSON lets stand. */
const quoted = (value) => JSON.stringify(value).replaceAll('\x7f', '\\u007f')
const nameOf = (name) => (/^[\w-]+$/.test(name) ? name : quoted(name))

/** A new table at the end of the file belongs to nothing before it. */
function withTable(text, names, name, entry) {
  const [plain, tables] = [false, true].map((isTable) => Object.entries(entry).filter(([, value]) => (value !== null && typeof value === 'object' && !Array.isArray(value)) === isTable))
  const write = (value) => (Array.isArray(value) ? `[${value.map(write).join(', ')}]` : typeof value === 'string' ? quoted(value) : String(value))
  const head = [...names, name].map(nameOf).join('.')
  const lines = [
    `[${head}]`, ...plain.map(([key, value]) => `${nameOf(key)} = ${write(value)}`),
    ...tables.flatMap(([key, values]) => ['', `[${head}.${nameOf(key)}]`, ...Object.entries(values).map(([one, value]) => `${nameOf(one)} = ${write(value)}`)])
  ]
  const end = text.includes('\r\n') ? '\r\n' : '\n'
  return `${text.trimEnd()}${text.trim() === '' ? '' : `${end}${end}`}${lines.join(end)}${end}`
}

/** Its own table, and those that lie in it, up to the next one that is something else. */
function withoutTable(text, names, name) {
  const bare = [...names, name]
  const part = (one) => `(?:${one.replace(/[^\w]/g, '\\$&')}|"${one.replace(/[^\w]/g, '\\$&')}"|'${one.replace(/[^\w]/g, '\\$&')}')`
  const own = new RegExp(`^[ \\t]*\\[[ \\t]*${bare.map(part).join('[ \\t]*\\.[ \\t]*')}[ \\t]*(?:\\.[^\\]]*)?\\][ \\t]*(?:#.*)?$`)
  let isOwn = false
  const kept = text.split('\n').filter((line) => {
    if (/^[ \t]*\[/.test(line) && /\][ \t]*(?:#.*)?\r?$/.test(line)) isOwn = own.test(line.replace(/\r$/, ''))
    return !isOwn
  })
  return `${kept.join('\n').trimEnd()}\n`
}
