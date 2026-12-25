/**
 * Begins a session of this person's with a question from Feishu as its first words. It stays on this computer, as every
 * session that they have not shared: the team server is told which one it is, and asks here for the answer. It begins like everything that is handed to a session (`parts.hands`),
 * with the agent and the model that this person chose last, and nothing comes to the front for it; and in the workspace that
 * they have chosen for this (`begin-where.ts`).
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { sourceIdOf } from '../../agents'
import { newId } from '../../new-id'
import { BegunError } from '../../worker/begun'
import type { Parts } from '../../worker/parts'
import type { BeginWhere } from './begin-where'

/** What was begun has a name once its agent has read the first words. */
const NAMED_WITHIN = 3 * 60_000
type Named = { hostId: string; sourceId: string }

export class Beginning {
  readonly #parts: Pick<Parts, 'hands'>
  readonly #where: Pick<BeginWhere, 'all'>
  /** What was begun and has no name yet, by what it is about. */
  readonly #waiting = new Map<string, (named: Named) => void>()

  constructor(parts: Pick<Parts, 'hands'>, where: Pick<BeginWhere, 'all'>) {
    this.#parts = parts
    this.#where = where
    // It is told twice: at first there may only be a chat.
    parts.hands.whenSent(({ ready, place }) => {
      if ('session' in place && place.hostId) this.#waiting.get(ready.about)?.({ hostId: place.hostId, sourceId: sourceIdOf(place.agent, place.session.sessionId) })
    })
  }

  /** @param claim see `WorkerPage.calls` @returns which session it is. A failure has words for whoever asked in Feishu: 主人 is the one whose Orca this is */
  async begin({ title, text }: { title: string; text: string }, claim: () => Promise<unknown>): Promise<Named> {
    const { hands } = this.#parts
    const about = `feishu question ${newId()}`
    const named = new Promise<Named>((resolve) => this.#waiting.set(about, resolve))
    try {
      const { workspaceId } = await this.#where.all()
      if (!workspaceId) throw new Error('主人的 Orca 里没有能用的工作区。请主人在 Orca 里打开一个文件夹，再说一遍')
      await claim()
      const ready = await hands.hand({ about, title, words: text, into: { newIn: workspaceId }, send: true })
      if (ready.state !== 'sent' && ready.state !== 'unsure') {
        await hands.drop(ready.id) // it is not for this person to send it later: whoever asked is told now that it did not work
        throw new Error(`主人的 Orca 没有开成新会话：${ready.why ?? '没有说原因'}`)
      }
      // An agent is at the question by now.
      const found = await Promise.race([named, sleep(NAMED_WITHIN, null, { ref: false })])
      if (!found) throw new BegunError('主人的 Orca 开了新会话，但没认出是哪一个，这一句的回答到不了飞书')
      return found
    } finally {
      this.#waiting.delete(about)
    }
  }
}
