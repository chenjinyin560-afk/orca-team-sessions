/**
 * What this person changes on a defect besides its status and its text: how severe it is, how soon it is wanted, and who
 * repairs it. As with a status, Feishu is asked first how it is now and what it can be; right before it is written it is
 * looked at once more, and when Feishu says no, whoever's turn it is can do it.
 */
import type { Changeable, Changed, Choices, DefectRef, InFeishu } from './protocol'
import { named, stateOf, whichOne } from './read'
import { personFrom, type Field, type Form } from './space'
import { ask, ToolError, write } from './tool'
import { inFile, lastWho } from './write'

const CALLED: Record<Changeable, string> = { severity: '严重程度', priority: '优先级', fixer: '经办人' }
type OneOf = { id: string; name: string }

function fieldOf(form: Form, what: Exclude<Changeable, 'fixer'>): Field {
  const field = form[what]
  if (!field) throw new ToolError('refused', `这个空间的缺陷没有“${CALLED[what]}”这一栏`)
  return field
}
function fixerOf(form: Form) {
  if (!form.fixer) throw new ToolError('refused', '这个空间的缺陷没有经办人这个角色')
  return form.fixer
}

type FieldValue = { key: string; value: any }
/** What was chosen in a field: Feishu gives it with its id, and what it is called. */
const chosenIn = (value: any): OneOf[] => [value ?? []].flat().flatMap((one: any) => {
  const id = typeof one === 'string' ? one : one?.value ?? one?.option_id ?? one?.key ?? one?.id
  return id === undefined || id === null ? [] : [{ id: String(id), name: String(one.label ?? one.name ?? '') }]
})

/** How it is now, as Feishu says it this moment. */
function nowOf(form: Form, ref: DefectRef, what: Changeable): Promise<OneOf[]> {
  if (what === 'fixer') {
    const role = fixerOf(form)
    return ask(['workitem', 'get'], whichOne(ref), ({ work_item_attribute: about }) => (
      about.role_members.filter(({ key, name }: { key?: string; name: string }) => (key ? key.endsWith(role.id) : name === role.name))
        .flatMap(({ members }: { members?: object[] | null }) => (members ?? []).map(personFrom)).map(({ key, name }: InFeishu) => ({ id: key, name }))
    ))
  }
  const field = fieldOf(form, what)
  return ask(['workitem', 'get'], { ...whichOne(ref), fields: field.key }, ({ work_item_fields: fields }) => (
    // Whichever way it is written, it is one of those that the space has.
    chosenIn(fields.find(({ key }: FieldValue) => key === field.key)?.value).map((one) => field.options.find(({ id, name }) => id === one.id || name === one.name) ?? one)
  ))
}

export async function choicesOf(form: Form, ref: DefectRef, what: Changeable): Promise<Choices> {
  const now = await nowOf(form, ref, what)
  if (what === 'fixer') return { what, name: form.fixer!.name, now, options: [], isPerson: true }
  const { name, options } = fieldOf(form, what)
  return { what, name, now, options, isPerson: false }
}

const isSame = (one: string[], other: string[]) => one.length === other.length && one.every((id) => other.includes(id))
const inWords = (those: OneOf[]) => those.map(({ name, id }) => name || id).join('、') || '没有填'

/** `to`: who, or what, it is to be afterwards, and nobody and nothing else. */
export async function changeTo(form: Form, ref: DefectRef, { what, from, to }: { what: Changeable; from: string[]; to: string[] }): Promise<Changed> {
  const before = await nowOf(form, ref, what)
  const ids = before.map(({ id }) => id)
  if (isSame(ids, to)) return { outcome: 'changed', now: inWords(before), waits: (await stateOf(ref)).waits }
  if (!isSame(ids, from)) {
    const role = what === 'fixer' ? fixerOf(form).id : null
    const who = await lastWho(ref, (event) => (role ? event.kind === 'people' && event.role.endsWith(role) : event.kind === 'field' && event.key === fieldOf(form, what as 'severity').key))
    return { outcome: 'raced', ...who, now: inWords(before) }
  }
  const failure = await write(['workitem', 'update'], { ...inFile(ref), ...changing(form, what, ids, to) }).then(() => null, (error: ToolError) => error)
  // What stands there now says whether it was done, also when nothing was heard of it.
  const [after, { waits }] = await Promise.all([nowOf(form, ref, what).catch(() => null), stateOf(ref).catch(() => ({ waits: [] as InFeishu[] }))])
  if (after ? isSame(after.map(({ id }) => id), to) : !failure) return { outcome: 'changed', now: inWords(after ?? await asWords(form, what, to)), waits }
  if (failure && failure.code !== 'refused') throw failure
  return { outcome: 'refused', why: failure?.message ?? '飞书没有报错，但是没有变', waits }
}

function changing(form: Form, what: Changeable, before: string[], to: string[]): object {
  if (what !== 'fixer') return { fields: [{ field_key: fieldOf(form, what).key, field_value: to[0] ?? '' }] }
  const operate = (op: 'add' | 'remove', people: string[]) => (people.length > 0 ? [{ op, role_key: fixerOf(form).id, user_keys: people }] : [])
  // First whoever is new: some spaces do not let a role be empty.
  return { role_operate: [...operate('add', to.filter((id) => !before.includes(id))), ...operate('remove', before.filter((id) => !to.includes(id)))] }
}

async function asWords(form: Form, what: Changeable, ids: string[]): Promise<OneOf[]> {
  if (what !== 'fixer') return ids.map((id) => ({ id, name: fieldOf(form, what).options.find((one) => one.id === id)?.name ?? '' }))
  const people = await named(ids).catch(() => new Map<string, InFeishu>())
  return ids.map((id) => ({ id, name: people.get(id)?.name ?? '' }))
}
