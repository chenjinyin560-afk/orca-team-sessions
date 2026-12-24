/**
 * A press on 团队会话 in Orca's status bar shows the panel, and so does 打开团队会话 among Orca's commands. The plugin
 * interface (host API 1.10) only opens and closes the sidebar, with whatever was in it last; Orca's command line shows
 * one panel of one plugin.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { askOrca, type OrcaCommandError } from './orca-command'

/** The one in the manifest. It is called so since the first release: one of another name would have to be allowed anew by everybody who has the plugin. */
export const PANEL = 'sessions'
const NOT_SHOWN = '没能打开面板。先在 Orca 里打开一个工作区再点一次，或者点右边侧栏里的“团队会话”。'

export type Listed = { plugins: { pluginKey: string; status: string }[] }

export function showsPanel(orca: OrcaWorkerApi, ask: typeof askOrca = askOrca): void {
  /** What Orca calls this plugin begins with who published it, which only Orca knows. Of two of them, as while one is being developed, this is the one that runs. */
  const nameOf = async () => (await ask<Listed>('plugin', 'list')).plugins.find(({ pluginKey, status }) => pluginKey.endsWith('.team-sessions') && status === 'running')?.pluginKey
  let name: string | undefined
  orca.commands.register('show', async () => {
    try {
      name ??= await nameOf()
      if (!name) throw new Error('not among the plugins that run')
      await ask('plugin', 'open', name, '--panel', PANEL)
    } catch (error) {
      const { code = '', message } = error as OrcaCommandError
      orca.log(`没能打开面板：${code} ${message}`)
      // What a command answers, the status bar does not show.
      void orca.host.call('notifications.show', { title: '团队会话', body: NOT_SHOWN })
    }
  })
}
