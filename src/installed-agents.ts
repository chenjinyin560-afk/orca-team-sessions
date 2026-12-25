/** Which agents Orca can start in a workspace. Its plugin interface does not tell; its command does. */
import { logged } from '../host/reports/why.mjs'
import type { OrcaChats } from './orca-chats'
import { askOrca, inWorkspace, type OrcaCommandError } from './orca-command'
import type { InstalledAgent } from './protocol'

/** What a person can do something about; whatever else Orca says is for the log. */
const REASONS: Record<string, string> = { cut_off: 'Orca 没有及时回答', runtime_unavailable: 'Orca 的命令行连不上正在运行的 Orca', ssh_host_not_served: 'Orca 现在连不上这台 SSH 电脑上它自己的服务，先在 Orca 里重新连接这台电脑' }

/**
 * Looks where that workspace runs its agents, by the ids and names that Orca has for them. One that its owner turned off
 * in Orca's settings is not among them.
 * @param chats what knows of which agents there are chats there; null where there are none for any
 */
export async function installedAgents(workspaceId: string, chats: Pick<OrcaChats, 'has'> | null, log: (line: string) => void): Promise<InstalledAgent[]> {
  const { agents } = await askOrca<{ agents: { id: string; name: string; default: boolean }[] }>('agent', 'installed', ...inWorkspace(workspaceId)).catch((error: OrcaCommandError) => {
    logged(log, `没能问 Orca 工作区 ${workspaceId} 里有哪些 AI 工具：${error.code}：${error.message}`, { what: '没能问 Orca 一个工作区里有哪些 AI 工具', error })
    throw new Error(REASONS[error.code] ?? 'Orca 没有答上来')
  })
  return Promise.all(agents.map(async ({ id, name, default: isDefault }) => {
    const noChat = !chats ? 'place' : await chats.has(id, workspaceId) ? null : 'agent'
    return { kind: id, name, isDefault, ...(noChat && { noChat } as const) }
  }))
}
