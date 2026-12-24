/**
 * 飞书项目 at the server: routes under `/api/feishu/project/…`. Defects are read and changed on everybody's own computer;
 * the server knows who is to be told when something happens to one, shares out the looking, and tells. What it remembers
 * of defects for that, and what not, `project/tables.mjs` says.
 */
import { sourceOf } from '../../host/agents.mjs'
import { every, now } from '../clock.mjs'
import { oneOf, Refusal, text } from '../http.mjs'
import { unasked } from '../unasked.mjs'
import { madeDefects } from './project/made.mjs'
import { createReading, isNumber, personFrom } from './project/reading.mjs'
import { projectTables } from './project/tables.mjs'
import { AWAKE, createSubs, linkFrom } from './project/subs.mjs'
import { createTelling, NEWS_FOR } from './project/telling.mjs'
import { inShort, NotSent } from './project/webhook.mjs'

const [MINUTE, DAY] = [60_000, 86_400_000]
const STATES = ['working', 'waiting', 'idle', 'closed']
/** An address that got nothing for longer than that is something to look at. */
const FAILING = 3 * MINUTE
/** Bringing something into a session takes an Orca so long at most. If nothing was heard of it by then, it was closed meanwhile, and what it was about waits for its owner again. */
const GOING_FOR = 10 * MINUTE

/**
 * @param {import('../blocks.mjs').Needs} needs
 * @param {{ tell?: Function, groups?: () => { chat: string, name: string }[] }} [bots] what the bots offer, see tell.mjs
 * @returns {import('../blocks.mjs').Begun}
 */
export function project(needs, bots = {}) {
  const { store, access, log } = needs
  const known = projectTables((schema) => store.tables(schema))
  const telling = createTelling({ known, needs, toGroup: bots.tell })
  const made = madeDefects(needs)
  const { toldIn, setSub, addHook, removeSub, ownSub, changeFor } = createSubs({ known, telling, groups: () => (bots.tell && bots.groups ? bots.groups() : null) })
  const reading = createReading({ known, made, changed: telling.changed })
  const stopTidying = every(DAY, () => unasked(log, known.tidy))

  const route = (method, path, handle) => [method, `/api/feishu/project/${path}`, { kind: 'app' }, handle]
  return {
    routes: [
      route('POST', 'rounds', ({ user, body }) => reading.begin(user, body)),
      route('POST', 'lists', ({ user, body }) => reading.takeLists(user, body)),
      route('POST', 'changes', ({ user, body }) => reading.takeChanges(user, body)),
      route('POST', 'signed-out', ({ user, body }) => reading.leave(user, body)),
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
      route('GET', 'mine', ({ user }) => mineOf(user)),
      route('POST', 'taken', ({ user, body }) => take(user, body)),
      route('POST', 'work/of', ({ user, body }) => (Array.isArray(body.defects) ? body.defects : []).slice(0, 600).filter((one) => isNumber(one?.number)).flatMap((one) => workOn(user, one))),
      route('POST', 'work', ({ user, body }) => noteWork(user, body)),
      route('GET', 'made', ({ user, query }) => aboutsFrom(query).flatMap((about) => madeFor(user, about))),
      route('POST', 'made', ({ user, body }) => noteMade(user, body))
    ],
    left(userId) {
      known.endSubsOf(userId)
      reading.forgetMember(userId)
    },
    stop() {
      stopTidying()
      telling.stop()
    }
  }

  /** What was to be sent and did not get there is no fault of the server's: whoever pressed hears why. */
  async function sending(work) {
    await work.catch((error) => {
      if (error instanceof NotSent || ['not_in_group', 'no_bot'].includes(error.code)) throw new Refusal(409, 'not_sent', error.message)
      throw error
    })
  }

  // ----- what is for one person -----

  function askedAs(user) {
    return `asked ${user.id}`
  }

  function mineOf(user) {
    const subs = known.subsOfPerson(user.id).filter(({ isOn }) => isOn)
    const person = known.person(user.id)
    const since = now() - NEWS_FOR
    const running = subs.filter(({ iteration }) => !known.iteration(iteration)?.isDone)
    const asked = person?.lark ? known.askedOf(askedAs(user), person.lark, since).filter(({ number, who, isDone }) => known.sees(user.id, number) && who?.key !== person.key && !isDone) : []
    return {
      // Which of the sessions on this person's computers are taken: only those that something can still come for.
      following: running.filter(({ kind }) => kind === 'session').map(({ id }) => id),
      news: subs.filter(({ kind }) => kind === 'session').flatMap((sub) => telling.untoldTo(sub).map((change) => (
        { change: changeFor(user, change), subId: sub.id, space: sub.space, iteration: sub.iteration, mode: sub.mode, place: sub.place }
      ))),
      asked: asked.map((change) => ({ change: changeFor(user, change), space: change.space })),
      closed: (person ? known.closedFor(askedAs(user), person.key, since) : []).filter(({ number, who }) => known.sees(user.id, number) && who?.key !== person.key).map((change) => ({ change: changeFor(user, change), space: change.space })),
      failed: subs.filter(({ kind, failedSince, tries }) => kind !== 'session' && failedSince !== null && (tries > 1 || now() - failedSince > FAILING)).map((sub) => ({
        id: sub.id, space: sub.space, iteration: sub.iteration, address: sub.address ? inShort(sub.address) : '飞书群', since: sub.failedSince, why: sub.failedWhy, missed: telling.untoldTo(sub).length
      }))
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
    const sub = subId === 'asked' ? null : ownSub(user, String(subId))
    const toldAs = sub?.id ?? askedAs(user)
    const isIts = Boolean(sub?.isOn && sub.place && sub.place === place && sub.mode === mode)
    if (oneOf(how, ['begins', 'still', 'done', 'back'], 'how') === 'begins') return { isFirst: isIts && known.beginTelling(toldAs, seq, now() + GOING_FOR) }
    if (how === 'still') return { isStill: isIts && known.isGoing(toldAs, seq) }
    return known.together(() => {
      known.endTelling(toldAs, seq)
      return { isFirst: how === 'done' && known.noteTold(toldAs, seq, now()) }
    })
  }

  // ----- defects that were made for something -----

  function aboutsFrom({ abouts }) {
    try {
      const all = JSON.parse(abouts)
      if (Array.isArray(all)) return all.filter((one) => typeof one === 'string').slice(0, 200)
    } catch {
      // As with anything else that is no list.
    }
    throw new Refusal(400, 'bad_input', 'abouts 不对')
  }

  /** That there is one already, whoever asks has to know, or they would make a second. What it is called, and how it is, only those read who see it. */
  function madeFor(user, about) {
    const one = made.madeFor(about)
    if (!one) return []
    return one.by.id === user.id || known.sees(user.id, one.number) ? [one] : [{ ...one, title: '', state: '', waits: [], isHidden: true }]
  }

  function noteMade(user, { about, number, space, iteration, title, link, waits }) {
    if (!isNumber(number) || !isNumber(iteration)) throw new Refusal(400, 'bad_input', 'number 不对')
    const people = (Array.isArray(waits) ? waits : []).slice(0, 10).map(personFrom).filter(Boolean)
    made.note(user.id, { about: text(about, 'about', 200), number, iteration, space: text(space, 'space', 60), title: text(title, 'title'), link: linkFrom(link), waits: people })
  }

  // ----- agents at work -----

  /**
   * That a colleague's agent is at it, only those hear who see the defect as well: it is on their list, or their computer
   * read it just now (`mark`) as the colleague's did. For everybody else it is as if nobody were. Into its session only
   * those get who could anyway.
   */
  function workOn(user, { number, mark }) {
    const mayKnow = (one) => one.userId === user.id || (Boolean(mark) && one.mark === mark) || known.sees(user.id, number)
    return known.workOn(number).filter((one) => now() - one.at < 30 * DAY && mayKnow(one)).map(({ userId, userName, agent, at, state, saidAt, sharedId, title }) => ({
      number, who: { id: userId, name: userName }, isMine: userId === user.id, agent, at,
      // Its computer says so with every round: when it did not for longer, nobody knows that it goes on.
      state: ['working', 'waiting'].includes(state) && now() - saidAt > AWAKE ? 'idle' : state,
      ...(sharedId && mayOpen(user, sharedId) && { sharedId, title })
    }))
  }

  function mayOpen(user, sessionId) {
    try {
      return Boolean(access.allowed(user, sessionId, 'view'))
    } catch {
      return false
    }
  }

  function noteWork(user, { number, mark, agent, sourceId, state }) {
    if (!isNumber(number)) throw new Refusal(400, 'bad_input', 'number 不对')
    const source = sourceId === undefined ? undefined : text(sourceId, 'sourceId', 200)
    known.noteWork(user.id, { number, mark: text(mark, 'mark', 64), agent: source ? sourceOf(source).agent : { kind: text(agent?.kind, 'agent', 40), name: text(agent?.name, 'agent', 40) }, sourceId: source, state: oneOf(state, STATES, 'state') }, now())
  }
}
