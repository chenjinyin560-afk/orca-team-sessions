/** What became of one of the team, version by version: what was different, who brought it and who published it. An administrator can go back to one. */
import type { FileChange, Version } from '../../skills/protocol'
import type { App } from '../acts'
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import { ago } from '../logic/time'
import type { Own } from '../shell/page'
import { Further } from '../ui/list'
import { Problem } from '../ui/states'
import type { SkillsActs } from './acts'
import { Changes } from './files'
import { Part, Read1 } from './one'
import { isAdminIn, isServer, type Shared, type SkillsState } from './state'

type Mine = Own<SkillsState, SkillsActs>

/** So many are there at once; most only want to know of the last. */
const FIRST = 5

export function EachVersion({ app, own, shared }: { app: App; own: Mine; shared: Shared }) {
  const { state, acts } = own
  const { id, version } = shared
  const [isAll, setAll] = useState(false)
  useEffect(() => { void acts.readVersions(id) }, [id, version])
  return html`
    <${Part} title="版本历史">
      ${shared.whyNotBack && isAdminIn(state) && html`<div class="small muted">${shared.whyNotBack}。</div>`}
      <${Read1} read=${state.versions[id]} what="每一版" retry=${() => acts.readVersions(id)}>${(all: Version[]) => html`
        ${(isAll ? all : all.slice(0, FIRST)).map((one, nth) => html`<${OneVersion} key=${one.version} app=${app} own=${own} shared=${shared} one=${one} before=${all[nth + 1]} />`)}
        ${!isAll && all.length > FIRST && html`<${Further} count=${all.length - FIRST} onPress=${() => setAll(true)} />`}`}<//>
    <//>`
}

/** `says`: how often it was used and what came of it, where whoever writes it counts that. */
function OneVersion({ app, own: { state, acts }, shared, one, before }: { app: App; own: Mine; shared: Shared; one: Version; before?: Version }) {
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
    <div class="skills-version">
      <span class="skills-nth">第 ${one.version} 版</span>
      <div class="grow">
        <div class="anywhere">${one.note || (one.version === 1 ? '第一次发布' : '没有写改了什么')}</div>
        <div class="tiny muted">${ago(one.at, app.state.now)} · ${who}${one.says && ` · ${one.says}`}${!isServer(shared) && before && html` · <button class="link inline" aria-expanded=${changes !== null} onClick=${() => void look()}>${changes === null ? '差在哪' : '收起'}</button>`}</div>
        ${one.line && html`<div class="skills-words">${one.line}</div>`}
        ${typeof changes === 'string' ? html`<${Problem} what="没读到差在哪" why=${changes} />` : changes && html`<${Changes} changes=${changes} />`}
      </div>
      ${isNow ? html`<span class="tiny muted">团队现在的</span>` : isAdminIn(state) && !shared.whyNotBack && html`<button class="btn sm ghost" disabled=${Boolean(doing)} onClick=${() => void acts.goBack(shared, one.version)}>${doing ?? '退回这一版'}</button>`}
    </div>`
}
