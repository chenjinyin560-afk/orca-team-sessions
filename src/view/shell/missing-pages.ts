/**
 * Why pages of the panel are not there on this server: it is from before them, or whoever runs it has turned them off. Two
 * things, and what helps is not the same. Nothing is said until the server has said what it can do.
 */
import type { App } from '../acts'
import { html, useState } from '../lib/preact-htm.mjs'
import { copy } from '../parts/code'
import { canChange } from '../settings/state'
import type { State } from '../store'
import type { Started } from './page'

type Named = Pick<Started, 'name' | 'block'>
/** `old`: this server came before them. `off`: turned off there. */
export type Missing = { old: Named[]; off: Named[] }

export function missingIn(pages: Named[], { status }: Pick<State, 'status'>): Missing {
  const { blocks, off = [] } = status.value ?? {}
  const missing = blocks ? pages.filter(({ block }) => !blocks.includes(block)) : []
  return { old: missing.filter(({ block }) => !off.includes(block)), off: missing.filter(({ block }) => off.includes(block)) }
}

const namesOf = (pages: Named[]) => pages.map(({ name }) => name).join('、')
const isOld = (old: Named[]) => `团队服务器是旧版，${namesOf(old)}要等它更新才有。`
/** As in docs/使用指南-管理员.md, 更新和退回旧版. */
const UPDATE = `cd orca-team-sessions && git pull
docker build -t team-sessions .
docker stop team-sessions && docker rm team-sessions`
const turnOn = (off: Named[]) => off.map(({ block }) => `docker exec team-sessions node server/switch.mjs on ${block}`).join('\n')

/** On top of the settings: for an administrator with what is to be done on the server. What they can turn on again right there, is not told once more. */
export function MissingPages({ app }: { app: App }) {
  const { state, acts } = app
  const { old, off } = missingIn(acts.pages, state)
  const isAdmin = Boolean(state.status.value?.me?.isAdmin)
  return html`
    ${old.length > 0 && html`
      <div class="note plain mt8" role="note"><b>${isOld(old)}</b>${isAdmin
        ? html`<${OnServer} name="怎么更新" words=${UPDATE} app=${app}>先备份一份服务器的数据。然后在服务器上，到放着 orca-team-sessions 的那个文件夹里运行这几条，最后再运行一次原来那条 docker run。数据在 team-sessions 这个卷里，不会丢。不用 Docker 的，拿到新代码以后重新启动它就行。服务器更新完，当天让大家把插件也更新到最新。<//>`
        : '请管理员更新。'}</div>`}
    ${off.length > 0 && !(isAdmin && canChange(state)) && html`
      <div class="note plain mt8" role="note"><b>管理员关掉了${namesOf(off)}。</b>${isAdmin && html`<${OnServer} name="怎么打开" words=${turnOn(off)} app=${app}>在服务器上运行，马上就有，以前的都还在。<//>`}</div>`}`
}

function OnServer({ app: { acts }, name, words, children }: { app: App; name: string; words: string; children?: unknown }) {
  const [isOpen, setOpen] = useState(false)
  return html`
    <button class="link" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${name}</button>
    ${isOpen && html`
      <div class="mt4">${children}</div>
      <pre class="code whole mt4">${words}</pre>
      <div class="mt4"><button class="btn sm" onClick=${() => acts.copied(copy(words))}>复制命令</button></div>`}`
}

/** For whoever is new, and looks for what others have told them of: once, with the first things to do. */
export function StillMissing({ app: { state, acts } }: { app: App }) {
  const { old } = missingIn(acts.pages, state)
  if (old.length === 0) return null
  return html`<div class="small muted mt8">${isOld(old)}${state.status.value?.me?.isAdmin ? html`<button class="link" onClick=${acts.openSettings}>怎么更新</button>` : '请管理员更新。'}</div>`
}
