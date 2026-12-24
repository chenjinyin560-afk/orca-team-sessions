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

export function History({ app, own, shared }: { app: App; own: Mine; shared: Shared }) {
  const { state, acts } = own
  const { id, version } = shared
  const [isOpen, setOpen] = useState(false)
  useEffect(() => { if (isOpen) void acts.readVersions(id) }, [id, version, isOpen])
  return html`
    <button class="fold mt12" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '▾' : '▸'} 历史，${version} 版</button>
    ${isOpen && html`<${Reading} read=${state.versions[id] ?? unread()} what="历史" retry=${() => acts.readVersions(id)}>${(all: Version[]) => all.map((one, nth) => html`<${OneVersion} key=${one.version} app=${app} own=${own} shared=${shared} one=${one} before=${all[nth + 1]} />`)}<//>`}`
}

function OneVersion({ app, own: { state, acts }, shared, one, before }: { app: App; own: Mine; shared: Shared; one: Version; before?: Version }) {
  const [changes, setChanges] = useState<FileChange[] | string | null>(null)
  const isNow = one.version === shared.version
  const look = async () => {
    if (changes !== null) return setChanges(null)
    const answer = await acts.ask('skills.versionChanges', { id: shared.id, version: one.version })
    setChanges(answer.ok ? answer.value : answer.text)
  }
  const who = [one.by && one.by !== one.publisher && `${one.by} 提的`, one.publisher ? `${one.publisher} 发布的` : '随团队服务器来的'].filter(Boolean).join('，')
  return html`
    <div class="skills-doubt">
      <div class="row gap6"><div class="col grow">
        <span>第 ${one.version} 版${isNow ? '，现在用的' : ''}</span>
        ${one.note && html`<span class="small anywhere">${one.note}</span>`}
        <span class="tiny muted">${who} · ${ago(one.at, app.state.now)}${one.says && ` · ${one.says}`}</span></div>
        ${!isServer(shared) && before && html`<button class="btn sm ghost" aria-expanded=${changes !== null} onClick=${() => void look()}>${changes === null ? '改了什么' : '收起'}</button>`}
        ${!isNow && isAdminIn(state) && html`<button class="btn sm" onClick=${() => app.acts.openPageDialog('skills', 'goBack', { id: shared.id, version: one.version })}>退回到这一版</button>`}</div>
      ${one.line && html`<div class="code mt4">${one.line}</div>`}
      ${typeof changes === 'string' ? html`<div class="small dangerfg" role="alert">${changes}</div>` : changes && html`<${Changes} changes=${changes} />`}
    </div>`
}
