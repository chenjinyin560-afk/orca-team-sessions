/** What the two people of a hand-over (`passes.mjs`) are told of it: whoever has the next step what it is, and the other what came of theirs. */
import { BLOCK } from './speaking.mjs'

const passKey = (id) => `${BLOCK} pass ${id}`
const newsKey = (id) => `${BLOCK} pass-news ${id}`

/** @param {ReturnType<typeof import('../inbox.mjs').createInbox>} inbox */
export function createPassNotes(inbox) {
  /** To whoever gets what comes of it. */
  const toKeeper = ({ id, keeperId, sessionId }, note) => inbox.put(keeperId, { key: newsKey(id), block: BLOCK, sessionId, about: { pass: id }, ...note })
  /** Only its owner gives it to somebody else, as that opens the session to them. */
  const toPassAgain = ({ fromId, keeperId, words }) => ({ words, mayPass: fromId === keeperId })

  return {
    /** The colleague's to take. */
    sent({ id, keeperId, toId, sessionId, title, words, goes }) {
      const along = JSON.parse(goes)
      inbox.put(toId, { key: passKey(id), block: BLOCK, kind: 'pass', by: keeperId, sessionId, text: `把「${title}」交给你`, quote: `“${words}”${along.length > 0 ? `带着${along.join('、')}` : ''}`, about: { pass: id } })
    },
    /** They have it, and somebody would like to know how far they are. */
    due({ id, toId, sessionId, title }, byId) {
      inbox.put(toId, { key: passKey(id), block: BLOCK, kind: 'pass-due', by: byId, sessionId, text: `问你：「${title}」做得怎么样了`, about: { pass: id } })
    },
    /** The colleague has nothing to do about it any more. */
    settled: ({ id }) => inbox.done(passKey(id)),
    taken: (found) => toKeeper(found, { kind: 'taken', by: found.toId, isNews: true, text: `接手了「${found.title}」` }),
    refused: (found) => toKeeper(found, { kind: 'pass-refused', by: found.toId, text: `接不了「${found.title}」`, about: toPassAgain(found) }),
    /** The colleague is not in the team any more. */
    without: (found) => toKeeper(found, { kind: 'pass-refused', text: `${found.toName} 已经离开团队，「${found.title}」要交给别人`, about: toPassAgain(found) }),
    given: (found) => toKeeper(found, { kind: 'given', by: found.toId, text: `交回了「${found.title}」`, quote: `${found.line}${found.branch ? ` 分支 ${found.branch}` : ''}` }),
    quiet: (found) => toKeeper(found, { kind: 'pass-quiet', text: found.state === 'sent' ? `「${found.title}」交给 ${found.toName} 一天了，还没接` : `「${found.title}」${found.toName} 接手三天了，还没交回`, about: { pass: found.id, state: found.state } }),
    /** Whoever gets what comes of it has read it, or did something about it. */
    read: ({ id }, userId = null) => inbox.done(newsKey(id), userId),
    isTold: ({ id, keeperId }) => inbox.has(newsKey(id), keeperId)
  }
}
