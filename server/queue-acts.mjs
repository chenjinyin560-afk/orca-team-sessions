/** What people do with messages that wait: the Orca of the session's owner does it, everybody sees who had it done, and it is written down; never the words. */
import { cleanTextAgain } from '../host/clean.mjs'
import { oneOf, readable, Refusal } from './http.mjs'
import { refusal } from './queue-rules.mjs'
import { MOST_WORDS, versionOf } from './told-queues.mjs'

/** What somebody has to be allowed to do for it: whoever changes a message holds it meanwhile. */
const neededFor = (act) => (['hold', 'renew', 'release'].includes(act) ? 'edit' : act)
const ACTS = ['now', 'move', 'hold', 'renew', 'release', 'edit', 'delete', 'resume']

/**
 * @param {{ write: (user: object, session: object, text: string) => void, rules: ReturnType<typeof import('./queue-rules.mjs').createRules>,
 *   told: ReturnType<typeof import('./told-queues.mjs').createTold>, marks: ReturnType<typeof import('./queue-marks.mjs').createMarks>,
 *   fates: ReturnType<typeof import('./queue-fates.mjs').createFates>, authors: ReturnType<typeof import('./queue-authors.mjs').createAuthors>, isStopped: (sessionId: string) => boolean }} server `write` puts it among
 *   what people did; `isStopped`: whether the session's owner stopped the agent there
 */
export function createQueueActs({ write, rules, told, marks, fates, authors, isStopped }) {
  return { act, carryOut }

  /**
   * Does something with a message that waits, or has a queue that is paused go on.
   * @param {{ act: string, id?: string, version?: string, before?: string, after?: string, text?: string, seen?: string, editId?: string }} asked `version`: which
   *   words of it stood on the screen where 立即发送 was pressed; a program from before does not say
   */
  async function act(user, session, asked) {
    const what = oneOf(asked.act, ACTS, 'act')
    rules.requireOn(session, what)
    if (what === 'resume') {
      if (!rules.isOwner(user, session)) throw new Refusal(403, 'forbidden', '只有会话的主人能让排队继续')
      return carryOut(user, session, null, { act: what })
    }
    const known = told.get(session.id) ?? await told.follow(session)
    const card = known?.cards.find(({ id }) => id === asked.id)
    if (!card) throw refusal(fates.isIn(asked.id) ? 'gone' : 'removed')
    const needed = neededFor(what)
    if (!rules.mayDo(user, session, card).includes(needed)) throw needed === 'edit' && card.cleaned ? refusal('cleaned') : needed === 'edit' && card.isAgreed && card.by?.id === user.id ? refusal('agreed') : new Refusal(403, 'forbidden', rules.isOwner(user, session) ? '此消息无法编辑' : '只能动你自己写的消息')
    if (!rules.mayDo(user, session, card, isStopped(session.id)).includes(needed)) throw refusal('stopped')
    if (what === 'now' && asked.version && asked.version !== versionOf(card)) throw refusal('other_words')
    return carryOut(user, session, card, { act: what, id: card.id, ...forOrca(user, card, asked) })
  }

  /** Of what was asked for, what their Orca needs to know. */
  function forOrca(user, card, { act: what, before, after, text: typed, seen, editId }) {
    if (what === 'move') return before ? { before: String(before) } : after ? { after: String(after) } : { first: true }
    if (['hold', 'renew', 'release'].includes(what)) return { editId: String(editId) }
    if (what !== 'edit') return {}
    const words = readable(typed)
    if (!words) throw new Refusal(400, 'bad_input', '消息里没有字。不想发了就删掉它')
    if (words.length > MOST_WORDS) throw new Refusal(400, 'bad_input', '内容太长，无法保存。请缩短内容')
    // Whoever changes the words of somebody else says them from then on, as Orca has it.
    return { text: words, seen: String(seen ?? ''), editId: String(editId ?? ''), keepsName: card.by?.id === user.id }
  }

  /** For whoever may do it: that was asked before. @param {object | null} card null for the queue as a whole */
  async function carryOut(user, session, card, what) {
    if (what.act === 'now' && session.state === 'waiting') throw refusal('waiting')
    const from = placeOf(session, card)
    const answer = await told.ask(session, what, (said) => {
      const now = card && asItIs(session, card, said?.card)
      if (now?.by?.id !== card?.by?.id) throw refusal('other_words')
      rules.requireStill(user, session, now, neededFor(what.act), isStopped(session.id))
      // What somebody sends before the others is what they saw. That Orca itself says so for a change, by `seen`.
      if (what.act === 'now' && !card.isUnseen && now.text !== card.text) throw refusal('other_words')
    })
    if (answer.refused) {
      if (answer.queue) told.take(session, answer.queue)
      throw refusal(answer.refused)
    }
    note(user, session, card, what, answer)
    if (answer.queue) told.take(session, answer.queue)
    if (what.act === 'move' && placeOf(session, card) < from) {
      marks.sayPassed(user, session, card, 'front')
      write(user, session, `把${card.by?.id === user.id ? '自己' : ` ${card.by?.name ?? '智能体'} `}的一条消息移到了前面`)
    }
    const { done, seen, text: words } = answer
    return { done, ...(seen && { seen }), ...(words !== undefined && { text: cleanTextAgain(words) }) }
  }

  /** A message as it is when something is about to be done with it: its owner can have changed it since, and then it is theirs. @param {object} [said] what their Orca says of it now; an older plugin does not */
  function asItIs(session, card, said) {
    if (String(said?.id) === card.id) return told.cardFrom(session, said)
    return told.get(session.id)?.cards.find(({ id }) => id === card.id) ?? card
  }

  function placeOf(session, card) {
    return card ? told.get(session.id)?.cards.findIndex(({ id }) => id === card.id) ?? -1 : -1
  }

  /** What everybody is to see of it, and what is written down of it. */
  function note(user, session, card, { act: what }, { done }) {
    const isOthers = card && card.by?.id !== user.id
    const whose = card ? (isOthers ? `${card.by?.name ?? '智能体'} 的一条消息` : '自己的一条消息') : ''
    if (what === 'hold' || what === 'renew') marks.hold(user, card.id)
    if (what === 'release' || what === 'edit') marks.letGo(card.id)
    if (what === 'now') {
      if (done === 'next') marks.sayPassed(user, session, card, 'now')
      else if (done !== 'waits' && told.get(session.id)?.cards.some(({ id }) => id !== card.id)) marks.sayWentFirst(user, session, card)
      write(user, session, `让${whose}插队，${done === 'next' ? '排到了最前' : done === 'waits' ? '没能排到最前' : '立即送进了会话'}`)
      if (!['next', 'waits'].includes(done) && card.by) fates.settle(session, card.id, card.by.id, 'in')
    }
    if (what === 'delete') {
      write(user, session, `删掉了排队里${whose}`)
      if (card.by) fates.settle(session, card.id, card.by.id, 'withdrawn', isOthers ? `${user.name} 把它删掉了` : '')
    }
    if (what === 'edit' && isOthers) {
      write(user, session, `改了排队里${whose}`)
      if (card.by) fates.settle(session, card.id, card.by.id, 'withdrawn', `${user.name} 改了它，现在算 ${user.name} 的话`)
      authors.rewritten(card.id, session.id, user.id) // after its author was told, with which it is forgotten
    }
    if (what === 'resume') write(user, session, '让暂停的排队继续')
    if (['hold', 'release', 'edit'].includes(what)) told.announce(session.id)
  }
}
