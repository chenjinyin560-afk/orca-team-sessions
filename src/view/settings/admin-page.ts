/** 管理后台, for administrators: the page of the team server in a browser, which this opens signed in. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { NotDone } from '../parts/not-done'
import { Leads } from '../ui/form'
import type { State } from '../store'

/** The block of the server with that page. */
const BLOCK = 'admin-page'
/** Whether the server has one: one from before it does not, and it can be turned off there. */
export const hasAdminPage = ({ status }: Pick<State, 'status'>): boolean => status.value?.blocks?.includes(BLOCK) ?? false

export function AdminPage({ app: { state, acts } }: { app: App }) {
  const { doing, failed } = state.settings
  const isOpening = doing.includes('admin page')
  return html`
    <section class="u-section" aria-label="管理后台"><div class="u-lines">
      <${Leads} label="管理后台" about="谁在线、运行日志、机器人，在浏览器里看" now=${isOpening ? '正在打开…' : '打开'} onPress=${() => { if (!isOpening) void acts.settings.openAdminPage() }} />
      <${NotDone} what="没有打开" failure=${failed['admin page']} />
    </div></section>`
}
