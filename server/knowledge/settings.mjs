/**
 * When the sessions are gone through, and how much may be read and spent. An agent does it on the team server itself, by itself:
 * nobody's computer, account or Orca has to do with it. Which agent that is, `agent/connection.mjs` knows.
 *
 * Anthropic's Dreams, whose way of working this has, cannot do it: it takes only sessions of its own Managed Agents, by their
 * ids (platform.claude.com/docs/en/managed-agents/dreams), and the team's are of Claude Code, Codex and others.
 */
import { now } from '../clock.mjs'
import { Refusal } from '../http.mjs'

export const TIMES = ['23:00', '02:00', '05:00']
/** Anthropic's own goes through 100 sessions at most in one go. What is left is read the next time. */
const MOST_SESSIONS = 100
/** And says to begin with a few, and to have more read once one is content with what comes of it. */
export const FIRST_SESSIONS = 10
const [MOST_DOLLARS, MOST_YUAN, MOST_TOKENS] = [5_000, 30_000, 10_000]

/** @typedef {{ isOn: boolean, at: string, since: number, sessions: number, monthly: { dollars: number, yuan: number, tokens: number }, model: string }} Settings `since`: from when on it is due each night. `monthly`: for each agent the one in its own unit, tokens in millions. `model`: '' for the one that the agent takes by itself */
/** @type {Settings} */
const FIRST = { isOn: true, at: '02:00', since: 0, sessions: 40, monthly: { dollars: 30, yuan: 100, tokens: 50 }, model: '' }

/** @param {{ tables: import('./tables.mjs').Tables }} server */
export function createSettings({ tables }) {
  return { get, change }

  /** @returns {Settings} */
  function get() {
    const row = tables.get('SELECT json FROM knowledge_settings')
    const kept = row ? JSON.parse(row.json) : {}
    return { ...FIRST, ...kept, monthly: { ...FIRST.monthly, ...kept.monthly } }
  }

  /** @param {string[]} models those that the agent has */
  function change(asked, models) {
    const settings = get()
    const part = {}
    if (asked.isOn !== undefined) Object.assign(part, { isOn: asked.isOn === true, since: now() })
    if (asked.at !== undefined) {
      if (!TIMES.includes(asked.at)) throw new Refusal(400, 'bad_input', '时间不对')
      Object.assign(part, { at: asked.at, since: now() })
    }
    if (asked.sessions !== undefined) part.sessions = whole(asked.sessions, 1, MOST_SESSIONS, '每次读几个会话')
    if (asked.monthlyDollars !== undefined) part.monthly = { ...settings.monthly, dollars: whole(asked.monthlyDollars, 1, MOST_DOLLARS, '每月最多几美元') }
    if (asked.monthlyYuan !== undefined) part.monthly = { ...settings.monthly, yuan: whole(asked.monthlyYuan, 1, MOST_YUAN, '每月最多几元') }
    if (asked.monthlyTokens !== undefined) part.monthly = { ...settings.monthly, tokens: whole(asked.monthlyTokens, 1, MOST_TOKENS, '每月最多几百万 token') }
    if (asked.model !== undefined) {
      if (asked.model !== '' && !models.includes(asked.model)) throw new Refusal(400, 'bad_input', '这个 AI 没有这个模型')
      part.model = asked.model
    }
    tables.run('INSERT INTO knowledge_settings VALUES (1, ?) ON CONFLICT DO UPDATE SET json = excluded.json', JSON.stringify({ ...settings, ...part }))
  }
}

function whole(value, least, most, name) {
  const number = Math.trunc(Number(value))
  if (!Number.isFinite(number) || number < least || number > most) throw new Refusal(400, 'bad_input', `${name}，要在 ${least} 到 ${most} 之间`)
  return number
}

/** The last time that it was to begin, by the clock where the server is. */
export function lastDue(at, moment) {
  const [hours, minutes] = at.split(':').map(Number)
  const due = new Date(moment)
  due.setHours(hours, minutes, 0, 0)
  if (due.getTime() > moment) due.setDate(due.getDate() - 1)
  return due.getTime()
}
