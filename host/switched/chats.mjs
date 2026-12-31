/**
 * The chats of Orca's that went on with another agent, as from Codex to DeepSeek. For whoever has such a chat it is one, and Orca
 * shows it as one; each agent writes a session of its own, which knows nothing of the one before. Which sessions are of one chat,
 * Orca alone knows: it is read from its database, and nothing is written there.
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { orcaFolders } from '../agent-homes.mjs'
import { agentOf, sourceIdOf, sourceOf } from '../agents.mjs'
import { isSqliteAvailable, openToRead } from '../vendor/orca-readers/readers.mjs'

/** Several ask for it at once, as whoever lists sessions and whoever follows some. */
const KEPT = 2_000
/** @typedef {{ ids: string[], name: string | null }} Chat `ids`: its sessions as the server calls them, the oldest first, two at least. `name`: what its owner, or Orca, calls it */
/** @type {{ at: number, chats: Chat[] }} */
let last = { at: -Infinity, chats: [] }
/** What the items of a chat say of its sessions, which takes a while to find in a long one: as long as it is with the same one. */
const inItems = new Map()

/** @returns {Chat[]} none where Orca is from before it could do that, or this Node reads no databases */
export function switchedChats() {
  if (performance.now() - last.at < KEPT) return last.chats
  const files = isSqliteAvailable() ? [...new Set(orcaFolders())].map((folder) => path.join(folder, 'agent-session-domain.db')).filter((file) => existsSync(file)) : []
  last = { at: performance.now(), chats: files.flatMap((file) => chatsIn(file)) }
  return last.chats
}

/** The next one who asks reads it anew. */
export const forgetSwitched = () => { last = { at: -Infinity, chats: [] } }

/** The chat that a session is of, and where in it that is. @param {string} id @returns {{ chat: Chat, at: number } | null} */
export function chatWith(id) {
  const chat = switchedChats().find(({ ids }) => ids.includes(id))
  return chat ? { chat, at: chat.ids.indexOf(id) } : null
}

/** How many sessions a chat had before this one. @param {string} id */
export const countBefore = (id) => chatWith(id)?.at ?? 0

function chatsIn(file) {
  let database
  try {
    database = openToRead(file)
    const rows = database.prepare("SELECT session_id AS chat, record_json AS record FROM agent_session_records WHERE record_json LIKE '%\"providerSwitchedAtFence\"%'").all()
    return rows.flatMap(({ chat, record }) => chatFrom(database, `${file}\0${chat}`, chat, parsed(record)))
  } catch {
    return [] // from before it had this, or just being written: each session is listed by itself then
  } finally {
    database?.close()
  }
}

function chatFrom(database, key, chat, record) {
  const now = oneOf(record?.providerHandleChain?.at(-1)?.handle)
  if (!now) return [] // nothing was said to the new one yet
  const past = pastOnes(database, chat)
  const before = inItems.get(key)
  const as = [now, ...past].join('\0')
  const said = before?.as === as ? before.said : saidWithin(database, chat)
  inItems.set(key, { as, said })
  // What was there before the chat was cleared is no part of it any more.
  const cleared = past.findLastIndex((id) => said.cleared.includes(id))
  const known = [...said.ids.filter((id) => !past.includes(id)), ...past.slice(cleared + 1)].filter((id) => id !== now)
  const ids = lastOfEach([...known, now])
  return ids.length > 1 ? [{ ids, name: typeof record.conversationName === 'string' && record.conversationName.trim() ? record.conversationName.trim() : null }] : []
}

/** Which sessions it had before, the oldest first. An older Orca did not write that down. */
function pastOnes(database, chat) {
  try {
    return database.prepare('SELECT provider, native_id AS id FROM agent_session_past_conversations WHERE session_id = ? ORDER BY rowid').all(chat).map(({ provider, id }) => sourceIdOf(agentOf(provider), id))
  } catch {
    return []
  }
}

/** The same from what was said in it: Claude's and Codex's items have the name of their session in their own. `cleared`: those from before the chat was cleared last. */
function saidWith(database, chat) {
  const [cleared, ids] = [new Set(), new Set()]
  const rows = database.prepare("SELECT item_id AS item, codex_thread_id AS thread, context_clear AS clears FROM journal_items WHERE session_id = ? AND (item_id LIKE 'claude:%' OR codex_thread_id IS NOT NULL OR item_id LIKE 'codex:%' OR context_clear = 1) AND root = 1 ORDER BY sequence, sequence_index, ordinal").all(chat)
  for (const { item, thread, clears } of rows) {
    const [provider, id] = String(item).split(':')
    if (clears) {
      for (const one of ids) cleared.add(one)
      ids.clear()
    } else if (provider === 'claude') ids.add(sourceIdOf(agentOf('claude'), decodeURIComponent(id)))
    else if (thread || provider === 'codex') ids.add(sourceIdOf(agentOf('codex'), thread || decodeURIComponent(id)))
  }
  return { cleared: [...cleared].filter((id) => !ids.has(id)), ids: [...ids] }
}

/** One of an older Orca may note its items in another way: then only what it wrote down of the chat itself counts. */
function saidWithin(database, chat) {
  try {
    return saidWith(database, chat)
  } catch {
    return { cleared: [], ids: [] }
  }
}

function oneOf(handle) {
  const [provider, id] = [handle?.provider ?? handle?.agent, handle?.nativeId ?? handle?.sessionId ?? handle?.threadId]
  return typeof provider === 'string' && typeof id === 'string' && id ? sourceIdOf(agentOf(provider), id) : null
}

/** An agent that goes on in another file of its own, as after its chat was taken back to something said before, has all that counts in the last one. */
const lastOfEach = (ids) => ids.filter((id, at) => kindOf(id) !== kindOf(ids[at + 1]))
const kindOf = (id) => (id === undefined ? null : sourceOf(id).agent.kind)

function parsed(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
