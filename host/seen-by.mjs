/** Who besides its owner sees what is said in a session of theirs, in words for that owner. */

/**
 * As it follows on 共享给; '' for nobody.
 * @param {{ visibility: string, grants?: unknown[] }} session `grants`: the chosen people, where that is known
 * @param {number} [others] how many there are in the team besides its owner, where that is known
 */
export function seenBy({ visibility, grants }, others) {
  if (visibility === 'private') return ''
  const many = visibility === 'team' ? others : grants?.length
  if (many === 0) return ''
  if (visibility === 'team') return many === undefined ? '全团队' : `全团队 ${many} 个人`
  return many === undefined ? '同事' : ` ${many} 个人`
}

/**
 * Why words that were for nobody else do not go into a session any more: it was shared since they were written. '' where they
 * can. `isThisOne`: it is the one that is shared, and not a copy of it on another computer, of which the team sees whichever
 * something was said in last.
 * @param {{ visibility: string, grants?: unknown[] }} session as the server has it now @param {{ isThisOne: boolean, others?: number }} how
 */
export function whyNotPrivately(session, { isThisOne, others }) {
  const who = seenBy(session, others)
  if (!who) return ''
  return isThisOne ? `这个会话已经共享给${who}，他们会看到这句，所以没有送进去` : `同一个会话在你的另一台电脑上共享给了${who}，往这一份里说的话他们也可能看到，所以没有送进去`
}
