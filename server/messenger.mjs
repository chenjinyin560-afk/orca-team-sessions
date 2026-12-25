/** Brings people's messages to the computer a session runs on. */
import { randomUUID } from 'node:crypto'
import { AT_WORK, HELD } from './until-owner.mjs'
import { isClaude, sourceOf } from '../host/agents.mjs'
import { commandIn, isForOthers } from '../host/side-acts/commands.mjs'
import { readable, Refusal, text } from './http.mjs'
import { whyGone } from './leaving.mjs'

/** Added to why a message did not get through. */
const WORDS = { notStarted: '这条没有送进去', unsure: '不确定送到没有' }
const MAX_MESSAGE = 20_000
/** Sending again happens within minutes. */
const REMEMBERED = 1_000

/** With these its owner's Orca can have it go on: it is closed, or its folder is gone. */
const OPENS = ['closed', 'folder_gone']
/** With this code its owner's Orca is asked again before the message goes in: it goes into a chat, and by what is known here it would not. */
const LOOK_AGAIN = 'look_again'

/** What becomes of a message that has to wait on the server, or is taken out before it is in its session: `queued`, it waits in Orca from now on. @typedef {'in' | 'queued' | 'withdrawn' | 'unknown'} Fate */
/**
 * @typedef {object} How
 * @property {(fate: Fate, why: string, error?: { code: string, isUnheard?: true }, card?: string) => void} [became] hears it before anybody else does. When it throws for one that somebody
 *   takes out, that one stays; `error`: nobody took it out, and this is why it did not get in; `card`: the name that it has in Orca's queue from now on
 */
/** @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, tell: (userIds: string[], type: string, data?: object) => void, noteVisit: Function,
 *   access: ReturnType<typeof import('./access.mjs').createAccess>, queues: ReturnType<typeof import('./queues.mjs').createQueues>,
 *   once: ReturnType<typeof import('./once.mjs').createOnce>,
 *   requireTaken: (sourceId: string, then: string) => void }} server `requireTaken`: whoever runs the server can turn off the sessions of an agent */
export function createMessenger({ store, live, tell, noteVisit, access, queues, once, requireTaken }) {
  /** Session id -> how opening it goes. Every message comes through here, so nobody else opens one. */
  const openings = new Map()
  /** The last messages that got into a session, as far as the server heard. */
  const arrived = new Set()
  /** Message -> the computer that could not take it, as the agent was at work there: its author's program brings it again once that rests. */
  const busyAt = new Map()
  return { send, hasArrived }

  /**
   * When this fails, the message is not in the session and will not be, except with the code `timeout`, or `unsure`
   * from the computer: then it may be. Sent again under the same `messageId`, it does not go there twice, but is `repeated`
   * (once.mjs); where nobody here knows of it any more, its computer says so.
   * With `now`, it is to go before all that waits. A closed session whose folder is none of its owner's projects in Orca has that
   * added by their plugin, whoever wrote. With `addsFolder`, the author is its owner, who is told which it was (`addedFolder`), and
   * nobody else is; a plugin from before adds it for them alone. `joined`: it is one message there with what the owner was typing. `queued`: it waits under that name, in the queue of Orca's chat or for
   * the owner to have a stopped agent go on, and how it went to have it go first. A repeated one is `queued`, too, when it
   * waited at first, though it be in or taken out by now: under that name its author hears what became of it.
   *
   * Whoever writes from Feishu need not be in the team: then `user.stillOpen(sessionId)` gives the session as it is now, or
   * throws why they may not write into it any more, and `user.guestOf` is the owner who has let them in.
   * @param {How} [how]
   */
  async function send(user, session, body, how) {
    requireTaken(session.sourceId, '现在不能往里发话。已经共享的照常能看')
    // Whoever takes someone else's id for a message does not keep that one from arriving.
    const messageId = `${user.id} ${body.messageId ? text(body.messageId, 'messageId') : randomUUID()}`
    const stillCounts = ({ id }) => {
      const { fate, why } = queues.fateOf(user.id, id) ?? {}
      if (fate === 'withdrawn') throw why ? new Refusal(409, 'withdrawn', `${why}，${WORDS.notStarted}`) : new Refusal(409, 'taken_back', '你把它删掉了')
      // One that is to go before the others now is looked for among them again: somebody may have changed it.
      return !body.now && fate !== 'unknown'
    }
    return once.pass(`${messageId} ${session.id}`, () => bring(user, session, messageId, body, how), stillCounts)
  }

  /**
   * Whether a message is in its session, for an author who did not hear so when it was sent. Nothing is sent for that. Only its name counts:
   * where neither the server nor the session's computer has had one of that name, or that is away or has an older program, it is not known to be there.
   * @returns {Promise<{ hasArrived: boolean, lost?: string }>} `lost`: it surely is not there, nor will it be, and this is why
   */
  async function hasArrived(user, session, body) {
    const messageId = `${user.id} ${text(body.messageId, 'messageId')}`
    if (once.hasArrived(`${messageId} ${session.id}`)) return { hasArrived: true }
    const said = await live.call(`host:${session.hostId}`, 'say.hasArrived', { sessionId: session.sourceId, messageId, from: user.name, text: wordsFrom(body.text) }).catch(() => false)
    return { hasArrived: said === true, ...(said?.lost && { lost: String(user.id === session.ownerId ? said.lost.toOwner : said.lost.toColleague) }) }
  }

  async function bring(user, session, messageId, body, how) {
    const isCommand = body.isCommand === true && user.id !== session.ownerId
    if (isCommand) requireCommand(session, body.text)
    // What its owner writes is taken in a chat of Orca's also while the agent there waits for them: nobody else's is. And why it was not taken is said to them in other words.
    const message = { from: isCommand ? '' : user.name, text: wordsFrom(body.text), messageId, ...(user.id === session.ownerId && { own: true, ...(body.addsFolder === true && { addsFolder: true }) }), ...(Number.isFinite(body.ago) && { ago: body.ago }) }
    if (busyAt.has(messageId) && busyAt.get(messageId) !== session.hostId) throw notStarted('主人换到另一台电脑上接着用这个会话了')
    const heldAs = queues.heldAs(session.id, messageId)
    if (heldAs) return { repeated: false, queued: heldAs }
    requireStillAllowed(user, session) // `session` can be how it was some time ago, when its owner let this in
    const way = queues.enter(user, session, message.text, body.messageId ?? messageId, how)
    let isLookedAt = user.id === session.ownerId // nothing is held back of what they write
    /** As it was when the message set out: into that file on that computer it goes. */
    let sent = session
    /** @param {{ into?: 'chat' | 'terminal' }} [said] what its computer says of where it puts it; one with an older program says nothing */
    const requireAllowed = (said) => {
      way.requireWanted()
      requireStillAllowed(user, sent)
      if (!isLookedAt && said && said.into !== 'terminal' && queues.isTakenForTerminal(session.id)) throw new Refusal(409, LOOK_AGAIN, `没查到 ${session.owner} 有没有停止智能体，${WORDS.notStarted}`)
      const why = queues.whyHeldBack(user, session)
      if (why) throw new Refusal(409, HELD, why)
    }
    /** It goes on in another file by now: into that the message goes. */
    const follow = () => (sent = { ...session, sourceId: store.getSession(session.id)?.sourceId ?? session.sourceId })
    const note = () => isNews(messageId) && noteVisit(user, session, 'message', `${message.text.length} 个字`)
    /** Fails with `HELD` when only the owner can have the agent go on by now: then it is not in, and waits. `first`: it is to go before all that waits; `isHeld`: it waited here already. */
    const putIn = async (first, isHeld = false) => {
      let waits = false
      // Its chat can have been rewound while this waited for the owner: then it goes into what the chat is by now.
      if (isHeld) follow()
      try {
        const answer = await typeInto(sent, message, requireAllowed, way, follow).catch(async (error) => {
          if (error.code !== LOOK_AGAIN) throw error
          await queues.lookAnew(session)
          isLookedAt = true
          way.sending()
          return typeInto(sent, message, requireAllowed, way, follow)
        })
        note()
        if (answer?.kept === true) tell([session.ownerId], 'notice', { text: `你刚才在「${session.title}」里打的几个字，被 Claude 收着，没有丢。到那里按 Ctrl+S 就回来` })
        const told = { ...(answer?.addedFolder && { addedFolder: answer.addedFolder }), ...(answer?.joined === true && { joined: true }) }
        if (answer?.repeated && !answer.queued) return { repeated: true, ...told }
        const queued = await way.arrived(answer?.queued, first) ?? (answer?.repeated ? { id: answer.queued } : null)
        return { repeated: Boolean(answer?.repeated), ...(queued && { queued }), ...told }
      } catch (error) {
        waits = error.code === HELD || queues.mayWaitAfter(error, user, session, isHeld)
        if (waits) throw new Refusal(409, HELD, error.message)
        if (error.code === AT_WORK) remember(busyAt, messageId, session.hostId)
        throw error
      } finally {
        if (!waits) way.leave()
      }
    }
    const mustWait = await queues.mustWait(user, session).catch((error) => {
      way.leave()
      throw error
    })
    if (!mustWait) {
      try {
        return await putIn(Boolean(body.now))
      } catch (error) {
        if (error.code !== HELD) throw error
      }
    }
    try {
      way.requireWanted()
      requireStillAllowed(user, session)
      queues.requireCanWait(session)
    } catch (error) {
      way.leave()
      throw error
    }
    const isStopped = queues.isStopped(session.id)
    if (isStopped) note()
    const why = queues.whyHeldBack(user, session) || '前面还有等着送进去的'
    // It was said that it does not go before the others: nor does it later, when it is their turn.
    return { repeated: false, queued: { ...queues.hold(user, session, way, () => putIn(false, true), messageId), ...(body.now && { first: 'not', why }) } }
  }

  /**
   * Whether this is the first time that the server hears of a message that it is in its session. One that is sent
   * again because its author did not hear so is the same message, and is written down already.
   */
  function isNews(messageId) {
    if (arrived.has(messageId)) return false
    arrived.add(messageId)
    if (arrived.size > REMEMBERED) arrived.delete(arrived.values().next().value)
    return true
  }

  /** A command goes without the name of whoever gives it, or the agent would take it for words. Only Claude does in one of Orca's chats; in a terminal its own program would, where there is more that is the owner's. */
  function requireCommand({ sourceId, inChat, owner }, words) {
    if (isForOthers(commandIn(String(words))) && inChat && isClaude(sourceOf(sourceId).agent)) return
    throw new Refusal(409, 'not_a_command', `这类命令只有 ${owner} 自己能用，${WORDS.notStarted}`)
  }

  /** What someone wrote to a session. Whoever wrote it reads why it is not taken. */
  function wordsFrom(typed) {
    const words = readable(typed)
    if (!words) throw new Refusal(400, 'bad_input', '消息里没有字，写点什么再发')
    if (words.length > MAX_MESSAGE) throw new Refusal(400, 'bad_input', `消息太长了：有 ${words.length} 个字，最多 ${MAX_MESSAGE} 个，请分成几条发`)
    return words
  }

  /**
   * A closed session is opened by its owner's Orca first: once, for all messages that come meanwhile. For its owner's own
   * words it may do more, so that is another opening: two of one session at the same time are one again in their Orca.
   */
  async function typeInto(session, message, requireAllowed, way, follow) {
    const { addsFolder, ...words } = message
    const key = addsFolder ? `${session.id} own` : session.id
    const mayStart = (said) => {
      requireAllowed(said ?? {})
      way.goesIn()
    }
    // `mustClaim` tells the computer to ask before it types; older servers do not have that, and one with an older program does not ask: so it is looked at each time that one is told to type, too.
    const say = ({ sourceId } = session) => {
      requireAllowed()
      return live.call(`host:${session.hostId}`, 'say', { sessionId: sourceId, ...words, mustClaim: true }, { mayStart, words: WORDS })
    }
    if (!openings.has(key)) {
      try {
        return await say()
      } catch (error) {
        if (!OPENS.includes(error.code)) throw error
        live.requireOpen(`user:${session.ownerId}`, error)
      }
    }
    way.opening()
    const going = openings.get(key)
    const opened = await (going ?? open(session, key, addsFolder))
    way.sending()
    const answer = await say(opened?.goesOnIn ? follow() : session)
    // Whoever had it opened is told, and not each of those that waited for the same.
    return going || !opened ? answer : { ...answer, ...(opened.addedFolder && { addedFolder: opened.addedFolder }) }
  }

  /** @param key under which the others that come meanwhile find it @returns {Promise<{ addedFolder?: string, goesOnIn?: string } | null>} an older plugin says nothing; `goesOnIn`: its folder was gone, and it goes on in another file, in another workspace */
  function open({ hostId, sourceId, ownerId }, key, addsFolder) {
    const opening = live.call(`user:${ownerId}`, 'open', { hostId, sessionId: sourceId, ...(addsFolder && { addsFolder }) })
      .catch((error) => {
        throw error.code === 'timeout' ? new Refusal(422, 'not_opened', `Orca 没有及时打开这个会话，${WORDS.notStarted}`) : error
      })
      .finally(() => openings.delete(key))
    openings.set(key, opening)
    return opening
  }

  /**
   * Between sending a message and typing it, a lot can change: its author can have left the team, or the login that
   * it came from can have ended; its owner can have stopped it, or gone on with the session somewhere else.
   * @param {{ id: string, hostId: string, sourceId: string, ownerId: string, owner: string }} sent the session as it was when the message came: on
   *   that computer, and into that file there, it is about to be typed
   */
  function requireStillAllowed(user, sent) {
    // Who is not at a panel of theirs has no login that the message came from: whatever brings it says itself whether they still may.
    const author = user.mayStill ? user.mayStill() : store.whoHas(user.token)
    if (author?.hasLeft) throw new Refusal(403, 'forbidden', `你已经不在团队里，${WORDS.notStarted}`)
    if (!author) throw notStarted('发这条消息的登录已经失效')
    const session = user.stillOpen ? user.stillOpen(sent.id) : stillOpenTo(user, sent)
    requireTaken(sent.sourceId, WORDS.notStarted)
    if (session.hostId !== sent.hostId) throw notStarted('主人换到另一台电脑上接着用这个会话了')
    if (session.sourceId !== sent.sourceId) throw notStarted('主人把这个聊天回退了')
  }

  /** The session as it is now, if this person may still write into it. */
  function stillOpenTo(user, sent) {
    try {
      return access.allowed(user, sent.id, 'edit')
    } catch ({ status, code }) {
      throw new Refusal(status, code, `${code === 'forbidden' ? '主人已经改成只能看' : whyGone(store, sent)}，${WORDS.notStarted}`)
    }
  }
}

function remember(map, key, value) {
  map.set(key, value)
  if (map.size > REMEMBERED) map.delete(map.keys().next().value)
}

/** With this code, no other program on that computer is asked to bring the message either. */
const notStarted = (why) => new Refusal(409, 'not_started', `${why}，${WORDS.notStarted}`)
