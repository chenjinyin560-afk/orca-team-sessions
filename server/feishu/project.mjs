/**
 * 飞书项目 at the server: routes under `/api/feishu/project/…`. Defects are read and changed on everybody's own computer;
 * the server knows who is to be told when something happens to one, shares out the looking, and tells. What it remembers
 * of defects for that, and what not, `project/tables.mjs` says.
 */
import { sourceOf } from '../../host/agents.mjs'
import { every, now } from '../clock.mjs'
import { oneOf, Refusal, text } from '../http.mjs'
import { unasked } from '../unasked.mjs'
import { createReading, isNumber } from './project/reading.mjs'
import { projectTables } from './project/tables.mjs'
import { AWAKE, createSubs } from './project/subs.mjs'
import { createTelling, isNotOurs } from './project/telling.mjs'

const [MINUTE, DAY] = [60_000, 86_400_000]
const STATES = ['working', 'waiting', 'idle', 'closed']
/** Bringing something into a session takes an Orca so long at most. If nothing was heard of it by then, it was closed meanwhile, and what it was about waits for its owner again. */
const GOING_FOR = 10 * MINUTE

/**
 * @param {import('../blocks.mjs').Needs} needs
 * @param {{ tell?: Function, groups?: (chat: string, userId: string) => { chat: string, name: string }[], whyNot?: (target: object) => string, forMember?: (userId: string) => { id: string, name: string, isKnown: boolean }[], hasLeft?: (userId: string, login: string) => void }} [bots] what the bots offer, see tell.mjs
 * @returns {import('../blocks.mjs').Begun}
 */
export function project(needs, bots = {}) {
  const { store, access, log } = needs
  const known = projectTables((schema) => store.tables(schema))
  const telling = createTelling({ known, needs, toGroup: bots.tell })
  const { toldIn, setSub, addHook, removeSub, ownSub, keyOf, changeFor } = createSubs({ known, telling, groups: (userId) => (bots.tell && bots.groups ? bots.groups('', userId) : null), whyNot: (target) => bots.whyNot?.(target) ?? '', forMember: (userId) => bots.forMember?.(userId) ?? [], requireStillIn: access.requireStillIn })
  const reading = createReading({ known, changed: telling.changed })
  const stops = [every(DAY, () => unasked(log, known.tidy)), every(MINUTE, () => unasked(log, known.forgetUnshared))]
  // A server of before took it of sessions that nobody had shared, too, and kept the last comment for a bot to say.
  known.forgetUnshared()
  known.forgetWords()

  const route = (method, path, handle) => [method, `/api/feishu/project/${path}`, { kind: 'app' }, handle]
  return {
    routes: [
      route('POST', 'rounds', ({ user, body }) => reading.begin(user, body)),
      route('POST', 'lists', ({ user, body }) => reading.takeLists(user, body)),
      route('POST', 'changes', ({ user, body }) => reading.takeChanges(user, body)),
      route('POST', 'signed-out', ({ user, body }) => {
        bots.hasLeft?.(user.id, String(body.login ?? ''))
        return reading.leave(user, body)
      }),
      route('GET', 'told', ({ user, query }) => toldIn(user, query)),
      route('POST', 'subs', ({ user, body }) => setSub(user, body)),
      route('POST', 'hooks', ({ user, body }) => addHook(user, body)),
      route('POST', 'subs/:id/try', ({ user, params }) => sending(telling.tryIt(ownSub(user, params.id)))),
      route('POST', 'subs/:id/again', ({ user, params }) => sending(telling.again(ownSub(user, params.id)))),
      route('POST', 'subs/:id/remove', ({ user, params }) => removeSub(user, params.id)),
      route('GET', 'subs/:id/last', ({ user, params }) => {
        const { lastAt, lastText } = ownSub(user, params.id)
        return { last: lastAt === null ? null : { at: lastAt, text: lastText } }
      }),
      route('GET', 'subs/:id/key', ({ user, params }) => keyOf(user, params.id)),
      route('GET', 'mine', ({ user }) => mineOf(user)),
      route('POST', 'taken', ({ user, body }) => take(user, body)),
      route('POST', 'work/of', ({ user, body }) => (Array.isArray(body.defects) ? body.defects : []).slice(0, 600).filter((one) => isNumber(one?.number)).flatMap((one) => workOn(user, one))),
      route('POST', 'work', ({ user, body }) => noteWork(user, body))
    ],
    goesWith: (userId) => ({ hasSubs: known.subsOfPerson(userId).length > 0 }),
    /** A part of the step in which they are removed: when any of it cannot be written down, all is as it was. So nothing here is told to anybody, or waited for. */
    left(userId) {
      known.removeAllOf(userId)
      reading.forgetMember(userId)
    },
    stop() {
      for (const stop of stops) stop()
      telling.stop()
    }
  }

  /** Whoever pressed hears why something was not sent. */
  async function sending(work) {
    await work.catch((error) => {
      if (isNotOurs(error)) throw new Refusal(409, 'not_sent', error.message)
      throw error
    })
  }

  // ----- what is for one person -----

  function mineOf(user) {
    const following = known.subsOfPerson(user.id).filter(({ isOn, kind }) => isOn && kind === 'session')
    return {
      // Which of the sessions on this person's computers are taken: only those that something can still come for.
      following: following.filter(({ iteration }) => !known.iteration(iteration)?.isDone).map(({ id }) => id),
      news: following.flatMap((sub) => telling.untoldTo(sub).map((change) => ({ change: changeFor(user, change), subId: sub.id, space: sub.space, iteration: sub.iteration, mode: sub.mode, place: sub.place }))),
      // A plugin before 0.2.0-beta.5 goes through these when it draws a session of its own: without them it draws nothing at all.
      asked: [], closed: [], failed: []
    }
  }

  /**
   * Somebody has dealt with one (`done`). An Orca that brings it into a session by itself says first that it begins, and
   * goes on only if it `isFirst`: of two Orcas of one person one does it, and only one that knows the session which was
   * chosen last (`place`), for what it was to do with it (`mode`). Right before it goes in it asks whether that is
   * `still` so: meanwhile this person can have chosen something else. Then it is `done`, or goes `back`; when neither is heard, it goes back by itself after a while.
   */
  function take(user, { subId, changeId, how = 'done', place, mode }) {
    const seq = known.changeCalled(String(changeId))
    if (seq === undefined) throw new Refusal(404, 'not_found', '没有找到，可能太久了')
    const sub = ownSub(user, String(subId))
    const isIts = Boolean(sub.isOn && sub.place && sub.place === place && sub.mode === mode)
    if (oneOf(how, ['begins', 'still', 'done', 'back'], 'how') === 'begins') return { isFirst: isIts && known.beginTelling(sub.id, seq, now() + GOING_FOR) }
    if (how === 'still') return { isStill: isIts && known.isGoing(sub.id, seq) }
    return known.together(() => {
      known.endTelling(sub.id, seq)
      return { isFirst: how === 'done' && known.noteTold(sub.id, seq, now()) }
    })
  }

  // ----- agents at work -----

  /**
   * That a colleague's agent is at it, only those hear who can open its session, and who see the defect as well: it is on
   * their list, or their computer read it just now (`mark`) as the colleague's did. For everybody else it is as if nobody were.
   */
  function workOn(user, { number, mark }) {
    const mayKnow = (one) => one.userId === user.id || (Boolean(mark) && one.mark === mark) || known.sees(user.id, number)
    return known.workOn(number).filter((one) => now() - one.at < 30 * DAY && mayKnow(one) && mayOpen(user, one.sharedId)).map(({ userId, userName, agent, at, state, saidAt, sharedId, title }) => ({
      number, who: { id: userId, name: userName }, isMine: userId === user.id, agent, at,
      // Its computer says so with every round: when it did not for longer, nobody knows that it goes on.
      state: ['working', 'waiting'].includes(state) && now() - saidAt > AWAKE ? 'idle' : state,
      sharedId, title
    }))
  }

  function mayOpen(user, sessionId) {
    try {
      return Boolean(access.allowed(user, sessionId, 'view'))
    } catch {
      return false
    }
  }

  /** Of a session that its owner has not shared nothing is taken, whoever sends it: a plugin of before does. */
  function noteWork(user, { number, mark, sourceId, state }) {
    if (!isNumber(number)) throw new Refusal(400, 'bad_input', 'number 不对')
    if (sourceId === undefined) return
    const source = text(sourceId, 'sourceId', 200)
    known.noteWork(user.id, { number, mark: text(mark, 'mark', 64), agent: sourceOf(source).agent, sourceId: source, state: oneOf(state, STATES, 'state') }, now())
    known.forgetUnshared()
  }
}
