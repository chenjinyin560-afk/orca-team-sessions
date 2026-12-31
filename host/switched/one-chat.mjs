/**
 * A chat that went on with another agent, read as the one that it is: what was said to each agent, one after the other. It goes by
 * the name of its newest session, into which words go, and by the title that the chat had from its beginning.
 */

/**
 * @param {object} session the newest one, as `describeSession` gives it @param {object[]} earlier those before it, the oldest first
 * @param {string | null} name what Orca calls the chat
 */
export function asOneChat(session, earlier, name) {
  if (earlier.length === 0) return session
  const all = [...earlier, session]
  const [{ title, isOwnTitle, isGivenTitle, first }] = all
  return {
    ...session, earlier, itself: session,
    ...(name ? { title: name, isOwnTitle: true, isGivenTitle: true } : { title, isOwnTitle, isGivenTitle }),
    ...((first ?? session.first) !== undefined && { first: first ?? session.first }),
    folders: [...new Set(all.flatMap(({ folders = [] }) => folders))],
    accountRecords: all.flatMap(({ accountRecords = [] }) => accountRecords)
  }
}

/** Follows such a chat as the transcript of one session does. What was said to the agents before is read once: none of them writes on. */
export class ChatTranscript {
  #earlier
  #now
  /** What was said last to the agent before: what comes next stands behind it. */
  #end = null

  /** @param {object} session as `asOneChat` gives it @param {(session: object) => any} follow gives the transcript of one session */
  constructor({ earlier, itself }, follow) {
    this.#earlier = earlier.map(follow)
    this.#now = follow(itself)
  }

  get size() { return this.#now.size }
  get changedAt() { return this.#now.changedAt }
  get behind() { return this.#now.behind }
  get state() { return this.#now.state }
  get hasEnded() { return this.#now.hasEnded }

  wasListed(size) {
    this.#now.wasListed?.(size)
  }

  async read() {
    const before = []
    for (const transcript of this.#earlier.splice(0)) {
      const parts = this.#behindTheEnd(await wholeOf(transcript).catch(unlessGone)).map(({ ids, cwd, change, isTakenBack }) => ({ ids, cwd, change, ...(isTakenBack && { isTakenBack }) }))
      this.#end = endOf(parts, this.#end)
      before.push(...parts)
    }
    const parts = await this.#now.read()
    return parts && [...before, ...this.#behindTheEnd(parts)]
  }

  /** The title of one session is not that of the chat; and what begins or is taken back there leaves what was said to the agent before. */
  #behindTheEnd(parts) {
    const end = this.#end
    return parts.map(({ customTitle: _given, aiTitle: _made, ...part }) => {
      if (!end) return part
      if (part.isTakenBack) return { ids: [], change: { ...end, reset: false } }
      return part.change && part.change.after === null && !part.change.reset ? { ...part, change: { ...part.change, after: end.item.id } } : part
    })
  }
}

const endOf = (parts, end) => parts.reduce((last, { change, isTakenBack }) => (isTakenBack ? null : change ?? last), end)

/** Its owner, or its agent after a while, deleted the file of one before: the rest of the chat is there all the same. */
function unlessGone(error) {
  if (error.code !== 'ENOENT') throw error
  return []
}

async function wholeOf(transcript) {
  const parts = []
  do {
    const read = await transcript.read()
    if (read === null) throw new Error('这个聊天前面的部分现在读不出来') // it is tried again
    parts.push(...read)
  } while (transcript.behind)
  return parts
}
