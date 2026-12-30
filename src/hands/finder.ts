/**
 * What was just begun has no name among the sessions yet: its agent gives it one once it has read the first words. Orca
 * says neither which session a chat is nor when; of a session it says in which chat it is, and of a terminal which session
 * runs there.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import type { OrcaWorkerApi } from 'orca/worker'
import type { OrcaChats } from '../orca-chats'
import type { OrcaSessions } from '../orca-sessions'
import type { InOrca } from '../protocol'

const [NAMED_WITHIN, LOOKED_EVERY] = [3 * 60_000, 3_000]

/** What Orca calls the place where something was begun. */
export type Begun = { chat: string } | { terminalId: string; workspaceId: string }

export class SessionFinder {
  readonly #needs: { orca: OrcaWorkerApi; sessions: OrcaSessions; chats: OrcaChats }

  constructor(needs: { orca: OrcaWorkerApi; sessions: OrcaSessions; chats: OrcaChats }) {
    this.#needs = needs
  }

  /** @param kind the agent that was begun @returns null when it was not found in time */
  async find(begun: Begun, kind: string): Promise<InOrca | null> {
    for (const end = Date.now() + NAMED_WITHIN; Date.now() < end; await sleep(LOOKED_EVERY, undefined, { ref: false })) {
      const session = 'chat' in begun ? await this.#ofChat(begun.chat, kind) : await this.#inTerminal(begun)
      if (session) return session
    }
    return null
  }

  /** The newest are gone through. */
  async #ofChat(chat: string, kind: string): Promise<InOrca | null> {
    const { sessions, chats } = this.#needs
    const since = Date.now() - NAMED_WITHIN
    const { sessions: listed } = await sessions.list()
    for (const { id, workspaceId = null } of listed.filter((one) => one.agent.kind === kind && one.updatedAt > since)) {
      if ((await chats.find(id))?.id === chat) return { workspaceId, agent: kind, sessionId: id }
    }
    return null
  }

  async #inTerminal({ terminalId, workspaceId }: { terminalId: string; workspaceId: string }): Promise<InOrca | null> {
    const { agents } = await this.#needs.orca.host.call('agents.list', { workspaceId })
    const found = agents.find((one) => one.terminalId === terminalId && one.sessionId)
    return found?.sessionId && found.agent ? { workspaceId, agent: found.agent, sessionId: found.sessionId } : null
  }
}
