/**
 * How the agents go through the sessions: a few at a time each read some of them and write down what they saw, and then one
 * puts that together with the present knowledge into a new version.
 *
 * This only starts them, one after the other, and notes how far they have read. What is worth keeping is for them to say, by
 * the team's own standard. Before each one it is asked anew whether it may be started, and what it may cost.
 */
import { shortened } from '../../host/knowledge/text.mjs'
import { nextStandard, partsOf, readUpTo, resultIn } from './folder.mjs'
import { problemsOf } from './result-form.mjs'
import { shown } from './session-text.mjs'
import { againWords, putTogetherWords, readWords } from './task.mjs'

/** After so long no more sessions are begun: what was read is worth nothing before it is put together. */
const READS_FOR = 110 * 60_000
/** More at once, and one account comes to its limit, and the server to its knees. */
const AT_ONCE = 3
/** Of the amount that a run may cost, how much goes into reading. */
const FOR_READING = 0.7
/** How often an agent may put right what it has written in a form that cannot be read. */
const TRIES = 2

/** The sessions that were not read, by what was seen here and not by what an agent says of itself. `wasTried`: somebody was at it, and got no line further. @typedef {{ name: string, why: string, wasTried: boolean }[]} Unread */
/** Up to where each session was read without a gap, by the number of the last line; null: to its end. What is not in here was not read. @typedef {Map<string, number | null>} UpTo */
/**
 * @param {object} job
 * @param {Awaited<ReturnType<typeof import('./agent/work.mjs').agentsAtWork>>} job.agents
 * @param {import('./agent/kinds.mjs').Kind} job.def
 * @param {string} job.folder laid out by `folder.mjs`
 * @param {string} job.model
 * @param {Record<string, string>} job.names session -> its title
 * @param {Record<string, number>} job.froms session -> up to where it was read before
 * @param {{ name: string, text: string, kinds: string[] }[]} job.standards
 * @param {ReturnType<ReturnType<typeof import('./month.mjs').createMonth>['purseOf']>} job.purse what all agents together may use
 * @param {() => string} job.whyNot why nobody is to be started any more; '' while somebody may be
 * @param {AbortSignal} job.signal somebody has ended all of it: then nobody has failed
 * @param {(read: number, all: number) => void} job.onRead how many of the sessions were read by now
 * @returns {Promise<{ why: string, results: any[], note: string, unread: Unread, upTo: UpTo, wasForNothing: boolean }>} `why`: why it did not come to its end; '' when it did. `wasForNothing`: an agent was at it to put together what was read, and it came to nothing
 */
export async function goThrough(job) {
  const { agents, folder, standards } = job
  const results = []
  let [why, note, wasForNothing] = ['', '', false]
  /** @type {{ unread: Unread, upTo: UpTo }} */
  let read = { unread: [], upTo: new Map() }
  agents.step('读现在的知识')
  for (let nth = 0; nth < standards.length && why === ''; nth++) {
    if (standards.length > 1) agents.say(`===== 照${standards[nth].name}整理 =====`)
    // Each of the texts that are tried gets its share of what the run may cost.
    read = await readAll(job, (nth + FOR_READING) / standards.length)
    if (read.upTo.size === 0) why = read.unread[0]?.why || '没有会话可以读'
    else {
      const put = await putTogether(job, standards[nth].kinds, read, (nth + 1) / standards.length)
      why = put.why
      wasForNothing = why !== '' && put.wasTried
    }
    const came = resultIn(folder)
    results.push(came.result)
    note = agents.clean(shown(came.note))
    if (standards.length > 1) nextStandard(folder, nth, standards)
  }
  agents.say(why ? `没有整理完：${why}。` : '整理好了。')
  return { why, results, note, ...read, wasForNothing }
}

/**
 * Starts one, as far as there is money for it and nobody has anything against it. `wasTried`: it was at it, by its own account. One that never got
 * so far, as with a key that is worth nothing any more, has cost nothing, and what it was to read is not to blame.
 */
async function started({ agents, def, folder, model, purse, whyNot, signal }, share, { words, who = '' }) {
  const why = agents.stopped() || whyNot()
  if (why) return { why, seen: new Map(), wasTried: false }
  return { seen: new Map(), wasTried: false, ...await purse.pay(share, (limit) => agents.work({ args: def.args({ folder, model, limit }), limit, words, who }).then((came) => ({ ...came, wasTried: came.uses.length > 0 && !signal.aborted }))) }
}

/** The first step: every part of the sessions by an agent of its own, a few at once. One that fails does not take the others along. @returns {Promise<{ unread: Unread, upTo: UpTo }>} */
async function readAll(job, part) {
  const { folder, names, froms, onRead } = job
  const [parts, until, upTo] = [partsOf(folder), Date.now() + READS_FOR, new Map()]
  /** @type {Unread} */
  const unread = []
  const all = parts.flat().length
  let read = 0
  onRead(0, all)
  const areSeveral = parts.length > 1
  const inTurn = async () => {
    for (let some = parts.shift(); some; some = parts.shift()) {
      const who = areSeveral ? shortened(names[some[0]] ?? some[0], 10) : ''
      const { why, seen, wasTried } = Date.now() > until ? { why: '时间不够，没轮到', seen: new Map(), wasTried: false } : await started(job, { part, among: AT_ONCE }, { words: readWords(some), who })
      for (const name of some) {
        const to = readUpTo(folder, name, seen, froms[name] ?? 0)
        if (to === 0) unread.push({ name, why: why || 'AI 没有从头读它，或者没有写笔记', wasTried })
        else upTo.set(name, to)
      }
      onRead(read += some.length, all)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, inTurn))
  return { unread, upTo }
}

/** The second step, by one agent. @param {{ unread: Unread, upTo: UpTo }} read @returns {Promise<{ why: string, wasTried: boolean }>} `why`: why it did not come to its end */
async function putTogether(job, kinds, { unread, upTo }, part) {
  const { agents, folder } = job
  agents.step('把笔记放在一起看')
  const partly = [...upTo].filter(([, to]) => to !== null).map(([name]) => name)
  let { why, wasTried } = await started(job, { part }, { words: putTogetherWords(unread.map(({ name }) => name), partly) })
  for (let tries = 0; tries < TRIES && why === ''; tries++) {
    const problems = problemsIn(folder, kinds)
    if (problems.length === 0) break
    agents.say(`写的结果有 ${problems.length} 处不合格式，让它改一遍。`)
    agents.step('改格式不对的地方')
    ;({ why } = await started(job, { part }, { words: againWords(problems) }))
  }
  // What still is not as it should be is left out one by one afterwards: it does not take the rest along.
  return { why: why || (resultIn(folder).result === null ? '没有写出结果' : ''), wasTried }
}

/** Nothing written at all is a problem of its own: “nothing to note” is said by an empty list. */
function problemsIn(folder, kinds) {
  const { exists, result } = resultIn(folder)
  if (!exists) return ['没有写 result/changes.json']
  return result === null ? ['result/changes.json 不是 JSON，读不了'] : problemsOf(result, kinds)
}
