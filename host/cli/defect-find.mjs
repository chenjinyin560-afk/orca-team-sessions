/** Which defect is meant: the number as people say it, a link, or none at all for the one that this session was given. And which defects there are. */
import { ago, inLine } from './output.mjs'
import { TeamError } from './part.mjs'

const LINK = /^https:\/\/project\.feishu\.cn\/[^/\s?#]+\/[^/\s?#]+\/detail\/\d+/
const NUMBER = /^(?:#|…|\.{3})?(\d{2,})$/
export const isDefect = (word) => word !== undefined && (LINK.test(word) || NUMBER.test(word))

/** As people have it before their eyes: all numbers of a space begin alike. */
export const short = (number) => (number.length > 6 ? `…${number.slice(-4)}` : `#${number}`)
export const names = (people) => people.map(({ name }) => name).join('、')

/** The defects of one iteration, each with where it is and the names of its people. */
async function defectsIn(ask, { space, id, name }) {
  const { defects, people, me, more } = await ask('feishu.project.defects', { space, iteration: id })
  const called = (keys) => keys.map((key) => people[key]).filter(Boolean).join('、')
  return { more, defects: defects.map((one) => ({
    ...one, space, iteration: name, isMine: one.waits.includes(me.key), isReported: one.reporter === me.key, waitsFor: called(one.waits), fixedBy: called(one.fixers), reportedBy: people[one.reporter] ?? ''
  })) }
}

export const running = async (ask) => (await ask('feishu.project.iterations', {})).iterations.filter(({ isDone }) => !isDone)

/** All that is in the iterations that run. */
export async function openDefects(ask) {
  const read = await Promise.all((await running(ask)).map((one) => defectsIn(ask, one)))
  return read.flatMap(({ defects }) => defects)
}

/** @returns the iteration that is called so, or has this in its name, and its defects */
export async function iterationCalled(ask, typed) {
  const { iterations } = await ask('feishu.project.iterations', {})
  const wanted = typed.trim().toLowerCase()
  const found = iterations.filter(({ id, name }) => id === wanted || name.toLowerCase() === wanted)
  const near = found.length > 0 ? found : iterations.filter(({ name }) => name.toLowerCase().includes(wanted))
  const one = near.find(({ isDone }) => !isDone) ?? near[0]
  if (!one) throw new TeamError('nothing', `没有找到叫“${inLine(typed)}”的迭代。`, ['team defect list   看有哪些迭代'])
  return { iteration: one, ...await defectsIn(ask, one) }
}

export function row({ number, title, state, severity, isBack, isDone, waitsFor, updatedAt }) {
  const facts = [isBack ? `${state}，退回来的` : state, severity].filter(Boolean).join(' · ')
  return `${number}  [${inLine(facts, 40)}] ${inLine(title, 80)}${isDone ? '' : `（等 ${waitsFor || '没有指给谁'}，${ago(updatedAt)}）`}`
}

/** @param {import('./part.mjs').Given} given @param {string} [typed] @returns {Promise<{ space: string, number: string }>} */
export async function refOf({ ask, here }, typed) {
  if (typed === undefined && !here.defect) throw new TeamError('usage', '不知道是哪张单：这个会话没有接过缺陷单，要写上单号。', ['team defect mine   等他处理的有哪些', 'team defect show 0003'])
  if (typed !== undefined && !isDefect(typed)) throw new TeamError('usage', `“${inLine(typed)}”不是单号。单号写最后四位就行，也可以贴链接。`, ['team defect show 0003'])
  const end = NUMBER.exec(typed ?? '')?.[1]
  const wanted = typed === undefined || (end && here.defect?.endsWith(end)) ? here.defect : end ?? typed
  const found = await ask('cli.defect.find', { typed: wanted })
  if (found.length === 1) return { space: found[0].space, number: found[0].number }
  if (found.length > 1) throw new TeamError('usage', [`“${wanted}”对得上 ${found.length} 张，写全单号：`, ...found.slice(0, 8).map(({ number, title }) => `${number}  ${inLine(title, 80)}`)].join('\n'))
  throw new TeamError('nothing', `在进行中的迭代里没有找到 ${inLine(wanted, 60)}。单子不在里面了（迭代结束了，或者移到别处了），就要写全单号或者贴链接。`, ['team defect mine', 'team defect list'])
}

/** The defect that a call begins with, if it does, and what comes after it. */
export async function defectFirst(given) {
  const [first, ...rest] = given.words
  return isDefect(first) ? { ref: await refOf(given, first), rest } : { ref: await refOf(given), rest: given.words }
}
