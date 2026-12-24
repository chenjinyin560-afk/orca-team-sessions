/** On top of one's own session: what happened in the iteration that it follows. It is the same as its row in 待办, and gone from both once it was dealt with. */
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import { sessionIdOf, type Rec } from '../../logic/records'
import { ago } from '../../logic/time'
import type { RowAct } from '../../shell/todo'
import { newsId } from './rows'

/** More of them than that are in 待办. */
const MOST = 2

export function DefectNews({ app, rec }: { app: App; rec: Rec }) {
  if (!rec.mine) return null
  const id = newsId(rec.agent.kind, sessionIdOf(rec))
  const rows = app.acts.pagesNow().filter((page) => page.id === 'feishu').flatMap((page) => page.rows(app)).filter((row) => row.id.startsWith(id)).slice(0, MOST)
  return rows.map((row) => html`
    <div class="note info mt8" key=${row.id} role="status">
      <div class="lines2">${typeof row.at === 'number' ? ago(row.at, app.state.now) : ''} ${row.who?.name ?? ''} ${row.text}</div>
      <div class="row gap6 mt4">
        ${(row.acts as RowAct[]).map(({ name, act, isBusy }) => html`<button key=${name} class="btn sm" disabled=${isBusy} onClick=${act}>${name}</button>`)}
        <button class="btn sm ghost" onClick=${row.open}>看单子</button>
      </div>
    </div>`)
}
