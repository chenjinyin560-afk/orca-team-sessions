/** Lists of defects and iterations, as Feishu Project answers a query for them: 50 at a time, each with the fields that were asked for. */
import type { InFeishu } from './protocol'
import { isBack, personFrom, roleField, type Form } from './space'
import { ask, ToolError } from './tool'

const PAGE = 50
/** So many of these at most: a list with more is for Feishu itself. */
const PAGES = 12

/** The value of one field, whatever kind it has: `value` has one property, by the name of its kind. */
type Value = { key: string; value: Record<string, any> | null; value_type?: string }
/** One found item. What it does not have filled in is empty. */
export class Found {
  readonly #values: Map<string, Record<string, any>>

  constructor(fields: Value[] | null) {
    this.#values = new Map((fields ?? []).flatMap(({ key, value }) => (value ? [[key, value]] : [])))
  }

  /** Words, or the name of what was chosen. */
  text(key: string | undefined): string {
    const { string_value: words, key_label_value: one, key_label_value_list: many, long_value: long, double_value: number } = this.#value(key)
    return String(words ?? one?.label ?? many?.map(({ label }: { label: string }) => label).join('、') ?? long ?? number ?? '')
  }

  /** The key of what was chosen: of an iteration, its number. */
  id(key: string | undefined): string {
    const { key_label_value: one, key_label_value_list: many } = this.#value(key)
    return String(one?.key ?? many?.[0]?.key ?? '')
  }

  /** The keys of all that were chosen: a defect that is carried on is in several iterations. */
  ids(key: string | undefined): string[] {
    const { key_label_value: one, key_label_value_list: many = [] } = this.#value(key)
    return (one ? [one] : many ?? []).map(({ key: id }: { key: string }) => String(id))
  }

  isTrue(key: string): boolean {
    return this.#value(key).bool_value === true
  }

  number(key: string | undefined): number | null {
    const { long_value: long, double_value: number } = this.#value(key)
    return long ?? number ?? null
  }

  people(key: string | undefined): InFeishu[] {
    const { user_value: one, user_value_list: many } = this.#value(key)
    return [one ?? many ?? []].flat().map(personFrom)
  }

  /** Its times are by the clock of Beijing, which it does not say. */
  time(key: string): number {
    const words = this.text(key)
    return words ? Date.parse(`${words.replace(' ', 'T')}${words.includes(':') ? '' : 'T00:00:00'}+08:00`) || 0 : 0
  }

  #value(key: string | undefined): Record<string, any> {
    return (key && this.#values.get(key)) || {}
  }
}

type Page = { found: Found[]; count: number; session: string }
const pageFrom = ({ data, list, session_id: session }: { data: Record<string, { moql_field_list: Value[] | null }[]> | null; list?: { count: number }[] | null; session_id: string }): Page => ({
  found: Object.values(data ?? {}).flat().map(({ moql_field_list: fields }) => new Found(fields)), count: list?.[0]?.count ?? 0, session
})

const quoted = (key: string) => {
  if (!/^\w+$/.test(key)) throw new ToolError('odd_answer', undefined, { at: Date.now(), lines: [['在读', '迭代或缺陷的列表'], ['哪一类', '一个空间、类型或者栏的编号里，有字母、数字、下划线以外的字符，没有去问']] })
  return `\`${key}\``
}
/** An item by its number, as a query writes it. */
export function itemId(number: string): string {
  if (!/^\d+$/.test(number)) throw new ToolError('no_defect', '单号只有数字')
  return `'<id:${number}>'`
}
/** A moment, as a query writes it. */
export const moment = (at: number): string => `'${new Date(at + 8 * 3_600_000).toISOString().slice(0, 19)}'`

/**
 * Every item of a kind that `where` holds for.
 * @param where made of keys, `itemId` and `moment` alone
 */
export async function find(form: Form, kind: 'iteration' | 'defect', keys: (string | undefined)[], where: string, order: string): Promise<{ found: Found[]; count: number }> {
  const at = { 'project-key': form.space.key }
  const fields = [...new Set(keys.filter((key) => key !== undefined))].map(quoted).join(', ')
  const mql = `SELECT ${fields} FROM ${quoted(form.space.key)}.${quoted(form[kind].key)}${where && ` WHERE ${where}`} ORDER BY ${quoted(order)} DESC LIMIT ${PAGE}`
  const first = await ask(['workitem', 'query'], { ...at, mql }, pageFrom)
  const pages = Math.min(Math.ceil(first.count / PAGE), PAGES)
  // The rest is asked for by the name of the first question, and all of it at once.
  const rest = await Promise.all(Array.from({ length: Math.max(pages - 1, 0) }, (_, index) => (
    ask(['workitem', 'query'], { ...at, 'session-id': first.session, 'group-pagination-list': JSON.stringify([{ group_id: '1', page_num: index + 2 }]) }, pageFrom)
  )))
  return { found: [first, ...rest].flatMap(({ found }) => found), count: first.count }
}

/** A defect as a list has it. `iterations`: mostly one; those that it is in. */
export type Row = {
  number: string; title: string; state: string; stateKey: string; isDone: boolean; isBack: boolean; severity: string; priority: string; iterations: string[]
  waits: InFeishu[]; fixers: InFeishu[]; reporter: InFeishu[]; updatedAt: number
}

export async function defectsWhere(form: Form, where: string): Promise<{ rows: Row[]; count: number }> {
  const { severity, priority, within, fixer } = form
  const fixers = fixer && roleField(form, fixer)
  const { found, count } = await find(form, 'defect', [
    'work_item_id', 'name', 'work_item_status', 'archiving_status', 'current_status_operator', 'updated_at', 'owner', severity?.key, priority?.key, within.key, fixers
  ], where, 'updated_at')
  const rows = found.map((one): Row => {
    const state = one.text('work_item_status')
    return {
      number: one.text('work_item_id'), title: one.text('name'), state, stateKey: one.id('work_item_status'), isDone: one.isTrue('archiving_status'), isBack: isBack(state),
      severity: one.text(severity?.key), priority: one.text(priority?.key), iterations: one.ids(within.key),
      waits: one.people('current_status_operator'), fixers: one.people(fixers), reporter: one.people('owner'), updatedAt: one.time('updated_at')
    }
  })
  return { rows, count }
}

/** Those of one iteration, or of several. */
export const inIterations = (form: Form, ids: string[]): string => `${quoted(form.within.key)} in (${ids.map(itemId).join(', ')})`
