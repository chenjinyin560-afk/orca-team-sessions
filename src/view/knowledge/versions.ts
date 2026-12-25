/** Beside the lists: every version of the knowledge, and the way back to any of them. */
import type { Version } from '../../knowledge/protocol'
import { html } from '../lib/preact-htm.mjs'
import { atTime } from '../logic/time'
import { Avatar } from '../parts/avatar'
import { NotDone } from '../parts/not-done'
import { Empty, Reading } from '../parts/reading'
import { BesideHead } from '../shell/beside'
import { isDoing } from './acts'
import { isAdmin, LastDone, type Given } from './parts'

export function VersionsBeside({ app, own }: Given) {
  const { state, acts } = own
  const { now } = app.state
  const version = state.page.value?.version
  return html`
    <${BesideHead} app=${app} title="以前的版本" sub=${version ? `现在是第 ${version.id} 版。每一版都留着` : '每一版都留着'} />
    <div class="body"><${LastDone} app=${app} own=${own} /><${Reading} read=${state.versions} what="以前的版本" retry=${acts.readVersions}>${(versions: Version[]) => (versions.length === 0 ? html`<${Empty} title="还没有版本">第一次发布以后就有了。<//>` : versions.map(({ id, at, userId, name, words }, nth) => html`
      <div key=${id} class=${`item plain ${nth === 0 ? 'first' : ''}`}>
        <${Avatar} id=${userId} name=${name} />
        <div class="col grow"><div class="tiny muted">第 ${id} 版 · ${atTime(at, now)}</div><div class="anywhere">${name} ${words}</div><${NotDone} what="没有回去" failure=${state.failed[`version ${id}`]} /></div>
        ${nth === 0 ? html`<span class="knowledge-tag ok mid">在用</span>` : isAdmin(app) && html`<button class="btn sm mid" disabled=${isDoing(state, `version ${id}`)} onClick=${() => acts.goBack(id)}>回到这一版</button>`}
      </div>`))}<//></div>`
}
