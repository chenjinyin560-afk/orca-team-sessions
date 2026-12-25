/**
 * Brings a teammate's message into a session that is open in one of Orca's chats, whichever agent it is of. Into a
 * terminal, words are only typed where it is known what the agent there does with them, and that is of Claude Code alone:
 * see live-session.mjs.
 */
import { opensForWords, sourceOf } from './agents.mjs'
import { requireInChat, through } from './live-session.mjs'
import { signed } from './message.mjs'
import { DECISION, DeliveryError, inTerminal, NOT_OPEN, notInChat, onlyTerminals } from './not-delivered.mjs'

/**
 * @param {string} sessionId what the session is called on the server
 * @param {{ text: string, from: string }} message
 * @param {{ running?: { state: string, isInChat?: boolean }, chats?: import('./live-session.mjs').Chats, claim: (said: { into: 'chat' }) => Promise<unknown> }} how
 *   `running`: what Orca says of it; that it is in a chat is heard later than Orca has it there, so its chats are asked.
 *   `chats`: there is none where only this program runs. `claim` fails if the message should not be there any more: it is asked last
 * @returns {Promise<string | null | undefined>} `queued` of what `say` in live-session.mjs gives
 */
export async function sayInChat(sessionId, { text, from, own = false }, { running, chats, claim }) {
  const { agent, id } = sourceOf(sessionId)
  if (!chats) throw new DeliveryError('not_in_chat', onlyTerminals(agent.name))
  // Orca finds the chat that had a session before, too: two would write into it then.
  if (running && !running.isInChat) throw new DeliveryError('not_in_chat', inTerminal(agent.name))
  const chat = await chats.find(id)
  if (!chat) throw opensForWords(agent) ? new DeliveryError('closed', NOT_OPEN) : new DeliveryError('not_in_chat', notInChat(agent.name))
  // What its owner writes waits behind what the agent asks; nobody else's is taken meanwhile.
  if (running?.state === 'waiting' && !own) throw new DeliveryError('busy', DECISION)
  await claim({ into: 'chat' })
  await requireInChat(chat.id, async () => (await chats.find(id))?.id)
  return through(chats.say(chat, signed(from, text)), agent.name)
}
