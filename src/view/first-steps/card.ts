/** On top of 会话, where the panel opens, for whoever has not done anything here yet: see steps.ts. */
import type { App } from '../acts'
import { html, useLayoutEffect } from '../lib/preact-htm.mjs'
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
  return html`
    <div class="card mt8" role="group" aria-label="先做一件">
      <div class="row gap6"><span class="grow strong">先做一件</span><button class="link small" onClick=${acts.endFirsts}>不用了</button></div>
      ${steps.map(({ id, title, about, name, act }) => html`
        <div key=${id} class="row gap6 mt8"><div class="col grow"><span>${title}</span><span class="small muted">${about}</span></div><button class="btn sm" onClick=${act}>${name}</button></div>`)}
      <${StillMissing} app=${app} />
    </div>`
}
