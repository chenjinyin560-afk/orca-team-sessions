/**
 * 团队知识, the skill by which every agent of the team gets at the entries: when to look, how, and a short list of what there is.
 * What an entry says does not stand in it: that is asked for at the team server (`team know show`), and is what it is now. So
 * there is a new version when entries come or go or when somebody looks for them by other words, and not with every change of one.
 *
 * It goes with the entries: whatever an administrator changes of them, a new version of this is out in the same step where its list
 * is not right any more, or nothing of it is done. Nobody publishes it on its own.
 *
 * The agents that go through the sessions write the words: when to look, and how the list is laid out. They see in the sessions where
 * one should have looked and did not, and what was looked for and not found. Their words wait beside those that are in use, until an
 * administrator publishes what was found in the same night; they are there as long as all that this night has read is open to the team.
 * `skill-text.mjs` puts them into a frame that is always the same; bringing it to every computer is of the block `skills`.
 */
import { every } from '../clock.mjs'
import { Refusal } from '../http.mjs'
import * as skillsBlock from '../skills/index.mjs'
import { unasked } from '../unasked.mjs'
import { through } from './black-out.mjs'
import { MOST_DESCRIPTION } from './result-form.mjs'
import { markOf } from './seen.mjs'
import { difference, filesOf, KEY, laidOut, numbersIn, TITLE, wordingOf } from './skill-text.mjs'

/** Until an agent has written better ones. The most telling words first: some agents only show the beginning. @type {import('./skill-text.mjs').Plan} */
const FIRST_WORDS = {
  description: '团队踩过的坑和做法。命令报错、环境连不上、要登录、发布、查日志、造测试数据之前，先来查一下有没有同事已经弄明白了。他说“这条不对”“把这次记下来”也用它。替他办事（飞书缺陷、交给同事、群里说话、装技能）不用它，用“团队助手”。',
  when: ['一条命令报错，看一眼不知道为什么：拿报错的那一行来查', '要登录、发布、部署、查日志、造测试数据'],
  topics: [], note: '第一版', why: '有知识了，还没有给大家用的技能'
}

const MINUTE = 60_000

/**
 * @typedef {import('./skill-text.mjs').Plan} Plan
 * @param {{ tables: import('./tables.mjs').Tables, store: import('../store.mjs').Store, entries: ReturnType<typeof import('./entries.mjs').createEntries>, use: ReturnType<typeof import('./use.mjs').createUse>,
 *   sources: ReturnType<typeof import('./sources.mjs').createSources>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, isOn: () => boolean, log: (line: string) => void }} parts
 */
export function createSkill({ tables, store, entries, use, sources, proposals, isOn, log }) {
  /** Of the block for skills, which has begun by the time that anybody asks; null while it is turned off. */
  function provided() {
    const block = skillsBlock.providedIn(store) ?? null
    block?.figures(KEY, (nth) => {
      const { looked, found, useful, wrong } = use.figuresOf(nth)
      return looked === 0 ? '还没有会话来查过' : `查了 ${looked} 次，找到 ${found} 次；说有用 ${useful} 次，说不对 ${wrong} 次`
    })
    block?.goesWith(KEY, () => (isOn() ? '“团队知识”跟着知识走。要退回，到“知识 → 全部 → 以前的版本”里点“回到这一版”，两样一起回去' : ''))
    return block
  }

  const version = () => provided()?.current(KEY)?.version ?? 0

  // ----- the words of the agents -----

  const wordsAt = (nth) => tables.get('SELECT json FROM knowledge_skill_words WHERE version <= ? ORDER BY version DESC LIMIT 1', nth)
  /** Those that are in use. @returns {Plan} */
  const words = () => JSON.parse(wordsAt(entries.latest())?.json ?? 'null') ?? FIRST_WORDS
  /** From this version of the entries on. */
  const putInUse = (plan) => void tables.run('INSERT INTO knowledge_skill_words (version, json) VALUES (?, ?) ON CONFLICT (version) DO UPDATE SET json = excluded.json', entries.latest(), JSON.stringify(plan))

  const putDraft = (plan) => void tables.run('INSERT INTO knowledge_skill (only, json) VALUES (1, ?) ON CONFLICT (only) DO UPDATE SET json = excluded.json', JSON.stringify(plan))
  const dropDraft = () => void tables.run('DELETE FROM knowledge_skill')
  const written = () => JSON.parse(tables.get('SELECT json FROM knowledge_skill')?.json ?? 'null')
  /** Those that wait. Of a night that has read what is not open to the whole team any more, there is nothing to be seen, as with all else that came of it. @returns {(Plan & { runId: number }) | null} */
  function draft() {
    const plan = provided() && written()
    return plan && isOpen(plan) ? plan : null
  }

  function isOpen({ runId }) {
    const run = tables.get(`SELECT json_extract(json, '$.sessions') AS sessions FROM knowledge_runs WHERE id = ?`, runId ?? 0)
    return run !== undefined && sources.areOpen(JSON.parse(run.sessions ?? '[]'))
  }

  /** What an agent would have it say from now on, by `form.mjs`. What it said of a change of its own is known by the proposal that this became. @param {number} runId @param {any} found @param {any[]} changes @param {number[]} made */
  function plan(runId, found, changes, made) {
    if (!found) return
    const whens = new Map(entries.all().map(({ id, when }) => [id, when]))
    const inUse = new Map(words().topics.flatMap(({ lines }) => lines).map((line) => [line.entry ?? proposals.entryOf(line.proposal), wordingOf(line, proposals)]))
    /** Which change is about an entry: also a line that names only the entry can have been written for what it is to say. */
    const about = new Map(changes.flatMap(({ entries: ids }, nth) => ids.map((id) => [id, nth])))
    const lineOf = ({ entry, change, line }) => {
      const nth = change ?? about.get(entry)
      const id = entry ?? changes[nth].entries[0]
      const of = [nth === undefined ? whens.get(id) : changes[nth].when ?? whens.get(id)]
      return { line, of, ...(id !== undefined && { entry: id }), ...(nth !== undefined && { proposal: made[nth] }), ...(id !== undefined && nth !== undefined && { before: inUse.get(id) ?? null }) }
    }
    putDraft({ ...found, runId, topics: found.topics.map(({ name, repository, lines }) => ({ name, repository, lines: lines.map(lineOf) })) })
  }

  /** What waited is in use. @returns {() => void} the way back: not over what somebody has published since, nor over what an agent has written since */
  function takeDraft() {
    const [before, waited] = [words(), draft()]
    if (!waited) return () => {}
    putInUse(waited)
    dropDraft()
    return () => {
      if (markOf(words()) === markOf(waited)) putInUse(before)
      if (!written()) putDraft(waited)
    }
  }

  /** Nobody wants it. @returns {() => void} the way back */
  function leaveDraft() {
    const waited = draft()
    if (waited) dropDraft()
    return () => waited && !written() && putDraft(waited)
  }

  /** It reads again as it did in that version of the entries. @returns {() => void} the way back */
  function goBack(nth) {
    const [before, then] = [words(), JSON.parse(wordsAt(nth)?.json ?? 'null') ?? FIRST_WORDS]
    if (markOf(before) !== markOf(then)) putInUse(then)
    return () => markOf(words()) === markOf(then) && markOf(before) !== markOf(then) && putInUse(before)
  }

  // ----- as it is published -----

  const filesBy = (by, all, published = proposals) => filesOf(by, laidOut(by.topics, all, published))
  /** Something was changed while the block for skills was turned off, or this server has only just begun, and may bring other words with it. */
  let isBehind = true

  /** A new version where what it says is not so any more. @param {{ id: string } | null} user who has changed the entries, or the words about them @param {string} [said] what is different in the words */
  function follow(user, said = '') {
    const block = provided()
    const all = entries.inUse()
    const now = block?.current(KEY) ?? null
    isBehind = block === null
    if (!block || (all.length === 0 && !now)) return
    const files = filesBy(words(), all)
    const [before, after] = [numbersIn(now?.files), numbersIn(files)]
    const [more, less] = [[...after].filter((id) => !before.has(id)).length, [...before].filter((id) => !after.has(id)).length]
    const counted = [more > 0 && `多了 ${more} 条`, less > 0 && `去掉 ${less} 条`].filter(Boolean).join('，')
    try {
      block.bringOut({ key: KEY, name: KEY, title: TITLE, files, note: [counted, said].filter(Boolean).join('；') || '说法改了几个字' }, user)
    } catch (error) {
      throw error instanceof Refusal ? error : new Refusal(422, 'not_publishable', `没有发布：技能“${TITLE}”的新一版放不进去。${error.message}`)
    }
  }

  function catchUp() {
    if (!isBehind || !isOn() || !provided()) return
    // A version is out, and by whose words nobody knows: it stays until somebody publishes.
    if (version() > 0 && !wordsAt(entries.latest()) && written()) return void (isBehind = false)
    follow(null, '随团队服务器更新')
  }
  const beginning = setImmediate(() => unasked(log, catchUp)) // once all blocks have begun
  const stopLooking = every(MINUTE, () => unasked(log, catchUp))

  /**
   * What it will be once these are published, just as it would go out: which version, and what is different in it. `seal`: by this
   * it is known whether it is that still when somebody presses. `version`: null where it stays as it is.
   * @param {any[]} found those that are ticked @returns {{ version: number | null, lines: import('./skill-text.mjs').Changed[], why: string, hasWords: boolean, seal: string }}
   */
  function coming(found) {
    const block = provided()
    if (!block) return { version: null, lines: [], why: '', hasWords: false, seal: '' }
    const [waits, ticked, current] = [draft(), new Set(found.map(({ id }) => id)), block.current(KEY)]
    // What is found and none yet has no number: it goes by that of the proposal, below zero.
    const published = { entryOf: (id) => proposals.entryOf(id) ?? (ticked.has(id) ? -id : null), isTaken: (id) => ticked.has(id) || proposals.isTaken(id) }
    const all = found.reduce(withTaken, entries.inUse())
    const files = all.length === 0 && !current ? [] : filesBy(waits ?? words(), all, published)
    const inOrder = (some) => some.map(({ path, text }) => [path, text]).sort(([one], [other]) => (one < other ? -1 : 1))
    const isSame = JSON.stringify(inOrder(files)) === JSON.stringify(inOrder(current?.files ?? []))
    return {
      version: isSame ? null : (current?.version ?? 0) + 1, lines: isSame ? [] : difference(current?.files ?? null, files), why: waits?.why ?? '', hasWords: waits !== null,
      seal: markOf([current?.version ?? 0, inOrder(files), waits])
    }
  }

  // ----- as it is read -----

  /** Words that are to be gone everywhere: from how the agents would have it and ever had it, and from every version that there was. */
  function blackOut(user, clean) {
    const cleanedLine = (one) => one && { ...through(one, clean), line: clean(one.line) === one.line ? one.line : '', ...(one.before && { before: cleanedLine(one.before) }) }
    const cleaned = (by) => ({ ...through(by, clean), topics: by.topics.map(({ name, repository, lines }) => ({ name: clean(name), repository, lines: lines.map(cleanedLine) })) })
    for (const { version: nth, json } of tables.all('SELECT version, json FROM knowledge_skill_words')) tables.run('UPDATE knowledge_skill_words SET json = ? WHERE version = ?', JSON.stringify(cleaned(JSON.parse(json))), nth)
    const waits = written()
    if (waits) putDraft(cleaned(waits))
    follow(user, '涂掉了不该写的几个字')
    provided()?.blackOut(KEY, clean, user)
  }

  /** What waits of a night whose sessions are not open any more goes. */
  function tidy() {
    const waits = written()
    if (waits && !isOpen(waits)) dropDraft()
  }

  /** What an agent is given to write the next version by. */
  function forAgent() {
    const block = provided()
    const current = block?.current(KEY) ?? null
    const figures = (block?.history(KEY) ?? []).slice(0, 5).map(({ version: nth, note }) => ({ version: nth, note, ...use.figuresOf(nth) }))
    const { description, when } = words()
    return { text: current?.files.find(({ path }) => path === 'SKILL.md')?.text ?? '', version: current?.version ?? 0, description, when, figures, most: MOST_DESCRIPTION }
  }

  /** For the page; null while the block for skills is turned off. */
  function shown() {
    const block = provided()
    if (!block) return null
    const [now, before] = block.history(KEY).slice(0, 2).map(({ version: nth, at, note }) => ({ version: nth, at, note, ...use.figuresOf(nth) }))
    return { version: version(), now: now ?? null, before: before ?? null }
  }

  /** By this it is known whether the words that wait are those that somebody has seen; '' where none do. */
  const draftSeal = () => (draft() ? markOf(draft()) : '')

  function stop() {
    clearImmediate(beginning)
    stopLooking()
  }

  return { plan, draft, draftSeal, takeDraft, leaveDraft, goBack, follow, coming, blackOut, tidy, forAgent, version, shown, stop }
}

/** The entries as they would be with one more of what was found. */
function withTaken(all, { id, what, entries: [first, ...others], when, repository }) {
  if (what === 'new') return [...all, { id: -id, when, repository }]
  const left = all.filter((entry) => entry.id !== first && !others.includes(entry.id))
  return what === 'out' ? left : [...left, { id: first, when, repository }]
}
