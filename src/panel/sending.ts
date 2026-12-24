/** What this person writes into sessions: the drafts, sending them, and what became of it. */
import { atom, read, set, update } from 'orca'
import type { Delivery } from '../protocol'
import { act, ask, drafts, isOpen, kept, sent, tell } from './state'

/**
 * The last message for each session that did not surely arrive. Sending the same words again is sending
 * the same message: under its id, the computer does not type it twice.
 */
type Attempt = { messageId: string; text: string } & Partial<Delivery>
export const attempts = atom<Record<string, Attempt>>('attempts', {})

/** Different for every message of a person, which is all it has to be. */
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

export function write(id: string, text: string): void {
  set(drafts, { ...read(drafts), [id]: text })
  set(kept, null)
}

export function send(session: { id: string; title: string }): void {
  const { id } = session
  const text = read(drafts)[id] ?? ''
  if (text.trim() === '') return
  void act('say', async () => {
    const before = read(attempts)[id]
    const messageId = before?.text === text ? before.messageId : newId()
    update(attempts, (all) => ({ ...all, [id]: { messageId, text } }))
    // The worker always says how it went; without its answer, nobody knows.
    const delivery: Delivery = await ask('session.say', { id, text, messageId }, { timeoutMs: 120_000 }).catch((error: Error) => ({ outcome: 'unsure', why: error.message }))
    const { outcome, why } = delivery
    if (outcome === 'unsure' || outcome === 'not_sent') {
      update(attempts, (all) => ({ ...all, [id]: { messageId, text, outcome, why } }))
      if (!isOpen(id)) throw new Error(outcome === 'unsure' ? `${why}。先回去看一眼对话，再决定要不要重发` : why) // said where this person is by now
      return
    }
    update(attempts, ({ [id]: _, ...others }) => others)
    if (read(drafts)[id] === text) write(id, '')
    if (outcome === 'repeated') tell('这条之前已经送到了，没有再送一遍。', session)
    else update(sent, (all) => ({ ...all, [id]: [...(all[id] ?? []), { text, at: Date.now() }] }))
  }, session)
}
