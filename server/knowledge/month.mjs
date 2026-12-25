/**
 * What the agents on this server may use up: so much in a month, all runs together, and of that so much in one run.
 * It is asked before each of them is started, and what one is given is put aside until it has said what it used: several
 * that work at once do not each count on the same money.
 */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import { BUDGET_GONE } from './agent/kinds.mjs'

const MILLION = 1_000_000
/** With less than this left for the month, nothing is begun. */
const LEAST_LEFT = { dollars: 0.5, yuan: 1, tokens: MILLION }
/** One run does not use up the month: so much of it at most. With an account that is paid by the month there is no amount for it, and this is where one run ends that has gone astray. */
const [PART_OF_MONTH, MOST_BY_PLAN] = [0.2, { dollars: 30, yuan: 200, tokens: 60 * MILLION }]
/** What it takes to see whether an agent can be used: so much at most, and with less it is not begun. */
const FOR_A_TRY = { dollars: 1, yuan: 1, tokens: MILLION }
/** What is not worth starting anybody for. */
const LEAST = { dollars: 0.05, yuan: 0.1, tokens: 200_000 }

/** @typedef {'dollars' | 'yuan' | 'tokens'} Unit */
/** What was used before there was an agent that is paid in yuan does not have those. */
export const inUnit = (/** @type {Unit} */ unit, spent) => (unit === 'tokens' ? spent.input + spent.output : spent[unit] ?? 0)

/** @param {{ tables: import('./tables.mjs').Tables, connection: ReturnType<typeof import('./agent/connection.mjs').createConnection>, settings: ReturnType<typeof import('./settings.mjs').createSettings> }} parts */
export function createMonth({ tables, connection, settings }) {
  const unitNow = () => connection.kind()?.unit ?? 'dollars'
  const isPlanNow = () => connection.shown()?.isPlan === true
  /** The page has it in money, or in millions of tokens. */
  const onPage = (unit) => (unit === 'tokens' ? MILLION : 1)
  const mostOf = (unit) => settings.get().monthly[unit] * onPage(unit)

  /** Since the first of the month, for all that agents did here. @param {Unit} unit @param {number} [except] a run that still counts for itself */
  function spentThisMonth(unit, except = 0) {
    const first = new Date(now())
    first.setDate(1)
    first.setHours(0, 0, 0, 0)
    const rows = tables.all(`SELECT json_extract(json, '$.spent') AS spent FROM knowledge_runs WHERE asked_at >= ? AND id != ? AND json_extract(json, '$.spent') IS NOT NULL`, first.getTime(), except)
    return rows.reduce((sum, { spent }) => sum + inUnit(unit, JSON.parse(spent)), 0)
  }
  const leftThisMonth = (unit, except) => mostOf(unit) - spentThisMonth(unit, except)

  /** Why nothing that costs may be begun with an agent; '' while it may be. @param {Unit} unit */
  function whyNot(unit = unitNow(), isPlan = isPlanNow()) {
    if (isPlan || leftThisMonth(unit) >= LEAST_LEFT[unit]) return ''
    const spent = spentThisMonth(unit)
    return `这个月已经${unit === 'tokens' ? `用了 ${Math.round(spent / MILLION)} 百万 token` : `花了 ${spent.toFixed(1)} ${unit === 'dollars' ? '美元' : '元'}`}，剩下的不够再整理一次。下个月 1 号再开始，或者把上限调高`
  }

  /**
   * What one run may use, and what of it is still free. The month is looked at each time anew: somebody can have lowered the amount since.
   * @param {number} runId @param {() => object} spent what its agents have said until now that they used
   */
  function purseOf(runId, spent) {
    const [unit, isPlan] = [unitNow(), isPlanNow()]
    const most = isPlan ? MOST_BY_PLAN[unit] : Math.max(LEAST_LEFT[unit], mostOf(unit) * PART_OF_MONTH)
    let [aside, atWork] = [0, 0]
    /** @param {number} part so much of all that this run may use */
    const left = (part) => Math.min(most, isPlan ? Infinity : leftThisMonth(unit, runId)) * part - inUnit(unit, spent()) - aside
    return {
      /**
       * Has something done that costs, with so much for it as is there.
       * @template T @param {{ part: number, among?: number }} share `part`: of all that the run may use, so much may be gone after it. `among`: so many at once share what is left of that
       * @param {(limit: number) => Promise<T>} work @returns {Promise<T | { why: string }>}
       */
      async pay({ part, among = 1 }, work) {
        const limit = left(part) / Math.max(1, among - atWork)
        if (limit < LEAST[unit]) return { why: BUDGET_GONE }
        aside += limit
        atWork++
        try {
          return await work(limit)
        } finally {
          aside -= limit
          atWork--
        }
      }
    }
  }

  const inWords = (unit, amount) => (unit === 'tokens' ? `${(Math.max(0, amount) / MILLION).toFixed(1)} 百万 token` : `${unit === 'dollars' ? '$' : '¥'}${Math.max(0, amount).toFixed(2)}`)

  /**
   * Trying an agent against the wall costs as well. All that it may take is counted at once, also where the server ends in the middle of it, and
   * put right once it is known. Throws where there is not enough.
   * @param {import('./agent/kinds.mjs').Kind} def @returns {{ limit: number, settle(spent: object | null): void }} `limit`: what it may use, in its unit. `settle`: null where nothing was used
   */
  function setAside({ kind, name, unit }, isPlan, userId) {
    const [limit, left] = [FOR_A_TRY[unit], leftThisMonth(unit)]
    if (!isPlan && left < limit) throw new Refusal(409, 'spent', `试一下最多要用 ${inWords(unit, limit)}，这个月只剩 ${inWords(unit, left)}。把每月上限调高，或者等下个月 1 号`)
    const about = (spent) => JSON.stringify({ kind: 'wall', agent: { kind, name }, spent })
    const all = { dollars: 0, yuan: 0, input: 0, output: 0, cached: 0, [unit === 'tokens' ? 'input' : unit]: limit }
    const id = Number(tables.run('INSERT INTO knowledge_runs (state, asked_at, asked_by, ended_at, json) VALUES (?, ?, ?, ?, ?)', 'done', now(), userId, now(), about(all)).lastInsertRowid)
    return { limit, settle: (spent) => void tables.run('UPDATE knowledge_runs SET json = ? WHERE id = ?', about(spent), id) }
  }

  return { spent: () => spentThisMonth(unitNow()) / onPage(unitNow()), whyNot, purseOf, setAside }
}
