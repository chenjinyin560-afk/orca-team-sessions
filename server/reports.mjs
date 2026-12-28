/**
 * What went wrong at anybody's computer and at this server, for whoever looks into it: `node server/reports.mjs --hours 2`, with the
 * same DATA as the server. What is the same failure stands there once: how often, whose, in which versions, when last, where in
 * the code, and what was done before. It only reads, and the server can run meanwhile.
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { reading } from './copy-beside.mjs'
import { readKinds } from './reports/reading.mjs'
import { REPORTS_FILE } from './reports/kept.mjs'

const HOUR = 3_600_000
const LEVELS = ['error', 'warn', 'info']
const USAGE = `用法：node server/reports.mjs [--hours 24] [--level ${LEVELS.join('|')}] [--person 小李] [--code panel.draw] [--json]
  --hours   只看最近多少小时里报上来的，不写就是 24
  --level   error 出错，warn 有问题，info 版本这类情况；不写就都看
  --person  只看这个人的电脑上的
  --code    只看这一种
  --json    给程序读`

const folder = path.resolve(process.env.DATA ?? 'data')
const options = optionsFrom()
const people = namesIn(path.join(folder, 'team-sessions.db'))
const asked = { since: Date.now() - options.hours * HOUR, level: options.level, code: options.code, ...(options.person !== undefined && { person: idOf(options.person) }) }
const kinds = kindsIn(path.join(folder, REPORTS_FILE))
console.log(options.json ? JSON.stringify(kinds.map(forPrograms), null, 2) : [summary(), ...kinds.map(inWords)].join('\n\n'))

function optionsFrom() {
  const text = { type: /** @type {const} */ ('string') }
  try {
    const { values } = parseArgs({ options: { hours: text, level: text, person: text, code: text, json: { type: 'boolean' } } })
    const hours = Number(values.hours ?? 24)
    if (!(hours > 0) || (values.level !== undefined && !LEVELS.includes(values.level))) giveUp(USAGE)
    return { ...values, hours }
  } catch {
    return giveUp(USAGE)
  }
}

function giveUp(why) {
  console.error(why)
  process.exit(1)
}

/** @returns {Map<string, string>} the name of everyone who is in the team or was, by id */
function namesIn(file) {
  if (!existsSync(file)) giveUp(`没有找到 ${file}。DATA 要和服务器用的一样`)
  return reading(file, (data) => new Map(data.prepare('SELECT id, name FROM users').all().map(({ id, name }) => [String(id), String(name)])))
}

function idOf(name) {
  return [...people].find(([, one]) => one === name)?.[0] ?? giveUp(`团队里没有叫「${name}」的人。有：${[...people.values()].join('、')}`)
}

function kindsIn(file) {
  if (!existsSync(file)) giveUp(`没有找到 ${file}：服务器还是没有这一块的旧版本，或者从来没有存成过，看看服务器自己的日志`)
  try {
    return reading(file, (data) => readKinds((sql) => data.prepare(sql), asked))
  } catch (error) {
    return giveUp(`读不了 ${file}：${error.message}`)
  }
}

function summary() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const which = [options.level, options.code, options.person && `${options.person} 的`].filter(Boolean).join('，')
  if (kinds.length === 0) return `最近 ${options.hours} 小时${which && `（${which}）`}没有报上来的。`
  const times = kinds.reduce((sum, kind) => sum + kind.times, 0)
  const who = new Set(kinds.flatMap((kind) => kind.people))
  return `最近 ${options.hours} 小时${which && `（${which}）`}：${kinds.length} 种，${times} 次，${who.size} 个人。时间是 ${zone} 的。`
}

/** Of a kind, what whoever looks into it reads first, and the newest of it in full. */
function inWords({ times, people: ids, versions, last, newest }, at) {
  const { level, code, where, text, stack, ms, trail, person, from } = newest
  const indented = (lines) => lines.map((line) => `     ${line}`)
  const steps = trail.map((step) => [momentOf(step.at), step.what, step.ms !== undefined && `${step.ms} 毫秒`, step.ok === false && '没成'].filter(Boolean).join('  '))
  return [
    `${at + 1}. ${level}  ${code}（${where}）  ${times} 次  ${ids.length > 0 ? `${ids.length} 个人：${ids.map(nameOf).join('、')}` : '服务器自己'}  版本 ${versions.join('、') || '不知道'}  最近 ${momentOf(last)}`,
    `   ${text.replaceAll('\n', '\n   ')}${ms === null ? '' : `（${ms} 毫秒）`}`,
    ...(stack ? ['   栈：', ...indented(stack.split('\n'))] : []),
    ...(steps.length > 0 ? ['   出错前几步：', ...indented(steps)] : []),
    `   最近这一次：${person ? nameOf(person) : '服务器'}，${aboutComputer(from)}`
  ].join('\n')
}

function nameOf(id) {
  return people.get(id) ?? '不在团队里的人'
}

function aboutComputer({ place, computer, plugin, program, orca, os, tools }) {
  const known = { 在: place, 电脑: computer, 插件: plugin, 小程序: program, Orca: orca, 系统: os, ...tools }
  return Object.entries(known).filter(([, value]) => value !== '' && value !== null).map(([name, value]) => `${name} ${value}`).join('，')
}

/** In the time zone of whoever runs this, with the day: `12-25 13:57:04`. */
function momentOf(at) {
  const on = new Date(at)
  const two = (number) => String(number).padStart(2, '0')
  return `${two(on.getMonth() + 1)}-${two(on.getDate())} ${[on.getHours(), on.getMinutes(), on.getSeconds()].map(two).join(':')}`
}

function forPrograms({ people: ids, newest, ...kind }) {
  return { ...kind, people: ids.map(nameOf), newest: { ...newest, person: newest.person ? nameOf(newest.person) : null } }
}
