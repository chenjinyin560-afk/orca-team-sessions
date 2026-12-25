/**
 * Allows a step of Claude Code's in a terminal, for its owner who pressed so in Feishu. The team server asks for this only
 * where `MAY_APPROVE` is turned on there (server/feishu/bot/approvals.mjs), which it is not until that was decided.
 *
 * In one of Orca's chats there is no such way, and none is looked for: Orca takes that from a person at its own window or
 * phone alone. What is typed into a terminal goes to whatever is in front there, so its screen has to show this very
 * question, with its whole command, and “Yes” chosen.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { isClaude, sourceOf } from '../../agents'
import { askOrca } from '../../orca-command'

const YES_IS_CHOSEN = /❯\s*1\.\s*Yes\b/
/** What Claude Code draws round it, and where a line goes on in the next one. */
const bare = (text: string) => text.replace(/[\s│╎|]/g, '')
const [YES, ESCAPE] = ['1', '\x1b']

type Screen = { terminal?: { source?: string; tail?: string[] } }

export class Approving {
  readonly #orca: OrcaWorkerApi
  readonly #isHere: (hostId: string) => boolean

  /** `isHere`: whether a session is on the computer that this Orca runs on. */
  constructor(orca: OrcaWorkerApi, isHere: (hostId: string) => boolean) {
    this.#orca = orca
    this.#isHere = isHere
  }

  async canApprove(hostId: string, sourceId: string): Promise<boolean> {
    return await this.#terminalOf(hostId, sourceId) !== null
  }

  async approve({ hostId, sessionId, code, yes }: { hostId: string; sessionId: string; code: string; yes: boolean }): Promise<void> {
    const terminalId = await this.#terminalOf(hostId, sessionId)
    if (!terminalId) throw new Error('这个会话不在终端里，只能在 Orca 里点')
    const { terminal } = await askOrca<Screen>('terminal', 'read', '--terminal', terminalId, '--screen')
    const screen = terminal?.source === 'screen' ? (terminal.tail ?? []).join('\n') : ''
    if (!code || !YES_IS_CHOSEN.test(screen) || !bare(screen).includes(bare(code))) throw new Error('那个终端里现在不是这一问，或者没有显示全。到 Orca 里点')
    const { accepted } = await this.#orca.host.call('terminal.sendText', { terminalId, text: yes ? YES : ESCAPE, enter: false })
    if (!accepted) throw new Error('那个终端没有收下，到 Orca 里点')
  }

  /** The terminal in which Orca says that this session waits; null when it is in none. */
  async #terminalOf(hostId: string, sourceId: string): Promise<string | null> {
    const { agent, id } = sourceOf(sourceId)
    if (!isClaude(agent) || !this.#isHere(hostId)) return null
    const { workspaces } = await this.#orca.host.call('workspace.list')
    for (const { id: workspaceId } of workspaces) {
      const { agents } = await this.#orca.host.call('agents.list', { workspaceId }).catch(() => ({ agents: [] }))
      const found = agents.find((one) => one.sessionId === id && one.terminalId && ['waiting', 'blocked'].includes(String(one.state)))
      if (found) return found.terminalId
    }
    return null
  }
}
