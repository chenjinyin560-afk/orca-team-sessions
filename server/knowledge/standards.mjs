/**
 * The team's standard of what is kept (`host/knowledge/standard.mjs`): one text for all repositories, and for each repository an
 * addition of its own. Everybody in the team changes it, a section at a time, each change is kept with who made it and when, and one
 * can go back to any of them. It counts from the next time that an agent goes through the sessions.
 */
import { FIRST_STANDARD, HEADINGS, kindsIn, standardText } from '../../host/knowledge/standard.mjs'
import { now } from '../clock.mjs'
import { readable, Refusal } from '../http.mjs'
import { whyNotSafe } from './safe.mjs'

const [MOST_SECTION, MOST_ADDITION, MOST_REPOSITORY] = [6_000, 4_000, 300]
/** Changes that are read at a time. */
const AT_ONCE = 50
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS knowledge_standards (id INTEGER PRIMARY KEY AUTOINCREMENT, repository TEXT NOT NULL, at INTEGER NOT NULL, user_id TEXT NOT NULL, words TEXT NOT NULL, json TEXT NOT NULL);
`

/** @param {{ store: import('../store.mjs').Store }} server */
export function createStandards({ store }) {
  const tables = store.tables(SCHEMA)

  /** What stands in the text of one of them after a change of it: '' is the one for all repositories. */
  const asKept = (repository, json) => (repository === '' ? json ? JSON.parse(json) : FIRST_STANDARD : json ? JSON.parse(json).text : '')
  const newestOf = (repository) => asKept(repository, tables.get('SELECT json FROM knowledge_standards WHERE repository = ? ORDER BY id DESC LIMIT 1', repository)?.json)

  /** @returns {{ standard: import('../../host/knowledge/standard.mjs').Standard, additions: { repository: string, text: string }[] }} */
  function current() {
    const repositories = tables.all(`SELECT DISTINCT repository FROM knowledge_standards WHERE repository != '' ORDER BY repository`).map(({ repository }) => repository)
    return { standard: newestOf(''), additions: repositories.map((repository) => ({ repository, text: newestOf(repository) })).filter(({ text }) => text !== '') }
  }

  /** As the agent gets it. */
  function textNow() {
    const { standard, additions } = current()
    return { text: standardText(standard, additions), kinds: kindsIn(standard) }
  }

  const put = (user, repository, words, kept) => void tables.run('INSERT INTO knowledge_standards (repository, at, user_id, words, json) VALUES (?, ?, ?, ?, ?)', repository, now(), user.id, words, JSON.stringify(repository === '' ? kept : { text: kept }))

  /**
   * Another text for one section, or for what one repository adds.
   * @param {{ id: string }} user
   * @param {{ repository?: unknown, section?: unknown, text?: unknown, was?: unknown }} asked `was`: what stood there when this person began. What somebody else has written there meanwhile is not written over without a word; another section is no matter of theirs
   */
  function save(user, { repository: asked, section, text: given, was }) {
    const repository = readable(asked).slice(0, MOST_REPOSITORY)
    const heading = repository === '' ? HEADINGS.find(({ id }) => id === section) : null
    if (repository === '' && !heading) throw new Refusal(400, 'bad_input', '没有这一段')
    const kept = newestOf(repository)
    const before = heading ? kept[heading.id] : kept
    if (was !== before) throw new Refusal(409, 'changed', '你写的时候，别人也改了这一段。先看看他写的')
    const text = readable(given)
    const [name, most] = heading ? [heading.name, MOST_SECTION] : ['另加的话', MOST_ADDITION]
    if (text.length > most) throw new Refusal(400, 'bad_input', `“${name}”太长了，最多 ${most} 个字。AI 每次都要读一遍，短的才有用`)
    if (heading?.id === 'keep' && kindsIn({ ...kept, keep: text }).length === 0) throw new Refusal(400, 'bad_input', '“留什么”里至少要有一种，写成“- 坑和解法：说明”这样')
    const why = whyNotSafe([text], { byAgent: false })
    if (why) throw new Refusal(422, 'not_safe', why)
    if (text === before) return
    put(user, repository, heading ? `改了“${heading.name}”` : text === '' ? '不再另加' : before === '' ? '另加了几句' : '改了几句', heading ? { ...kept, [heading.id]: text } : text)
  }

  /** Every change of one of them, the newest first, with what stood there before it, so many at a time. `nth`: which version it made. @param {{ repository?: unknown, before?: unknown }} asked `before`: only those that are older than this one */
  function history({ repository: asked, before }) {
    const [repository, until] = [String(asked ?? ''), Number(before) || 0]
    const rows = tables.all(`SELECT c.id, c.at, u.name, c.user_id AS userId, c.words, c.json, (SELECT count(*) FROM knowledge_standards b WHERE b.repository = c.repository AND b.id <= c.id) AS nth,
      (SELECT json FROM knowledge_standards b WHERE b.repository = c.repository AND b.id < c.id ORDER BY b.id DESC LIMIT 1) AS was
      FROM knowledge_standards c JOIN users u ON u.id = c.user_id WHERE c.repository = ? AND (? = 0 OR c.id < ?) ORDER BY c.id DESC LIMIT ${AT_ONCE + 1}`, repository, until, until)
    const asText = (json) => (repository === '' ? standardText(asKept('', json), []) : asKept(repository, json))
    // The one for all repositories was there before anybody changed it: that is its first version.
    return { hasMore: rows.length > AT_ONCE, changes: rows.slice(0, AT_ONCE).map(({ json, was, nth, ...row }) => ({ ...row, nth: repository === '' ? nth + 1 : nth, before: asText(was), after: asText(json) })) }
  }

  /** It is again as it was right after that change, and the others stay as they are; 0: as it was in the beginning. @param {{ repository?: unknown, id?: unknown }} asked */
  function goBack(user, { repository: asked, id }) {
    const [repository, wanted] = [String(asked ?? ''), Number(id) || 0]
    const row = tables.get('SELECT json FROM knowledge_standards WHERE repository = ? AND id = ?', repository, wanted)
    if (wanted !== 0 && !row) throw new Refusal(404, 'not_found', '没有这一版')
    const then = asKept(repository, row?.json)
    if (JSON.stringify(then) !== JSON.stringify(newestOf(repository))) put(user, repository, '退回到以前的一版', then)
  }

  return { now: current, kinds: () => kindsIn(current().standard), textNow, save, history, goBack }
}
