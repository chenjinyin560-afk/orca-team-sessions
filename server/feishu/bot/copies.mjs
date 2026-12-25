/**
 * Answers from a copy of a session that can only look: what a group gets as long as nobody has said that its people may
 * have the agent do something, and what anybody outside the team gets. The session itself does not notice, goes on with its
 * work, and knows nothing of what was asked. The computer that the session is on makes the copy, for one question each
 * time, and throws it away (`host/feishu/read-only.mjs`); how surely it cannot change anything depends on the agent, see
 * `readOnlyWay` in rules.mjs.
 */
import { refusedWith } from '../../../host/no-answer.mjs'
import { quotable } from '../../../host/quotable.mjs'
import { now } from '../../clock.mjs'
import { SAYS } from './words.mjs'

/** What a program from before says of a failure that it could not tell anything of. */
const SAID_BEFORE = '复制出来的那一份没有答成'
/** To read all of a long session and look something up takes a while. */
const LIMIT = 6 * 60_000
/** It tries its agent's program once, for that. */
const REACH_LIMIT = 40_000
/** As many of the last questions in the same place as go along: the copy of now does not know what another one said. */
const RECENT = 4
const WORDS = { notStarted: '这条没有送进去', unsure: '不知道答了没有' }
const [MOST_ANSWER, MOST_DETAIL] = [20_000, 1_000]

/** By then the news of the next try is here, if there was one. And no try waits longer than this for its turn. */
const [LATE, MOST_WAIT] = [15_000, 120_000]

/** That the agent tries again by itself, as its computer says while it works on a question: in words, and until when nothing newer is to be expected. Null for any other word of that computer. */
function tryOf(said) {
  const { nth, status, wait } = said?.trying ?? {}
  if (!Number.isInteger(nth)) return null
  return { words: SAYS.trying(refusedWith(Number.isInteger(status) ? status : null), nth), until: now() + Math.min(Math.max(Number(wait) || 0, 0), MOST_WAIT) + LATE }
}

/**
 * Why a copy gave no answer. `detail` is for the owner alone; of a session that is not shared the agent's own words do not come here, and stay in the log of that computer.
 * `isForOwner`: whoever asked reads only that something went wrong, and that the owner can see what.
 */
function failureOf({ code, message, detail, next }, session) {
  const isForOwner = code === 'failed'
  const its = (session ? detail : next) || (isForOwner && !session ? SAYS.inItsLog : '')
  return Object.assign(new Error(String(message).replace(SAID_BEFORE, '主人的 AI 出错了')), { code: 'failed', isForOwner, detail: String(its).slice(0, MOST_DETAIL) })
}

/** @param {{ live: import('../../live.mjs').Live, records: ReturnType<typeof import('./records.mjs').createRecords> }} server */
export function createCopies({ live, records }) {
  /** The questions that a computer has begun to answer; one after the other there. */
  const begun = new Set()
  return { ask: askCopy, reach, hasBegun: (askId) => begun.has(askId) }

  /** Before somebody connects a session of theirs: whether a copy of it looks things up in its folder, on the computer that it is on. @returns {Promise<{ reads: boolean | null }>} null while that computer does not say it */
  async function reach({ at }) {
    const said = await live.call(`host:${at.hostId}`, 'feishu.reach', { sessionId: at.sourceId }, { timeout: REACH_LIMIT }).catch(() => null)
    return { reads: typeof said?.reads === 'boolean' ? said.reads : null }
  }

  /**
   * @param {object} ask @param {import('./answerers.mjs').Answerer} answerer a session, whether this server has it or not @param {string} name who asks @param {() => void} mayStart throws if it is not to be answered any more
   * @param {(one: { words: string, until: number }) => void} onTrying the agent gets no answer from its model and tries again by itself
   * @returns {Promise<{ text: string, uses: object[] }>} fails with `offline` when the computer is away, with `old_program` when its program is
   *   from before it could do this, and else with words for whoever asked, and in `detail` with what only the owner reads
   */
  async function askCopy(ask, { key, owner, at, session }, name, mayStart, onTrying) {
    const recent = records.lastAnswered(ask.placeId, key, ask.threadId, RECENT).map(({ name: who, words, answer }) => ({ who: quotable(who), words: quotable(words), answer: quotable(answer.slice(0, 1_500)) }))
    try {
      const said = await live.call(`host:${at.hostId}`, 'feishu.answer', { sessionId: at.sourceId, from: name, text: ask.brought, recent, isShared: Boolean(session) }, {
        timeout: LIMIT, words: WORDS,
        mayStart(said) {
          mayStart()
          begun.add(ask.id)
          const tried = tryOf(said)
          if (tried) onTrying(tried)
        }
      })
      if (said?.failed) throw failureOf(said.failed, session)
      const text = String(said?.text ?? '').trim().slice(0, MOST_ANSWER)
      if (!text) throw Object.assign(new Error(SAYS.noAnswer(owner)), { code: 'failed' })
      return { text, uses: Array.isArray(said.uses) ? said.uses.map(({ name: tool, input }) => ({ name: String(tool), input })) : [] }
    } catch (error) {
      if (/不认识 feishu\.answer/.test(error.message)) throw Object.assign(new Error(`${owner} 电脑上的插件还是旧版，不会只看不改地答。请他更新插件`), { code: 'old_program' })
      throw error
    } finally {
      begun.delete(ask.id)
    }
  }
}
