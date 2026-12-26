/** Messages that were sent and are neither in Orca's queue yet nor in the session: they stand behind all that waits there. */
import { randomUUID } from 'node:crypto'
import { now } from './clock.mjs'
import { Refusal } from './http.mjs'
import { refusal } from './queue-rules.mjs'

/** How the ids of messages begin that the server itself gave a name. */
export const WAY = 'way-'

/**
 * @param {{ write: (user: object, session: object, text: string) => void, isOn: () => boolean, rules: ReturnType<typeof import('./queue-rules.mjs').createRules>,
 *   told: ReturnType<typeof import('./told-queues.mjs').createTold>, acts: ReturnType<typeof import('./queue-acts.mjs').createQueueActs>,
 *   fates: ReturnType<typeof import('./queue-fates.mjs').createFates>, authors: ReturnType<typeof import('./queue-authors.mjs').createAuthors>,
 *   takeOut: (session: object, id: string, why: string) => void, inOrder: (sessionId: string) => void }} server `takeOut`, `inOrder`: of what waits until the owner has the agent go on (until-owner.mjs), and that it does so in another order
 */
export function createOnTheWay({ write, isOn, rules, told, acts, fates, authors, takeOut, inOrder }) {
  /** Each by an id of its own, which a server that starts anew gives to no other one. */
  const ways = new Map()
  let last = 0
  return { enter, notIn, find, act, oneOf }

  /** Those of a session that are not among these yet. */
  function notIn(session, cards) {
    return [...ways.values()].filter((way) => way.sessionId === session.id && !isListed(way, cards)).toSorted((one, other) => one.nr - other.nr)
  }

  /** The message that Orca tells of here and that nobody has named yet: one that is being put there right now, with these words. */
  function oneOf(session, { id, by, words }) {
    return [...ways.values()].find((way) => way.sessionId === session.id && way.step === 'in' && way.card === null && way.by.name === by && way.words === words && !way.before.has(id))
  }

  function find(session, id) {
    const way = ways.get(id)
    return way?.sessionId === session.id ? way : undefined
  }

  /**
   * A message sets out. One of somebody who is not in the team counts as its owner's (`user.guestOf`), who has let them in, with their name on it.
   * @param {string} words cleaned already, as far as the server can
   * @param {string} messageId what its author's program calls it @param {import('./messenger.mjs').How} [how]
   */
  function enter(user, session, words, messageId, { became = () => {} } = {}) {
    const id = `${WAY}${randomUUID()}`
    const way = { id, messageId, nr: ++last, sessionId: session.id, by: { id: user.guestOf ?? user.id, name: user.name }, words, at: now(), step: 'way', card: null, became, before: new Set(told.get(session.id)?.cards.map((card) => card.id)), takenBack: null }
    ways.set(id, way)
    told.announce(session.id)
    const to = (step) => {
      way.step = step
      told.announce(session.id)
    }
    return {
      id, became,
      /** The smaller one is first, among those that wait: which came first, unless somebody changed that. */
      get nr() { return way.nr },
      /** Until the owner has the agent go on. */
      waits: () => to('stopped'),
      opening: () => to('opening'), sending: () => to('way'),
      /** Throws if somebody took it back meanwhile. */
      requireWanted() {
        if (way.takenBack === user.id) throw new Refusal(409, 'taken_back', '你把它删掉了')
        if (way.takenBack) throw new Refusal(409, 'not_started', `${session.owner} 把它删掉了，这条没有送进去`)
      },
      /** From here on it is being put into the session, and nobody can take it back. */
      goesIn: () => to('in'),
      /**
       * It is where it was to go. @param {string | null | undefined} card its name in Orca's queue, if it waits there; undefined where its computer does not say
       * @param {boolean} [first] its author wants it to go before the others, into what the agent is at
       */
      arrived: (card, first) => arrived(user, session, way, card, first),
      leave() {
        if (ways.delete(id)) told.announce(session.id)
      }
    }
  }

  /** @returns {Promise<{ id: string, first?: 'next' | 'not', why?: string } | null>} null when it does not wait, as far as anybody knows */
  async function arrived(user, session, way, card, first) {
    way.card = card ?? null
    if (card === null) return null // it went straight in
    if (card) authors.note(card, session.id, way.by.id, way)
    // A computer with an older program does not say whether it waits: then only who looks at the queue is told.
    if (!isOn() || (!card && told.get(session.id)?.kind !== 'chat')) return null
    // What was asked before it was put there is answered without it, and may say that there is no chat yet.
    if (told.isBeingAsked(session)) await told.follow(session)
    const known = await told.follow(session)
    // Its computer put it there, and the owner's Orca cannot be asked: as far as anybody knows, it waits.
    if (known?.kind !== 'chat' || !known.isThere) return card ? { id: card, ...(first && { first: 'not', why: refusal('elsewhere').message }) } : null
    const waits = known.cards.find(({ id }) => id === card) ?? (card ? await furtherBack(session, way) : known.cards.findLast(({ id, by, text }) => by?.id === way.by.id && text === way.words && !way.before.has(id)))
    if (!waits) return null // the agent has it by now
    if (waits.isUnclear) return { id: card, ...(first && { first: 'not', why: '没查到它现在排在哪里' }) }
    const { id, by } = waits
    if (!first) return { id }
    // It had arrived before, and says something else by now.
    if (by && by.id !== way.by.id) return { id, first: 'not', why: `${by.name} 已经把它改成了自己的话` }
    try {
      const { done } = await acts.carryOut(user, session, waits, { act: 'now', id })
      if (done === 'waits') return { id, first: 'not', why: '智能体这会儿收不了插进来的话，队伍又刚变过，没能排到最前' }
      return done === 'next' ? { id, first: 'next' } : null
    } catch ({ code, message }) {
      return code === 'gone' ? null : { id, first: 'not', why: message }
    }
  }

  /**
   * It is not among those that Orca told of: it can be in the session by now, or stand behind so many others that they are not
   * all told of. That it is in is only said when Orca says so. @returns null when it is
   */
  async function furtherBack(session, { card, by, words }) {
    const fate = fates.isIn(card) ? 'in' : (await told.ask(session, { act: 'fates', ids: [card] }).catch(() => null))?.fates?.[card]
    if (fate === 'in') return null
    return { id: card, by, from: 'person', text: words, at: null, isUnseen: true, ...(fate !== 'waits' && { isUnclear: true }) }
  }

  /** It is not in Orca yet: it can be taken out, and as long as it waits for the owner, it can go before others that do. */
  function act(user, session, way, asked) {
    if (!rules.mayDo(user, session, way).includes(asked.act)) throw way.step === 'in' ? refusal('gone') : new Refusal(403, 'forbidden', way.step === 'stopped' ? '这条要等主人，现在只能换先后或者删掉' : '这条还在路上，等它排进去再说')
    return asked.act === 'move' ? move(user, session, way, asked) : takeBack(user, session, way)
  }

  /** With neither, it is to be the first of them. All that waits in Orca goes in before them. */
  function move(user, session, way, { before, after }) {
    const all = notIn(session, []).filter(({ step }) => step === 'stopped')
    const [others, beside] = [all.filter((one) => one !== way), before ?? after]
    const at = beside === undefined ? 0 : others.findIndex(({ id }) => id === beside) + (before === undefined ? 1 : 0)
    if (beside !== undefined && !others.some(({ id }) => id === beside)) throw refusal('gone')
    const isUp = at < all.indexOf(way)
    const numbers = all.map(({ nr }) => nr)
    others.toSpliced(at, 0, way).forEach((one, nth) => { one.nr = numbers[nth] })
    inOrder(session.id)
    if (isUp) write(user, session, `把${way.by.id === user.id ? '自己' : ` ${way.by.name} `}的一条消息移到了前面`)
    told.announce(session.id)
    return { done: 'moved' }
  }

  function takeBack(user, session, way) {
    const why = way.by.id === user.id ? '' : `${user.name} 把它删掉了`
    if (way.step === 'stopped') takeOut(session, way.id, why)
    else way.became('withdrawn', why)
    way.takenBack = user.id
    ways.delete(way.id)
    if (way.by.id !== user.id) write(user, session, `删掉了 ${way.by.name} 还在路上的一条消息`)
    told.announce(session.id)
    return { done: 'deleted' }
  }
}

/** Whether a message that was sent is among those that Orca tells of. */
const isListed = ({ card, by, words, before }, cards) => cards.some(({ id, by: author, text }) => (card ? id === card : author?.id === by.id && text === words && !before.has(id)))
