/**
 * What a space of Feishu Project is made of: which of its kinds are iterations and defects, and what their fields and
 * roles are. Each space makes most of that up for itself, so it is asked, and found by what it is called; what a space
 * does not have is left out of what the panel shows. In a query only keys are used that Feishu has just given, never a
 * name or a word that somebody typed: nothing has to be escaped.
 */
import type { InFeishu, Space } from './protocol'
import { ask, ToolError } from './tool'

export type Option = { id: string; name: string }
export type Field = { key: string; name: string; type: string; options: Option[] }
type RoleOf = { id: string; name: string }
/** `word`: what stands for it in links. */
type Kind = { key: string; word: string }

export type Form = {
  space: Space; iteration: Kind; defect: Kind
  /** By which a defect says its iteration. */
  within: Field
  severity?: Field; priority?: Field; sentBack?: Field
  /** What a defect is about: in some spaces that is 备注, and 描述 is empty. */
  note?: Field
  files: Field[]
  /** In the order of the space. */
  states: Option[]
  fields: Field[]; roles: RoleOf[]
  fixer?: RoleOf; tester?: RoleOf
  /** On an iteration: how many defects it has, where the space counts that. */
  total?: Field
}

/** What a space is made of changes when somebody sets it up anew, which is seldom. */
const KEPT_FOR = 3_600_000
const forms = new Map<string, { at: number; form: Promise<Form> }>()

export function formOf(space: Space): Promise<Form> {
  const known = forms.get(space.key)
  if (known && Date.now() - known.at < KEPT_FOR) return known.form
  const form = readForm(space)
  forms.set(space.key, { at: Date.now(), form })
  form.catch(() => forms.delete(space.key))
  return form
}

/** What was read with a login that is no longer there is not for whoever signs in next. */
export const forgetForms = (): void => forms.clear()

async function readForm(space: Space): Promise<Form> {
  const at = { 'project-key': space.key }
  const kinds = await ask(['workitem', 'meta-types'], at, ({ list }) => (list ?? []).filter((kind: { is_disable: number }) => kind.is_disable !== 1).map((kind: { name: string; type_key: string; api_name: string }) => (
    { name: kind.name, key: kind.type_key, word: kind.api_name || kind.type_key }
  ))) as (Kind & { name: string })[]
  const iteration = kinds.find(({ word }) => word === 'sprint') ?? kinds.find(({ name }) => /迭代|sprint/i.test(name))
  const defect = kinds.find(({ name }) => name === '缺陷') ?? kinds.find(({ word }) => word === 'issue') ?? kinds.find(({ name }) => /缺陷|bug/i.test(name))
  if (!iteration || !defect) throw new ToolError('refused', `「${space.name}」里没有${iteration ? '缺陷' : '迭代'}`)
  const [fields, inIteration, roles] = await Promise.all([fieldsOf(space, defect), fieldsOf(space, iteration), rolesOf(space, defect)])
  // The last one: what the system has itself comes first, and stays empty where a space has made one of its own.
  const called = (names: RegExp, types = /./) => fields.findLast(({ name, type }) => names.test(name) && types.test(type))
  const within = called(/^关联迭代$/) ?? called(/迭代|sprint/i, /^workitem_related/)
  if (!within) throw new ToolError('refused', `「${space.name}」里的缺陷不分迭代`)
  return {
    space, iteration, defect, within, fields, roles,
    severity: called(/^严重(程度|级别|等级)$/, /select|radio/), priority: called(/^优先级/, /select|radio/), sentBack: called(/(reopen|重新打开|退回|打回).*(次|数)/i),
    note: called(/^备注$/, /text/) ?? fields.find(({ key }) => key === 'description'),
    files: fields.filter(({ type }) => type === 'multi-file' || type === 'file'),
    states: fields.find(({ key }) => key === 'work_item_status')?.options ?? [],
    fixer: roles.find(({ name }) => /修复|解决|经办|开发/.test(name)), tester: roles.find(({ name }) => /验证|测试/.test(name)),
    total: inIteration.find(({ name, type }) => name === '缺陷数' && type === 'number')
  }
}

type FieldSaid = { field_key: string; field_name: string; field_type: string; option?: { option_id: string; option_name: string }[] | null }

async function fieldsOf(space: Space, kind: Kind): Promise<Field[]> {
  const page = (number: number) => ask(['workitem', 'meta-fields'], { 'project-key': space.key, 'work-item-type': kind.key, 'page-num': number }, ({ list, pagination }) => ({
    fields: (list ?? []).map(({ field_key: key, field_name: name, field_type: type, option }: FieldSaid): Field => ({ key, name, type, options: (option ?? []).map((one) => ({ id: one.option_id, name: one.option_name })) })) as Field[],
    more: Boolean(pagination?.has_more)
  }))
  const all: Field[] = []
  for (let number = 1; number <= 10; number++) {
    const { fields, more } = await page(number)
    all.push(...fields)
    if (!more) break
  }
  return all
}

const rolesOf = (space: Space, kind: Kind): Promise<RoleOf[]> => ask(['workitem', 'meta-roles'], { 'project-key': space.key, 'work-item-type': kind.key }, ({ list }) => (
  (list ?? []).map(({ role_id: id, role_name: name }: { role_id: string; role_name: string }) => ({ id, name }))
))

/** What a role is called in a query, and in its answer. */
export const roleField = ({ space, defect }: Form, { id }: RoleOf): string => `__role_${space.key}_${defect.key}_${id}`

/** Whether a defect that has this status was sent back to whoever repairs it: every space names that itself. */
export const isBack = (state: string): boolean => /re-?open|重新打开|重开|退回|打回|再次打开/i.test(state)

type SpaceSaid = { name: string; project_key: string; simple_name: string }
const spaceFrom = ({ name, project_key: key, simple_name: simple }: SpaceSaid): Space => ({ key, name, simple: simple || key })

/** Those that this person was in lately, the last one first. Feishu does not say which others there are. */
export const recentSpaces = (): Promise<Space[]> => ask(['project', 'search'], {}, ({ projects }) => (projects ?? []).map(spaceFrom))

/** By its key, by the word for it in links, or by its whole name. */
export async function spaceCalled(name: string): Promise<Space> {
  const found = await ask(['project', 'search'], { 'project-key': name }, ({ projects }) => (projects ?? []).map(spaceFrom) as Space[]).catch((error: ToolError) => {
    if (error.code === 'refused' || error.code === 'no_defect') return []
    throw error
  })
  if (found.length === 0) throw new ToolError('refused', '没找到这个空间，或者你还没有权限')
  return found[0]
}

type PersonSaid = { key?: string; user_key?: string; name?: string; name_cn?: string; name_en?: string }
/** However an answer writes somebody. */
export function personFrom({ key, user_key: userKey, name, name_cn: chinese, name_en: english }: PersonSaid): InFeishu {
  const known = key || userKey
  if (!known) throw new TypeError()
  return { key: known, name: name || chinese || english || known }
}
