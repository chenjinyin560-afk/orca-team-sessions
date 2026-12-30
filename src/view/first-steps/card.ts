/** On top of 会话, where the panel opens, for whoever has not done anything here yet: see steps.ts. */
import type { App } from '../acts'
import { html, useLayoutEffect } from '../lib/preact-htm.mjs'
import { Cross } from '../parts/icons'
import { StillMissing } from '../shell/missing-pages'
import { firstSteps } from './steps'

export function FirstSteps({ app }: { app: App }) {
  const { state, acts } = app
  const steps = state.firsts === 'open' || state.firsts === 'connecting' ? firstSteps(app) : []
  const isDone = steps === null
  useLayoutEffect(() => {
    if (isDone) acts.endFirsts()
  }, [isDone])
  if (!steps || steps.length === 0) return null
  const [{ title, about, name, act }, ...rest] = steps
  return html`
    <section class="card mt8 firsts" aria-label="先做一件">
      <div class="row gap6"><span class="grow small muted">先做一件${rest.length > 0 && ` · 还有 ${rest.length} 件`}</span><button class="icon" title="不用了" aria-label="不用了" onClick=${acts.endFirsts}><${Cross} /></button></div>
      <div class="row gap6 wrap firsts-now"><div class="grow"><div class="strong">${title}</div><div class="small muted">${about}</div></div><button class="btn sm pri" onClick=${act}>${name}</button></div>
      ${rest.length > 0 && html`<div class="firsts-rest">${rest.map((one) => html`<button key=${one.id} class="link small" title=${one.about} onClick=${one.act}>${one.title}</button>`)}</div>`}
      <${StillMissing} app=${app} />
    </section>`
}
