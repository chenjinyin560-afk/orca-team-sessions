/** 管理后台, for administrators: the page of the team server in a browser, which this opens signed in. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { NotDone } from '../parts/not-done'
import { Section } from '../ui/form'
import type { State } from '../store'

/** The block of the server with that page. */
const BLOCK = 'admin-page'
/** Whether the server has one: one from before it does not, and it can be turned off there. */
export const hasAdminPage = ({ status }: Pick<State, 'status'>): boolean => status.value?.blocks?.includes(BLOCK) ?? false

export function AdminPage({ app: { state, acts } }: { app: App }) {
  const { doing, failed } = state.settings
  const isOpening = doing.includes('admin page')
  return html`
    <${Section} title="管理后台" about="在浏览器里看谁在线、哪里出了错，管成员，看机器人连没连上。">
      <div><button class="btn sm" disabled=${isOpening} onClick=${() => void acts.settings.openAdminPage()}>${isOpening ? '正在打开…' : '打开管理后台'}</button>
        <${NotDone} what="没有打开" failure=${failed['admin page']} /></div>
    <//>`
}
