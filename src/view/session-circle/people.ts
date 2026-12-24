/** Who came by a session of one's own, and whom it is shared with: each can be asked something, or be let write, right here. */
import type { Role, Visit } from '../../protocol'
import type { App } from '../acts'
import { html, useState } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import { ago, inFull } from '../logic/time'
import { Avatar } from '../parts/avatar'

const DID: Record<Visit['kind'], string> = { view: '看过', message: '发过话', takeover: '复制过' }
type Known = { id: string; name: string; role: Role | null; last: Visit | null }

/** Those it was shared with by name first, as the owner chose them; then whoever else came. Someone who has left the team cannot be asked. */
function knownOf({ state }: App, { grants = [], visits = [], visibility, role }: Rec): Known[] {
  const people = state.people.filter(({ id }) => id !== state.status.value?.me?.id)
  const roleOf = (id: string): Role | null => grants.find(({ userId }) => userId === id)?.role ?? (visibility === 'team' ? role ?? 'view' : null)
  const lastOf = (name: string) => visits.filter((visit) => visit.name === name).toSorted((one, other) => other.at - one.at)[0] ?? null
  return people.map(({ id, name }) => ({ id, name, role: roleOf(id), last: lastOf(name) }))
    .filter(({ id, last }) => last || grants.some(({ userId }) => userId === id))
    .toSorted((one, other) => Number(grants.some(({ userId }) => userId === other.id)) - Number(grants.some(({ userId }) => userId === one.id)) || (other.last?.at ?? 0) - (one.last?.at ?? 0))
}

export function PeopleOf({ app, rec }: { app: App; rec: Rec }) {
  const { state, acts } = app
  const [isOpen, setOpen] = useState(false)
  const known = knownOf(app, rec)
  const { id } = rec
  if (!id || known.length === 0) return html`<div class="small muted">还没有同事打开过它。</div>`
  const came = known.filter(({ last }) => last).length
  const isBusy = (person: Known) => state.circle.doing.some((what) => what.endsWith(`${id} ${person.id}`))
  const again = () => void acts.readAccess(rec.key)
  return html`
    <button class="fold" aria-expanded=${isOpen} onClick=${() => setOpen(!isOpen)}>${isOpen ? '▾' : '▸'} ${came > 0 ? `${came} 位同事来过` : '还没有人看过'}${came < known.length ? `，${known.length - came} 位还没看` : ''}</button>
    ${isOpen && known.map((person) => {
      const { name, role, last } = person
      return html`
        <div key=${person.id} class="item tight plain">
          <${Avatar} id=${person.id} name=${name} size=${22} />
          <div class="col grow">
            <div class="cut">${name}</div>
            <div class="tiny muted" title=${last ? inFull(last.at) : undefined}>${last ? `${DID[last.kind]}，${ago(last.at, state.now)}` : '还没看'}${role === 'edit' ? ' · 能发话' : role === 'view' ? ' · 只能看' : ' · 现在看不到了'}</div>
          </div>
          ${!last && role && html`<button class="btn sm" disabled=${isBusy(person)} onClick=${() => acts.tellAgain(id, person)}>再提醒</button>`}
          ${last && html`<button class="btn sm" onClick=${() => acts.openCircle({ kind: 'write', to: { id: person.id, name }, ...(role && { sessionId: id, title: rec.title }) })}>问他一句</button>`}
          ${role === 'view' && html`<button class="btn sm" disabled=${isBusy(person)} onClick=${() => acts.setRole(id, person, 'edit', again)}>让他能发话</button>`}
          ${role === 'edit' && rec.role !== 'edit' && html`<button class="btn sm ghost" disabled=${isBusy(person)} onClick=${() => acts.setRole(id, person, 'view', again)}>改成只能看</button>`}
        </div>`
    })}`
}
