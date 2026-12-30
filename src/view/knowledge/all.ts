/** 全部: all that agents find, under heads that say what it is about. */
import type { Entry, KnowledgePage } from '../../knowledge/protocol'
import { html } from '../lib/preact-htm.mjs'
import { Reading } from '../parts/reading'
import { keyOfBeside } from '../shell/page'
import { Group, Row } from '../ui/list'
import { Nothing } from '../ui/states'
import { besideEntry } from './acts'
import { isAdmin, LastDone, type Given } from './parts'
import { nameOfRepository, whyNoNight } from './words'

const matches = ({ id, when, do: act, good }: Entry, group: string, words: string) => words.split(/\s+/).every((word) => `#${id} ${group} ${when} ${act} ${good}`.toLowerCase().includes(word))

export function AllEntries({ app, own }: Given) {
  const { state, acts } = own
  return html`<${LastDone} app=${app} own=${own} half="all" inList /><${Reading} read=${state.page} what="团队知识" retry=${acts.readPage}>${(page: KnowledgePage) => html`<${Groups} app=${app} own=${own} page=${page} />`}<//>`
}

function Groups({ app, own: { state, acts }, page }: Given & { page: KnowledgePage }) {
  const words = state.find.trim().toLowerCase()
  const known = new Map(page.entries.map((entry) => [entry.id, entry]))
  const groups = page.groups.map(({ ids, ...group }) => ({ ...group, entries: ids.flatMap((id) => known.get(id) ?? []).filter((entry) => !words || matches(entry, group.name, words)) })).filter(({ entries }) => entries.length > 0)
  const open = app.state.beside.at(-1)
  if (page.entries.length === 0) return html`<${NoneYet} app=${app} acts=${acts} page=${page} />`
  if (groups.length === 0) return html`<${Nothing} title=${`没有找到“${state.find.trim()}”`} act=${html`<button class="btn sm" onClick=${() => acts.find('')}>清掉搜索</button>`}>换个说法试试。<//>`
  return groups.map(({ name, repository, entries }) => html`
    <${Group} key=${`${repository} ${name}`} title=${name} note=${repository && nameOfRepository(repository)} whole=${repository ? `${name} · ${repository}` : name} count=${entries.length} />
    ${entries.map(({ id, when, do: act }) => {
      const key = keyOfBeside(besideEntry(id))
      return html`<${Row} key=${id} id=${key} isOn=${open !== undefined && keyOfBeside(open) === key} title=${when} sub=${act} open=${() => acts.openEntry(id)} />`
    })}`)
}

/** Before the first night, or where there will be none. */
function NoneYet({ app, acts, page }: { app: Given['app']; acts: Given['own']['acts']; page: KnowledgePage }) {
  const why = whyNoNight(page.night)
  const waits = page.proposals.length
  const act = !isAdmin(app) ? null : waits > 0 ? html`<button class="btn sm pri" onClick=${() => acts.showPage('todo')}>看差别</button>` : why && html`<button class="btn sm pri" onClick=${() => acts.showPage('night')}>${page.night.agent ? '去看看' : '去接上 AI'}</button>`
  return html`<${Nothing} title="还没有团队知识" act=${act}>${waits > 0 ? `整理出 ${waits} 处，管理员发布以后就在这里。` : why || '团队服务器每晚整理一次，管理员发布以后会出现在这里。'}<//>`
}
