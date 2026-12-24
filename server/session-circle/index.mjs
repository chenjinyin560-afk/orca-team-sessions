/**
 * What goes on between people about a session: that it is shared with somebody, that they would like to write into it and
 * may from now on, that the agent answered them, that its owner is waited for, and that the work of it goes to a colleague
 * and comes back. Each of these is told to whoever has the next step (`inbox.mjs`), until they took it.
 */
import { oneOf } from '../http.mjs'
import { createAnswers } from './answers.mjs'
import { createLeftBehind } from './left-behind.mjs'
import { createPasses } from './passes.mjs'
import { BLOCK, createSpeaking, roleKey } from './speaking.mjs'
import { createWishes } from './wishes.mjs'

/** What this block is made of, `blocks.mjs` says. @type {import('../blocks.mjs').Block} */
export const sessionCircle = {
  name: BLOCK,
  create({ store, live, access, send, tellOf, inbox, setSharing, requireTaken, isOn, log }) {
    const { allowed } = access
    /** Someone's words that the owner let in: they count for as long as whoever wrote them is in the team, wherever they are signed in now. */
    const speak = async ({ id, name }, session, body, how) => {
      const arrived = answers.asking({ id }, session, body.text)
      const answer = await send({ id, name, mayStill: () => ({ hasLeft: store.findUser(id).leftAt !== null }) }, session, body, how)
      arrived()
      return answer
    }
    const answers = createAnswers({ store, inbox, log })
    const speaking = createSpeaking({ store, inbox, setSharing, requireTaken })
    const letWrite = (owner, session, userId) => {
      speaking.setRole(owner, session, userId, 'edit')
      inbox.done(roleKey(session), userId) // that their words go in says it, too
    }
    const wishes = createWishes({ store, inbox, letWrite, speak, isOpen: (channel) => live.isOpen(channel), isOn, log })
    const leftBehind = createLeftBehind({ store })
    const passes = createPasses({ store, inbox, tellOf, setSharing, isOn, log })
    const of = (user, { id }, needed = 'view') => allowed(user, id, needed)
    const app = { kind: 'app' }
    function shared(session, before, said, wasShared) {
      speaking.accessChanged(session, before, said)
      wishes.accessChanged(session)
      passes.accessChanged(session)
      if (!said?.pass) return
      const owner = { id: session.ownerId }
      return { passId: passes.begin(owner, session, passes.check(owner, said.pass), wasShared ? 'one' : 'all') }
    }

    /** What somebody does is written down as one step, with all that it leads to for others: a server that stops in between has done none of it. */
    const asOneStep = ([method, path, options, handle]) => [method, path, options, (asked) => store.inOneStep(() => handle(asked))]

    const reading = [
      // All that a session's page and its row show of this.
      ['GET', '/api/session-circle/sessions/:id', app, ({ user, params }) => {
        const session = of(user, params)
        return { wishes: wishes.listFor(user, session), ...speaking.about(user, session) }
      }],
      ['GET', '/api/session-circle/left', app, ({ user }) => leftBehind.listFor(user)],
      ['GET', '/api/session-circle/passes', app, ({ user }) => passes.listFor(user)]
    ]
    // It waits for the words to be in there, which is no part of what is written down.
    const answering = ['POST', '/api/session-circle/sessions/:id/wishes/:wish', app, ({ user, params, body }) => wishes.answer(user, of(user, params, 'owner'), params.wish, { allow: body.allow === true })]
    const steps = [
      ['POST', '/api/session-circle/sessions/:id/wish', app, ({ user, params, body }) => wishes.wish(user, of(user, params), body)],
      ['DELETE', '/api/session-circle/sessions/:id/wishes/:wish', app, ({ user, params }) => wishes.takeBack(user, of(user, params), params.wish)],
      ['POST', '/api/session-circle/sessions/:id/remind', app, ({ user, params }) => speaking.remind(user, of(user, params))],
      ['PUT', '/api/session-circle/sessions/:id/people/:userId', app, ({ user, params, body }) => speaking.setRole(user, of(user, params, 'owner'), params.userId, oneOf(body.role, ['view', 'edit'], 'role'))],
      ['POST', '/api/session-circle/sessions/:id/people/:userId/tell-again', app, ({ user, params }) => speaking.tellAgain(of(user, params, 'owner'), params.userId)],
      ['DELETE', '/api/session-circle/sessions/:id/note', app, ({ user, params }) => speaking.closeNote(user, of(user, params))],
      ['POST', '/api/session-circle/left/:id', app, ({ user, params, body }) => leftBehind.decide(user, of(user, params), body.what)],
      ['POST', '/api/session-circle/people/:userId/words', app, ({ user, params, body }) => speaking.write(user, params.userId, body, body.sessionId ? of(user, { id: body.sessionId }) : null)],
      ['POST', '/api/session-circle/sessions/:id/pass', app, ({ user, params, body }) => passes.pass(user, of(user, params, 'owner'), body)],
      ...Object.entries({ recall: passes.recall, poke: passes.poke, take: passes.take, copy: passes.noteCopy, refuse: passes.refuse, 'give-back': passes.giveBack, accept: passes.accept })
        .map(([step, act]) => ['POST', `/api/session-circle/passes/:id/${step}`, app, ({ user, params, body }) => act(user, params.id, body)])
    ]

    return {
      routes: [...inbox.routes, ...reading, answering, ...steps.map(asOneStep)],
      stop() {
        answers.stop()
        wishes.stop()
        passes.stop()
      },
      left(userId) {
        wishes.left(userId)
        passes.left()
      },
      wants: (user, { pass }) => pass && passes.check(user, pass),
      shared,
      leaving(session, byOwner) {
        wishes.leaving(session, byOwner)
        passes.leaving(session)
      },
      opened: speaking.opened,
      writing: answers.asking,
      changed(sessionId) {
        answers.changed(sessionId)
        const session = store.getSession(sessionId)
        if (!session) return
        speaking.stateChanged(session)
        wishes.stateChanged(session)
      }
    }
  }
}
