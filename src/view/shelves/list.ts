/** This person's own groups as the team's list draws them: over all the others, and what is in one is not listed again below. */
import type { App } from '../acts'
import { html, useLayoutEffect, useRef } from '../lib/preact-htm.mjs'
import { groupTeam, RUNNING, WAITING } from '../logic/groups'
import type { Rec, Records } from '../logic/records'
import { isRunning } from '../logic/states'
import { menuOn } from '../menus/asking'
import type { TeamList } from '../store'
import { Group } from '../ui/list'

export type Shelved = { id: string; name: string; keys: string[] }

/** Who waits for a person first in each, then what runs, then the rest by when it was used. Those with nothing in them are left out where the list is narrowed down. */
export function shelvesOf({ shelves, shelved, active, listed, narrowed }: TeamList, records: Records, now: number): Shelved[] {
  if (!shelves) return []
  const all = [...new Set([...shelved, ...active, ...listed])].map((key) => records[key]).filter(Boolean)
  const isNarrowed = Object.keys(narrowed).length > 0
  return shelves.map(({ id, name }) => {
    const own = all.filter(({ shelf }) => shelf === id).toSorted((a, b) => b.updatedAt - a.updatedAt)
    return { id, name, keys: groupTeam(own, own, now).flatMap(({ keys }) => keys) }
  }).filter(({ keys }) => keys.length > 0 || !isNarrowed)
}

/** The head of one. `recs`: what is in it; folded away, it says how many of them wait or run. */
export function ShelfHead({ app, id, name, recs, looks }: { app: App; id: string; name: string; recs: Rec[]; looks: string }) {
  const { state: { foldedShelves, shelfField, menu }, acts } = app
  if (shelfField?.kind === 'shelf' && shelfField.id === id) return html`<${ShelfNaming} app=${app} />`
  const isFolded = foldedShelves.includes(id)
  const counts = [[WAITING, recs.filter(({ state }) => state === 'waiting').length], [RUNNING, recs.filter(({ state }) => isRunning(state)).length]] as const
  const note = isFolded && counts.filter(([, count]) => count > 0).map(([how, count]) => `${count} 个${how}`).join(' · ')
  return html`<${Group} title=${name} note=${note} count=${recs.length} isFolded=${isFolded} onToggle=${() => acts.foldShelf(id)} menu=${menuOn({ kind: 'shelf', id }, menu)} looks=${`shelf-head ${looks}`} more=${{ 'data-shelf': id }} />`
}

/** In the place of a head: of one that gets another name, or of a new one. */
export const ShelfNaming = ({ app }: { app: App }) => html`<div class="u-group"><${ShelfField} app=${app} label="分组名字" hint="给分组起个名字" most=${40} /></div>`

/** Enter saves, and so does going on to something else; Escape leaves it as it was. What is typed is for nothing else: no key goes on to the list. */
export function ShelfField({ app: { state: { shelfField: field }, acts }, label, hint, most }: { app: App; label: string; hint: string; most: number }) {
  const box = useRef<HTMLInputElement | null>(null)
  useLayoutEffect(() => { box.current?.select() }, [])
  const isSaving = Boolean(field?.isSaving)
  useLayoutEffect(() => {
    if (!isSaving) box.current?.focus()
  }, [isSaving])
  if (!field) return null
  const onKey = (event: KeyboardEvent) => {
    event.stopPropagation()
    if (event.isComposing) return
    if (event.key === 'Enter') acts.saveShelfField()
    if (event.key === 'Escape') acts.openShelfField(null)
  }
  return html`<input class="input shelf-field" ref=${box} maxlength=${most} aria-label=${label} placeholder=${hint} value=${field.words} readonly=${isSaving} onKeyDown=${onKey} onBlur=${() => acts.saveShelfField(true)}
    onClick=${(event: Event) => event.stopPropagation()} onInput=${(event: Event) => acts.typeShelfField((event.target as HTMLInputElement).value)} />`
}
