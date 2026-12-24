/**
 * How the agents go through the sessions: a few at a time each read some of them and write down what they saw, and then one
 * puts that together with the present knowledge into a new version.
 *
 * This only starts them, one after the other, and notes what they have read and what it cost. What is worth keeping is for
 * them to say, by the team's own standard.
 */
import { shortened } from '../../host/knowledge/text.mjs'
import { hasNotes, nextStandard, partsOf, resultIn } from './folder.mjs'
import { problemsOf } from './result-form.mjs'
import { againWords, putTogetherWords, readWords } from './task.mjs'

/** After so long no more sessions are begun: what was read is worth nothing before it is put together. */
const READS_FOR = 110 * 60_000
/** More at once, and one account comes to its limit, and the server to its knees. */
const AT_ONCE = 3
/** Of the amount that a run may cost, how much goes into reading; and what is not worth starting anybody for. */
const [FOR_READING, LEAST_DOLLARS] = [0.7, 0.05]
/** How often an agent may put right what it has written in a form that cannot be read. */
const TRIES = 2

/** @typedef {{ name: string, why: string }[]} Unread the sessions that were not read, by what was seen here and not by what an agent says of itself */
/**
 * @param {object} job
 * @param {Awaited<ReturnType<typeof import('./agent/work.mjs').agentsAtWork>>} job.agents
 * @param {import('./agent/kinds.mjs').Kind} job.def
 * @param {string} job.folder laid out by `folder.mjs`
 * @param {string} job.model
 * @param {Record<string, string>} job.names session -> its title
 * @param {{ name: string, text: string, kinds: string[] }[]} job.standards
 * @param {{ dollars: number, tokens: number }} job.most what all agents together may use, in the unit that they tell
 * @param {(read: number, all: number) => void} job.onRead how many of the sessions were read by now
 * @returns {Promise<{ why: string, results: any[], note: string, unread: Unread }>} `why`: why it did not come to its end; '' when it did
 */
export async function goThrough(job) {
  const { agents, folder, standards, most } = job
  const results = []
  let [why, note, unread] = ['', '', []]
  agents.step('读现在的知识')
  for (let nth = 0; nth < standards.length && why === ''; nth++) {
    if (standards.length > 1) agents.say(`===== 照${standards[nth].name}整理 =====`)
    // Each of the texts that are tried gets its share of what the run may cost.
    const [spent, until] = [agents.spent().dollars, most.dollars * (nth + 1) / standards.length]
    unread = await readAll(job, spent + (until - spent) * FOR_READING)
    if (partsOf(folder).flat().every((name) => unread.some((one) => one.name === name))) why = unread[0]?.why || '没有会话可以读'
    else why = await putTogether(job, standards[nth].kinds, unread, until)
    const came = resultIn(folder)
    results.push(came.result)
    note = came.note
    if (standards.length > 1) nextStandard(folder, nth, standards)
  }
  agents.say(why ? `没有整理完：${why}。` : '整理好了。')
  return { why, results, note, unread }
}

/** The first step: every part of the sessions by an agent of its own, a few at once. One that fails does not take the others along. @returns {Promise<Unread>} */
async function readAll({ agents, def, folder, model, names, most, onRead }, dollars) {
  const [parts, until, unread] = [partsOf(folder), Date.now() + READS_FOR, []]
  const all = parts.flat().length
  let read = 0
  onRead(0, all)
  const areSeveral = parts.length > 1
  const share = () => (def.unit === 'dollars' ? (dollars - agents.spent().dollars) / AT_ONCE : usedUp(agents.spent(), most.tokens) ? 0 : 1)
  const inTurn = async () => {
    for (let part = parts.shift(); part; part = parts.shift()) {
      const rest = share()
      const whyNot = agents.stopped() || (rest < LEAST_DOLLARS ? '到了上限，没轮到' : Date.now() > until ? '时间不够，没轮到' : '')
      if (whyNot) {
        unread.push(...part.map((name) => ({ name, why: whyNot })))
        continue
      }
      const who = areSeveral ? shortened(names[part[0]] ?? part[0], 10) : ''
      const { why, opened } = await agents.work({ args: def.args({ folder, model, dollars: rest }), words: readWords(part), who })
      const missed = part.filter((name) => !hasNotes(folder, name) || (def.tools !== null && !opened.has(name)))
      unread.push(...missed.map((name) => ({ name, why: why || 'AI 没有打开它' })))
      onRead(read += part.length, all)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, inTurn))
  return unread
}

const usedUp = ({ input, output }, tokens) => input + output >= tokens

/** The second step, by one agent. @returns {Promise<string>} why it did not come to its end */
async function putTogether({ agents, def, folder, model }, kinds, unread, dollars) {
  const args = () => def.args({ folder, model, dollars: Math.max(LEAST_DOLLARS, dollars - agents.spent().dollars) })
  agents.step('把笔记放在一起看')
  let { why } = await agents.work({ args: args(), words: putTogetherWords(unread.map(({ name }) => name)) })
  for (let tries = 0; tries < TRIES && why === ''; tries++) {
    const problems = problemsIn(folder, kinds)
    if (problems.length === 0) break
    agents.say(`写的结果有 ${problems.length} 处不合格式，让它改一遍。`)
    agents.step('改格式不对的地方')
    ;({ why } = await agents.work({ args: args(), words: againWords(problems) }))
  }
  // What still is not as it should be is left out one by one afterwards: it does not take the rest along.
  return why || (resultIn(folder).result === null ? '没有写出结果' : '')
}

/** Nothing written at all is a problem of its own: “nothing to note” is said by an empty list. */
function problemsIn(folder, kinds) {
  const { exists, result } = resultIn(folder)
  if (!exists) return ['没有写 result/changes.json']
  return result === null ? ['result/changes.json 不是 JSON，读不了'] : problemsOf(result, kinds)
}
