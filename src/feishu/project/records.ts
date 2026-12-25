/**
 * What was changed on a defect, from the records that Feishu Project keeps of it. They tell of one change up to three
 * times, and half of them are of programs that filled something in: here each is once, and only what somebody did, or what
 * its status became, whoever did that. They say nothing of comments.
 */
import type { DefectRef, History, HistoryLine } from './protocol'
import { named, whichOne } from './read'
import type { Form } from './space'
import { ask } from './tool'

/** `by`: a key; null where a rule of the space did it. */
export type Event = { at: number; by: string | null } & (
  | { kind: 'made' }
  | { kind: 'state'; from: string; to: string }
  | { kind: 'people'; role: string; added: string[]; gone: string[] }
  | { kind: 'field'; key: string; to: string[] }
)

type Said = {
  op_record_module: string; operation_time: number; operation_type: string; operator: string; operator_type: string
  record_contents: { object: { object_type: string; object_value: string } | null; object_property: string | null; old?: string[] | null; new?: string[] | null; add?: string[] | null; delete?: string[] | null }[] | null
}
type Page = { op_records: Said[] | null; has_more?: boolean; start_from?: string }
/** Of a defect with a long life, the last ones are missing rather than that somebody waits for minutes. */
const PAGES = 6

/** All that happened to a defect in that time, the oldest first. One command takes one defect: its help speaks of 50, and Feishu refuses that. */
export const eventsOf = async (ref: DefectRef, since = 0): Promise<Event[]> => (await recordsOf(ref, since)).events

async function recordsOf(ref: DefectRef, since: number): Promise<{ events: Event[]; more: boolean }> {
  // With a beginning there has to be an end, too; the clock of this computer may be behind.
  const time = since ? { start: since, end: Date.now() + 3_600_000 } : {}
  const all: Said[] = []
  let from: string | undefined
  let isMore = false
  for (let page = 0; page < PAGES; page++) {
    const { op_records: records, has_more: more, start_from: next }: Page = await ask(['workitem', 'list-op-records'], { ...whichOne(ref), ...time, 'start-from': from }, (answer: Page) => answer)
    all.push(...records ?? [])
    isMore = Boolean(more && next)
    if (!isMore) break
    from = next
  }
  return { events: all.flatMap(eventsIn).sort((a, b) => a.at - b.at), more: isMore }
}

const isPerson = (value: string) => /^\d{12,}$/.test(value)

function eventsIn({ op_record_module: module, operation_time: at, operation_type: how, operator, operator_type: type, record_contents: contents }: Said): Event[] {
  const by = type === 'user' ? operator : null
  if (module === 'work_item_mod' && how === 'create') return [{ kind: 'made', at, by }]
  return (contents ?? []).flatMap(({ object, object_property: property, ...lists }): Event[] => {
    const [old, now, add, gone] = [lists.old ?? [], lists.new ?? [], lists.add ?? [], lists.delete ?? []]
    if (property === 'workitem_status') return module === 'work_item_mod' && now[0] ? [{ kind: 'state', at, by, from: old[0] ?? '', to: now[0] }] : []
    if (by === null || !object) return []
    if (module === 'role_and_user_mod') {
      const added = [...add, ...now.filter((one) => !old.includes(one))].filter(isPerson)
      const left = [...gone, ...old.filter((one) => !now.includes(one))].filter(isPerson)
      return added.length + left.length > 0 ? [{ kind: 'people', at, by, role: object.object_value, added, gone: left }] : []
    }
    return module === 'field_mod' && object.object_type === 'field' ? [{ kind: 'field', at, by, key: object.object_value, to: now }] : []
  })
}

/** What the space calls a status that the records have by its key. */
export const stateName = ({ states }: Form, key: string): string => states.find(({ id }) => id === key)?.name ?? key

/** For reading, the newest first. */
export async function historyOf(form: Form, ref: DefectRef): Promise<History> {
  const { events, more } = await recordsOf(ref, 0)
  const people = await named(events.flatMap((event) => [...(event.by ? [event.by] : []), ...(event.kind === 'people' ? [...event.added, ...event.gone] : [])]))
  const nameOf = (key: string) => people.get(key)?.name ?? key
  const lines = events.map((event): HistoryLine => ({ at: event.at, by: event.by ? people.get(event.by) ?? null : null, text: inWords(form, event, nameOf) })).reverse()
  return { lines, more }
}

function inWords(form: Form, event: Event, nameOf: (key: string) => string): string {
  if (event.kind === 'made') return '新建'
  if (event.kind === 'state') return `${stateName(form, event.from)} → ${stateName(form, event.to)}`
  if (event.kind === 'people') {
    const role = form.roles.find(({ id }) => event.role.endsWith(id))?.name ?? '成员'
    const [added, gone] = [event.added, event.gone].map((keys) => keys.map(nameOf).join('、'))
    return [added && `${role}加上了 ${added}`, gone && `${role}去掉了 ${gone}`].filter(Boolean).join('，')
  }
  if (event.key === form.note?.key) return '改了备注'
  if (event.key === 'name') return '改了标题'
  const field = form.fields.find(({ key }) => key === event.key)
  const chosen = event.to.map((value) => field?.options.find(({ id }) => id === value)?.name).filter(Boolean).join('、')
  return chosen ? `把“${field!.name}”改成了 ${chosen}` : `改了“${field?.name ?? '一栏'}”`
}
