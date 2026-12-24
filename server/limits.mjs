/**
 * How much the server takes, so that one person, or one login in the wrong hands, cannot fill its memory or its disk.
 * All the numbers are here. They are values to begin with, from before anyone measured what a team needs: whoever
 * changes them does it here, and the README says what they are.
 */
import { Refusal } from './http.mjs'

const MB = 1024 * 1024

export const LIMITS = {
  /** What is said in one session, as it is stored. All of a session is also brought in one request: that may be as large, and no larger. */
  sessionBytes: 128 * MB,
  /** The same of all sessions of one person together. */
  personBytes: 5 * 1024 * MB,
  /** How many large requests of one person the server takes in at the same time; each is held in memory as a whole. */
  uploadsAtOnce: 2,
  /** From where on a request counts as large. What is said while an agent works comes in small ones, of many sessions at once. */
  largeRequestBytes: MB
}

/** With the largest unit that it is one or more of, and one digit after the point where there is one. */
function inWords(bytes) {
  const [unit, size] = [['GB', 1024 * MB], ['MB', MB], ['KB', 1024]].find(([, one]) => bytes >= one) ?? ['B', 1]
  return `${Math.round(bytes / size * 10) / 10} ${unit}`
}

/**
 * @param {Partial<typeof LIMITS>} [other] for tests, which cannot bring gigabytes
 */
export function createLimits(other = {}) {
  const limits = { ...LIMITS, ...other }
  /** Person -> how many large requests of theirs are being taken in. */
  const uploading = new Map()
  return { ...limits, checkSizes, startUpload, tooLarge }

  function tooLarge() {
    return new Refusal(413, 'too_large', `这个会话太大了：服务器上一个会话最多存 ${inWords(limits.sessionBytes)}`)
  }

  /**
   * Refuses what would be too much, before it is kept.
   * @param {{ session: number, person: number }} bytes what there would be of this session, and of all that its owner has here
   */
  function checkSizes({ session, person }) {
    if (session > limits.sessionBytes) throw tooLarge()
    if (person > limits.personBytes) {
      throw new Refusal(413, 'too_large', `你存在团队服务器上的会话加起来超过了 ${inWords(limits.personBytes)}，这个会话存不上去了。把不用的会话停止共享或者删掉，腾出地方以后就能存`)
    }
  }

  /**
   * A large request of this person begins.
   * @returns {() => void} to call when the server is done with it
   */
  function startUpload(userId) {
    const others = uploading.get(userId) ?? 0
    if (others >= limits.uploadsAtOnce) throw new Refusal(429, 'too_many', `你同时在上传的会话太多了，服务器一次最多收同一个人的 ${limits.uploadsAtOnce} 个。等前面的传完再试；自动存的会话会自己再试`)
    uploading.set(userId, others + 1)
    return () => {
      const left = uploading.get(userId) - 1
      if (left > 0) uploading.set(userId, left)
      else uploading.delete(userId)
    }
  }
}
