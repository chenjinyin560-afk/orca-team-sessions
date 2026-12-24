/** What became of one of the team, version by version: what was different, who brought it and who published it. An administrator can go back to one. */
import type { FileChange, Version } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import { ago } from '../logic/time'
import { Reading } from '../parts/reading'
import type { Own } from '../shell/page'
import { unread } from '../store'
import type { SkillsActs } from './acts'
import { Changes } from './files'
import { isAdminIn, isServer, type Shared, type SkillsState } from './state'

type Mine = Own<SkillsState, SkillsActs>

/** So many are there at once; most only want to know of the last. */
const FIRST = 3

export function EachVersion({ app, own, shared }: { app: App; own: Mine; shared: Shared }) {
  const { state, acts } = own
  const { id, version } = shared
  const [isAll, setAll] = useState(false)
  useEffect(() => { void acts.readVersions(id) }, [id, version])
  return html`
    <div class="sec">每一版</div>${shared.whyNotBack && isAdminIn(state) && html`<div class="small muted inset">${shared.whyNotBack}。</div>`}
    <${Reading} read=${state.versions[id] ?? unread()} what="每一版" retry=${() => acts.readVersions(id)}>${(all: Version[]) => html`
      ${(isAll ? all : all.slice(0, FIRST)).map((one, nth) => html`<${OneVersion} key=${one.version} app=${app} own=${own} shared=${shared} one=${one} before=${all[nth + 1]} isFirst=${nth === 0} />`)}
      ${!isAll && all.length > FIRST && html`<button class="link small inset" onClick=${() => setAll(true)}>更早的 ${all.length - FIRST} 版</button>`}`}<//>`
}

/** `says`: how often it was used and what came of it, where whoever writes it counts that. */
function OneVersion({ app, own: { state, acts }, shared, one, before, isFirst }: { app: App; own: Mine; shared: Shared; one: Version; before?: Version; isFirst: boolean }) {
  const [changes, setChanges] = useState<FileChange[] | string | null>(null)
  const isNow = one.version === shared.version
  const doing = state.doing[`${shared.id} ${one.version}`]
  const look = async () => {
    if (changes !== null) return setChanges(null)
    const answer = await acts.ask('skills.versionChanges', { id: shared.id, version: one.version })
    setChanges(answer.ok ? answer.value : answer.text)
  }
  const who = [one.by && one.by !== one.publisher && `${one.by} 提的`, one.publisher ? `${one.publisher} 发布` : '随团队服务器来的'].filter(Boolean).join('，')
  return html`
    <div class=${`item plain ${isFirst ? 'first' : ''}`}>
      <div class="col grow">
        <div class="tiny muted">第 ${one.version} 版 · ${ago(one.at, app.state.now)} · ${who}</div>
        <div class="anywhere">${one.note || (one.version === 1 ? '第一次发布' : '没有写改了什么')}</div>
        ${one.says && html`<div class="small muted">${one.says}</div>`}
        ${one.line && html`<div class="code mt4">${one.line}</div>`}
        ${!isServer(shared) && before && html`<div><button class="link small" aria-expanded=${changes !== null} onClick=${() => void look()}>${changes === null ? '差在哪' : '收起'}</button></div>`}
        ${typeof changes === 'string' ? html`<div class="small dangerfg" role="alert">${changes}</div>` : changes && html`<${Changes} changes=${changes} />`}
      </div>
      ${isNow ? html`<span class="skills-tag ok mid">在用</span>` : isAdminIn(state) && !shared.whyNotBack && html`<button class="btn sm mid" disabled=${Boolean(doing)} onClick=${() => void acts.goBack(shared, one.version)}>${doing ?? '退回这一版'}</button>`}
    </div>`
}
