/**
 * The team's standard of what is kept (`host/knowledge/standard.mjs`): administrators change it, each change is kept with who
 * made it and when, and one can go back to any of them. It counts from the next time that an agent goes through the sessions.
 * Any member may propose how it should read, and the agent a line of it: an administrator takes that or not.
 */
import { FIRST_STANDARD, HEADINGS, kindsIn, standardText } from '../../host/knowledge/standard.mjs'
import { now } from '../clock.mjs'
import { readable, Refusal } from '../http.mjs'
import { whyNotSafe } from './safe.mjs'

const MOST_SECTION = 6_000
const MOST_ADDITION = 4_000
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS knowledge_standards (id INTEGER PRIMARY KEY AUTOINCREMENT, repository TEXT NOT NULL, at INTEGER NOT NULL, user_id TEXT NOT NULL, words TEXT NOT NULL, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS knowledge_standard_ideas (id INTEGER PRIMARY KEY AUTOINCREMENT, state TEXT NOT NULL, at INTEGER NOT NULL, json TEXT NOT NULL);
`

/** @param {{ store: import('../store.mjs').Store, notify: (userId: string, note: object) => void, noLonger: (key: string) => void }} server */
export function createStandards({ store, notify, noLonger }) {
  const tables = store.tables(SCHEMA)

  const newestOf = (repository) => tables.get('SELECT id, json FROM knowledge_standards WHERE repository = ? ORDER BY id DESC LIMIT 1', repository)

  /** @returns {{ standard: import('../../host/knowledge/standard.mjs').Standard, additions: { repository: string, text: string }[], id: number }} `id`: of the last change; 0 while nobody has made one */
  function current() {
    const all = newestOf('')
    const additions = tables.all(`SELECT repository, json FROM knowledge_standards WHERE id IN (SELECT max(id) FROM knowledge_standards WHERE repository != '' GROUP BY repository) ORDER BY repository`)
      .map(({ repository, json }) => ({ repository, text: JSON.parse(json).text })).filter(({ text }) => text !== '')
    return { standard: all ? JSON.parse(all.json) : FIRST_STANDARD, additions, id: tables.get('SELECT coalesce(max(id), 0) AS id FROM knowledge_standards').id }
  }

  const textOf = ({ standard, additions }) => ({ text: standardText(standard, additions), kinds: kindsIn(standard) })
  /** As the agent gets it. */
  function textNow() {
    return textOf(current())
  }

  /** What somebody has written, fit to be the standard. @param {any} given */
  function from(given) {
    const standard = Object.fromEntries(HEADINGS.map(({ id, name }) => {
      const text = readable(given?.standard?.[id])
      if (text.length > MOST_SECTION) throw new Refusal(400, 'bad_input', `“${name}”太长了，最多 ${MOST_SECTION} 个字。AI 每次都要读一遍，短的才有用`)
      return [id, text]
    }))
    if (kindsIn(standard).length === 0) throw new Refusal(400, 'bad_input', '“留什么”里至少要有一种，写成“- 坑和解法：说明”这样')
    const additions = (Array.isArray(given?.additions) ? given.additions : []).map((one) => ({ repository: readable(one?.repository).slice(0, 300), text: readable(one?.text) })).filter(({ repository }) => repository)
    if (additions.some(({ text }) => text.length > MOST_ADDITION)) throw new Refusal(400, 'bad_input', `一个仓库另加的话最多 ${MOST_ADDITION} 个字`)
    const why = whyNotSafe([...Object.values(standard), ...additions.map(({ text }) => text)], { byAgent: false })
    if (why) throw new Refusal(422, 'not_safe', why)
    return { standard, additions }
  }

  /**
   * @param {{ id: string }} user @param {any} given what the page has now
   * @param {number} [basedOn] the last change that whoever writes had before them: what somebody else has written meanwhile is not written over without a word
   */
  function save(user, given, basedOn, words = '改了标准') {
    const before = current()
    if (basedOn !== undefined && basedOn !== before.id) throw new Refusal(409, 'changed', '你写的时候别人也改了标准。先看看他改了什么，再把你的加上去')
    const { standard, additions } = from(given)
    const put = (repository, json) => tables.run('INSERT INTO knowledge_standards (repository, at, user_id, words, json) VALUES (?, ?, ?, ?, ?)', repository, now(), user.id, words, JSON.stringify(json))
    tables.together(() => {
      if (JSON.stringify(standard) !== JSON.stringify(before.standard)) put('', standard)
      const wanted = new Map(additions.map(({ repository, text }) => [repository, text]))
      for (const { repository, text } of before.additions) if (!wanted.has(repository) && text) put(repository, { text: '' })
      for (const [repository, text] of wanted) if (before.additions.find((one) => one.repository === repository)?.text !== text) put(repository, { text })
    })
  }

  /** Every change, the newest first, with what stood there before it, so many at a time. @param {number} [before] only those that are older than this one */
  function history(before = 0) {
    const rows = tables.all(`SELECT c.id, c.repository, c.at, u.name, c.user_id AS userId, c.words, c.json,
      (SELECT json FROM knowledge_standards b WHERE b.repository = c.repository AND b.id < c.id ORDER BY b.id DESC LIMIT 1) AS before
      FROM knowledge_standards c JOIN users u ON u.id = c.user_id WHERE ? = 0 OR c.id < ? ORDER BY c.id DESC LIMIT 60`, before, before)
    const asText = (repository, json) => (repository === '' ? textOf({ standard: json ? JSON.parse(json) : FIRST_STANDARD, additions: [] }).text : json ? JSON.parse(json).text : '')
    return rows.map(({ json, before: was, ...row }) => ({ ...row, before: asText(row.repository, was), after: asText(row.repository, json) }))
  }

  /** All of it is again as it was right after that change; 0: as it was in the beginning. */
  function goBack(user, id) {
    const at = (repository) => tables.get('SELECT json FROM knowledge_standards WHERE repository = ? AND id <= ? ORDER BY id DESC LIMIT 1', repository, id)
    const repositories = tables.all(`SELECT DISTINCT repository FROM knowledge_standards WHERE repository != ''`).map(({ repository }) => repository)
    const standard = at('') ? JSON.parse(at('').json) : FIRST_STANDARD
    const additions = repositories.map((repository) => ({ repository, text: at(repository) ? JSON.parse(at(repository).json).text : '' })).filter(({ text }) => text)
    save(user, { standard, additions }, undefined, id === 0 ? '回到最早的那一份' : '回到以前的一份')
  }

  // ----- what the agent proposes -----

  /** @param {{ under: string, add?: string, takeOut?: string, why: string }[]} found */
  function propose(found) {
    const { standard } = current()
    for (const { under, add = '', takeOut = '', why } of found) {
      const heading = HEADINGS.find(({ name }) => name === under)
      const [line, gone] = [readable(add), readable(takeOut)]
      if (whyNotSafe([line, why], { byAgent: true }) || (gone && !standard[heading.id].includes(gone)) || (line && standard[heading.id].includes(line))) continue
      const idea = JSON.stringify({ under: heading.id, add: line, takeOut: gone, why })
      if (!tables.get(`SELECT 1 FROM knowledge_standard_ideas WHERE json_extract(json, '$.add') = ? AND json_extract(json, '$.takeOut') = ? AND state != 'taken'`, line, gone)) tables.run('INSERT INTO knowledge_standard_ideas (state, at, json) VALUES (?, ?, ?)', 'open', now(), idea)
    }
  }

  /** How a member would have it read. @param {any} given what they wrote @param {number} basedOn the change that they had before them @param {unknown} why */
  function suggest(user, given, basedOn, why) {
    const { standard, additions } = from(given)
    const words = String(why ?? '').trim().slice(0, 300)
    for (const old of waiting()) if (old.byId === user.id) tables.run('DELETE FROM knowledge_standard_ideas WHERE id = ?', old.id) // the newer one is what they mean
    tables.run('INSERT INTO knowledge_standard_ideas (state, at, json) VALUES (?, ?, ?)', 'open', now(), JSON.stringify({ byId: user.id, draft: { standard, additions }, basedOn, why: words }))
    for (const { id } of store.listMembers().filter(({ isAdmin }) => isAdmin)) notify(id, { key: `knowledge standard ${user.id}`, kind: 'asked', by: user.id, text: '提了知识标准的改法，等你看', quote: words })
  }

  const waiting = () => tables.all(`SELECT id, at, json FROM knowledge_standard_ideas WHERE state = 'open' ORDER BY id DESC`).map(({ json, ...idea }) => ({ ...idea, ...JSON.parse(json) }))
  /** For the page: of a member's, what it says now and what it would say; of the agent's, the line. */
  function ideas() {
    const current_ = current()
    return waiting().map(({ byId = null, draft, basedOn, under = null, add = '', takeOut = '', ...idea }) => ({
      ...idea, under, add, takeOut, by: byId && { id: byId, name: store.findUser(byId)?.name ?? '' }, isOutdated: draft !== undefined && basedOn !== current_.id,
      before: draft ? textOf(current_).text : '', after: draft ? textOf(draft).text : ''
    }))
  }

  /** An administrator takes it, or not, and then says why to whoever proposed it. */
  function settle(user, id, isTaken, why) {
    const idea = waiting().find((one) => one.id === id)
    if (!idea) throw new Refusal(404, 'not_found', '这一条已经处理过了')
    const words = String(why ?? '').trim().slice(0, 300)
    if (!isTaken && idea.byId && idea.byId !== user.id && !words) throw new Refusal(400, 'bad_input', '写一句为什么，提的人看得到')
    tables.together(() => {
      if (isTaken && idea.draft) save(user, idea.draft, undefined, `发布了 ${store.findUser(idea.byId)?.name ?? '同事'} 提的改法`)
      else if (isTaken) {
        const { standard, additions } = current()
        const lines = standard[idea.under].split('\n')
        const at = idea.takeOut ? lines.findIndex((line) => line.includes(idea.takeOut)) : -1
        const changed = at === -1 ? [...lines, ...(idea.add ? [idea.add] : [])] : [...lines.slice(0, at), ...(idea.add ? [idea.add] : []), ...lines.slice(at + 1)]
        save(user, { standard: { ...standard, [idea.under]: changed.join('\n') }, additions }, undefined, '采纳了 AI 建议的一行')
      }
      tables.run('UPDATE knowledge_standard_ideas SET state = ? WHERE id = ?', isTaken ? 'taken' : 'left', id)
    })
    if (idea.byId) noLonger(`knowledge standard ${idea.byId}`)
    if (idea.byId && idea.byId !== user.id) notify(idea.byId, { key: `knowledge standard settled ${id}`, kind: 'settled', by: user.id, text: isTaken ? '发布了你提的标准改法' : '退回了你提的标准改法', quote: words })
  }

  return { now: current, kinds: () => kindsIn(current().standard), textNow, save, goBack, history, propose, suggest, ideas, settle }
}
