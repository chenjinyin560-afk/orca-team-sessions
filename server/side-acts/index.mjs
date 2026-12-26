/**
 * What whoever may write into a colleague's session does there besides: they have its agent stop, have it go on with another model, and
 * see what it can be had to do; the Orca of its owner does it, as the agent runs there. And they open what it serves on its computer, see
 * previews.mjs. Who may is decided here, and once more right before anything is done. To allow a step or to answer the agent is for the
 * owner alone, and there is no way for that here. What a block is made of, `blocks.mjs` says.
 */
import { oneOf, Refusal, text } from '../http.mjs'
import { isOld, oldProgram } from './old-program.mjs'
import { createPreviews, MOST } from './previews.mjs'

const ACTS = ['options', 'commands', 'stop', 'set']
/** Those that change something: the Orca that does it asks right before whether it still should. */
const CHANGES = ['stop', 'set']
/** What can be chosen. How the agent asks before it does something is not among it: that is for the owner. */
const KEYS = ['model', 'effort']
const WORDS = { notStarted: '没有做', unsure: '不确定做了没有' }
const ANSWERS = 25_000

/** @type {import('../blocks.mjs').Block} */
export const sideActs = { name: 'side-acts', create }

/** @param {import('../blocks.mjs').Needs} needs */
function create({ store, live, access, features, isOn, stoppedByColleague }) {
  const previews = createPreviews({ store, live, access, features, isOn })
  const recheck = () => store.afterwards(previews.recheck)
  return {
    routes: [
      ['POST', '/api/side-acts/:id', { kind: 'app' }, ({ user, params, body }) => act(user, params.id, body)],
      ['POST', '/api/side-acts/:id/previews', { kind: 'app' }, ({ user, params, body }) => previews.begin(user, params.id, body)],
      ['GET', '/api/side-acts/ends/:key', { stream: true }, ({ user, params, response }) => previews.takes(user, params.key, response)],
      ['POST', '/api/side-acts/ends/:key', { most: MOST }, ({ user, params, body }) => previews.gives(user, params.key, body)]
    ],
    shared: recheck, deleted: recheck, left: recheck,
    stop: previews.stop
  }

  async function act(user, sessionId, body) {
    const what = oneOf(body.act, ACTS, 'act')
    const session = access.allowed(user, sessionId, 'edit')
    features.requireTaken(session.sourceId, '现在不能这样做')
    const { ownerId, hostId, sourceId } = session
    const asked = {
      hostId, sessionId: sourceId, act: what,
      ...(what === 'set' && { key: oneOf(body.key, KEYS, 'key'), value: text(body.value, 'value') })
    }
    const mayStart = () => {
      access.requireStillIn(user)
      const now = access.allowed(user, sessionId, 'edit')
      if (now.hostId !== hostId || now.sourceId !== sourceId) throw new Refusal(409, 'not_started', '这个会话刚换了地方，没有做，再试一次')
    }
    const isChange = CHANGES.includes(what)
    const answer = await live.call(`user:${ownerId}`, 'side-acts.do', asked, { timeout: ANSWERS, ...(isChange && { mayStart, words: WORDS }) }).catch((error) => {
      throw whyNot(error, session)
    })
    if (answer?.refused) throw new Refusal(409, 'refused', String(answer.refused))
    if (isChange && user.id !== ownerId) store.noteInQueue(session, user.id, deedOf(asked))
    // What the owner stopped is theirs to go on with. What a colleague stopped is not, and holds nobody back.
    if (what === 'stop' && answer?.stopped && user.id !== ownerId) stoppedByColleague(session, String(answer.stopped))
    access.requireStillIn(user)
    access.allowed(user, sessionId, 'view') // or it is none of their business any more
    return answer ?? {}
  }

  function whyNot(error, { owner }) {
    if (isOld(error)) return oldProgram(owner)
    if (error.code === 'offline') return new Refusal(409, 'offline', `${owner} 的 Orca 没开着，或者没连上，现在做不了`)
    if (error.code === 'not_here') return new Refusal(409, 'not_here', `${owner} 开着的 Orca 里没有这个会话，现在做不了`)
    return error
  }
}

const deedOf = ({ act, key, value }) => (act === 'stop' ? '让智能体停下' : `把${key === 'model' ? '模型' : '推理强度'}换成了 ${value}`)
