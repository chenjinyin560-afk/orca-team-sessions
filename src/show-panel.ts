/**
 * A press on 团队会话 in Orca's status bar shows the panel, and so does 打开团队会话 among Orca's commands. The plugin
 * interface (host API 1.10) only opens and closes the sidebar, with whatever was in it last; Orca's command line shows
 * one panel of one plugin, and that beside a workspace alone: on a page of Orca's own, as that of the plugins right after
 * this one was turned on, it says no. Then a workspace is shown first, as Orca's own “打开面板” on that page does.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { logged } from '../host/reports/why.mjs'
import { askOrca, type OrcaCommandError } from './orca-command'
import { askRuntime } from './orca-runtime'
import { OrcaWindow } from './orca-window'

/** The one in the manifest. It is called so since the first release: one of another name would have to be allowed anew by everybody who has the plugin. */
export const PANEL = 'sessions'
const NOT_SHOWN = '没能打开面板。先在 Orca 里打开一个工作区再点一次，或者点右边侧栏里的“团队会话”。'

export type Listed = { plugins: { pluginKey: string; status: string }[] }

/** The workspace in front, wherever it is; else one in which something is open, else any. */
async function someWorkspace({ host }: OrcaWorkerApi): Promise<string | undefined> {
  const inFront = await host.call('workspace.readContext').catch(() => null)
  if (inFront?.workspaceId) return inFront.workspaceId
  const { workspaces } = await host.call('workspace.list', { includeStatus: true })
  return (workspaces.find(({ status }) => status && status.state !== 'inactive') ?? workspaces[0])?.id
}

export function showsPanel(orca: OrcaWorkerApi, ask: typeof askOrca = askOrca, window: Pick<OrcaWindow, 'show'> = new OrcaWindow(orca, askRuntime)): void {
  /** What Orca calls this plugin begins with who published it, which only Orca knows. Of two of them, as while one is being developed, this is the one that runs. */
  const nameOf = async () => (await ask<Listed>('plugin', 'list')).plugins.find(({ pluginKey, status }) => pluginKey.endsWith('.team-sessions') && status === 'running')?.pluginKey
  let name: string | undefined
  orca.commands.register('show', async () => {
    try {
      name ??= await nameOf()
      if (!name) throw new Error('not among the plugins that run')
      const open = () => ask('plugin', 'open', name!, '--panel', PANEL)
      await open().catch(async (error: OrcaCommandError) => {
        const workspaceId = error.code === 'invalid_argument' && await someWorkspace(orca)
        if (!workspaceId) throw error
        await window.show(workspaceId, open)
      })
    } catch (error) {
      const { code = '', message } = error as OrcaCommandError
      logged(orca.log, `没能打开面板：${code} ${message}`, { what: '没能打开面板', error })
      // What a command answers, the status bar does not show.
      void orca.host.call('notifications.show', { title: '团队会话', body: NOT_SHOWN })
    }
  })
}
