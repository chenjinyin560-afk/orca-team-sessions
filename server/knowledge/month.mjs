/** What the agents on this server may use up: so much in a month, all runs and trials together, and of that so much in one run. */
import { now } from '../clock.mjs'

/** With less than this left for the month, nothing is begun. */
const LEAST_LEFT = { dollars: 0.5, tokens: 1 }
/** One run does not use up the month: so much of it at most. With an account that is paid by the month there is no amount for it, and this is where one run ends that has gone astray. */
const [PART_OF_MONTH, MOST_BY_PLAN] = [0.2, { dollars: 30, tokens: 60 }]
const MILLION = 1_000_000

/** @param {{ tables: import('./tables.mjs').Tables, connection: ReturnType<typeof import('./agent/connection.mjs').createConnection>, settings: ReturnType<typeof import('./settings.mjs').createSettings> }} parts */
export function createMonth({ tables, connection, settings }) {
  const unit = () => connection.kind()?.unit ?? 'dollars'
  const inUnit = (spent) => (unit() === 'dollars' ? spent.dollars : (spent.input + spent.output) / MILLION)
  /** Since the first of the month, for all that agents did here, trials as well. */
  function spentThisMonth() {
    const first = new Date(now())
    first.setDate(1)
    first.setHours(0, 0, 0, 0)
    const rows = tables.all(`SELECT json_extract(json, '$.spent') AS spent FROM knowledge_runs WHERE asked_at >= ? AND json_extract(json, '$.spent') IS NOT NULL`, first.getTime())
    return rows.reduce((sum, { spent }) => sum + inUnit(JSON.parse(spent)), 0)
  }
  const leftThisMonth = () => settings.get().monthly[unit()] - spentThisMonth()
  const isPlan = () => connection.shown()?.isPlan === true
  const isSpent = () => !isPlan() && leftThisMonth() < LEAST_LEFT[unit()]
  /** What one run may use. */
  function mostOfOne() {
    const most = isPlan() ? MOST_BY_PLAN[unit()] : Math.min(leftThisMonth(), Math.max(LEAST_LEFT[unit()], settings.get().monthly[unit()] * PART_OF_MONTH))
    return { dollars: unit() === 'dollars' ? most : MOST_BY_PLAN.dollars, tokens: (unit() === 'tokens' ? most : MOST_BY_PLAN.tokens) * MILLION }
  }
  const spentWords = () => (unit() === 'dollars' ? `花了 ${spentThisMonth().toFixed(1)} 美元` : `用了 ${Math.round(spentThisMonth())} 百万 token`)

  /** Trying an agent against the wall costs as well. */
  function noteSpent(kind, spent, userId) {
    tables.run('INSERT INTO knowledge_runs (state, asked_at, asked_by, ended_at, json) VALUES (?, ?, ?, ?, ?)', 'done', now(), userId, now(), JSON.stringify({ kind: 'wall', agent: { kind, name: kind }, spent }))
  }

  return { spent: spentThisMonth, isSpent, mostOfOne, spentWords, noteSpent }
}
