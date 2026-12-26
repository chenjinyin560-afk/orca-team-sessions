/** What this person sees in Feishu Project, read with their own login each time; what of it is kept, project.ts says. The forms of the answers are those of version 1.0.26 of the tool. */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { linkTo } from './links'
import type { Attached, Comment, Defect, DefectPage, DefectRef, InFeishu, Iteration, Piece, Role, Space } from './protocol'
import { defectsWhere, find, inIterations, moment, type Row } from './query'
import { isBack, personFrom, type Field, type Form } from './space'
import { ask, run, ToolError } from './tool'

/** The tool looks up this many people at once. */
const PEOPLE = 20
/** Of comments, so many pages at most: the newest ones. */
const COMMENT_PAGES = 3

/** How a command names one defect. */
export function whichOne({ space, number }: DefectRef): { 'project-key': string; 'work-item-id': string } {
  if (!/^\d+$/.test(number)) throw new ToolError('no_defect', '单号只有数字')
  return { 'project-key': space, 'work-item-id': number }
}

const required = (value: unknown): string => {
  if (typeof value !== 'string' || value === '') throw new TypeError()
  return value
}

/** All of a space, the newest first, without how many defects each has. */
export async function iterationsOf(form: Form): Promise<Omit<Iteration, 'open' | 'mine'>[]> {
  const { found } = await find(form, 'iteration', ['work_item_id', 'name', 'work_item_status', 'archiving_status', 'archiving_date', 'start_time', form.total?.key], '', 'start_time')
  return found.map((one) => {
    const id = one.text('work_item_id')
    return {
      space: form.space.key, id, name: one.text('name'), state: one.text('work_item_status'), isDone: one.isTrue('archiving_status'), doneOn: one.text('archiving_date').slice(0, 10),
      total: one.number(form.total?.key), link: linkTo(form.space.simple, form.iteration.word, id)
    }
  })
}

/** The defects of these iterations that somebody still has to do something about. */
export const openIn = async (form: Form, iterations: string[]): Promise<Row[]> => (
  iterations.length === 0 ? [] : (await defectsWhere(form, `${inIterations(form, iterations)} AND \`archiving_status\` = false`)).rows
)
/** All of these iterations, or only what was changed since then. A new comment is no change of a defect. */
export const defectsIn = (form: Form, iterations: string[], since?: number): Promise<{ rows: Row[]; count: number }> => (
  defectsWhere(form, `${inIterations(form, iterations)}${since === undefined ? '' : ` AND \`updated_at\` >= ${moment(since)}`}`)
)

export const linkOfDefect = ({ space, defect }: Form, number: string): string => linkTo(space.simple, defect.word, number)
export const asDefect = (form: Form, { stateKey: _, iterations: __, waits, fixers, reporter, ...row }: Row): Defect => ({
  ...row, waits: waits.map(({ key }) => key), fixers: fixers.map(({ key }) => key), reporter: reporter[0]?.key ?? '', link: linkOfDefect(form, row.number)
})
export const namesIn = (rows: Row[]): Record<string, string> => Object.fromEntries(rows.flatMap(({ waits, fixers, reporter }) => [...waits, ...fixers, ...reporter]).map(({ key, name }) => [key, name]))

/** The chat in Feishu that an iteration has, if it has one. */
export const groupOf = (space: Space, iteration: string): Promise<string | null> => (
  ask(['workitem', 'get'], { ...whichOne({ space: space.key, number: iteration }), fields: 'group_type' }, ({ work_item_fields: fields }) => {
    const group = fields?.find(({ key }: { key: string }) => key === 'group_type')?.value?.group_id
    return typeof group === 'string' && group ? group : null
  })
)

type FieldValue = { key: string; name: string; value: any }
/** What a field says, in words; '' for one that nobody filled in. */
function inWords(value: any): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return value.map(inWords).filter(Boolean).join('、')
  if (typeof value !== 'object') return String(value)
  if (value.iso_time) return value.iso_time.slice(0, 10)
  return String(value.label ?? value.name ?? value.name_cn ?? value.text ?? value.url ?? '')
}
function filesIn(value: any): Attached[] {
  return [value ?? []].flat().flatMap((file: any) => (typeof file?.url === 'string' ? [{ name: String(file.name ?? file.label ?? '附件'), address: file.url, ...(Number(file.size) > 0 && { bytes: Number(file.size) }) }] : []))
}

export const markOf = (note: string): string => createHash('sha256').update(note).digest('hex').slice(0, 32)

/** What a person looks for on a defect beside what stands on top of it, by its name; the rest is in Feishu. */
const FACTS = /^(环境|标签|缺陷类型|缺陷分类.*|关联版本|关联需求|解决时间|截止时间|缺陷原因)$/

/** One defect with everything that stands on it. */
export async function defectPage(form: Form, ref: DefectRef, me: InFeishu): Promise<Omit<DefectPage, 'group' | 'work' | 'at'>> {
  const about = await ask(['workitem', 'get'], { ...whichOne(ref), fields: '_all' }, ({ work_item_attribute: about, work_item_fields }) => {
    const fields = work_item_fields ?? []
    const valueOf = (field: Field | undefined): any => fields.find(({ key }: FieldValue) => key === field?.key)?.value
    const said: Role[] = (about.role_members ?? []).map(({ name, members }: { name: string; members?: object[] | null }) => ({ name, people: (members ?? []).map(personFrom), ...(name === form.fixer?.name && { isFixer: true }) }))
    const roles = form.fixer && !said.some(({ isFixer }) => isFixer) ? [{ name: form.fixer.name, people: [], isFixer: true as const }, ...said] : said
    const within = valueOf(form.within)
    // Of several, the one that it was carried on to last.
    const iteration = Array.isArray(within) ? within.at(-1) : within
    const note = String(valueOf(form.note) ?? '')
    const state = { key: required(about.work_item_status.key), name: required(about.work_item_status.name) }
    return {
      title: required(about.work_item_name), state, isBack: isBack(state.name), isDone: String(fields.find(({ key }: FieldValue) => key === 'archiving_status')?.value) === 'true',
      severity: inWords(valueOf(form.severity)), priority: inWords(valueOf(form.priority)), roles,
      waits: (fields.find(({ key }: FieldValue) => key === 'current_status_operator')?.value ?? []).map(personFrom) as InFeishu[],
      iteration: iteration?.id ? { id: String(iteration.id), name: String(iteration.name ?? '') } : null,
      note, noteMark: markOf(note), canEdit: Boolean(form.note),
      facts: fields.filter(({ name }: FieldValue) => FACTS.test(name)).map(({ name, value }: FieldValue) => ({ name, value: inWords(value) })) as { name: string; value: string }[],
      files: form.files.flatMap((field) => filesIn(valueOf(field))),
      updatedAt: Date.parse(about.update_time) || 0, sentBack: Number(valueOf(form.sentBack)) || 0
    }
  })
  return { ...ref, ...about, me, link: linkOfDefect(form, ref.number), can: (['severity', 'priority', 'fixer'] as const).filter((what) => form[what]) }
}

/** What a defect is at now, for after something was changed, or could not be. */
export const stateOf = (ref: DefectRef): Promise<{ state: { key: string; name: string }; waits: InFeishu[]; title: string }> => (
  ask(['workitem', 'get'], whichOne(ref), ({ work_item_attribute: about, work_item_fields: fields }) => ({
    title: required(about.work_item_name), state: { key: required(about.work_item_status.key), name: required(about.work_item_status.name) },
    waits: (fields?.find(({ key }: FieldValue) => key === 'current_status_operator')?.value ?? []).map(personFrom)
  }))
)

/** What people are called, by their key, and when Feishu said so. */
export type Names = Record<string, { name: string; at: number }>
/** That is asked for once a week: the comments of an open defect are read again and again, and are mostly by the same few. */
const STILL_SO = 7 * 24 * 3_600_000
const names = new Map<string, Names[string]>()
export const namesKnown = (): Names => Object.fromEntries(names)
/** From the last time; what was read since then is newer. */
export function rememberNames(those: Names): void {
  for (const [key, one] of Object.entries(those)) if (!names.has(key)) names.set(key, one)
}
export const forgetNames = (): void => names.clear()
/** '' where it is not known yet. */
export const nameKnown = (key: string): string => names.get(key)?.name ?? ''

/** Who somebody is by their key; whom Feishu does not know goes by that. */
export async function named(keys: string[]): Promise<Map<string, InFeishu>> {
  const wanted = [...new Set(keys)]
  const now = Date.now()
  const unknown = wanted.filter((key) => !(now - (names.get(key)?.at ?? 0) < STILL_SO))
  for (let from = 0; from < unknown.length; from += PEOPLE) {
    for (const { key, name } of await searched({ user_keys: unknown.slice(from, from + PEOPLE), need_all_status: true })) names.set(key, { name, at: now })
  }
  return new Map(wanted.map((key) => [key, { key, name: nameKnown(key) || key }]))
}
/** `lark`: what a mention in a comment has for them. */
export type Found = InFeishu & { lark: string; english?: string; email?: string }
/** As JSON: the option for them takes a comma in a name for the end of it. */
const searched = (params: object): Promise<Found[]> => ask(['user', 'search'], { params: JSON.stringify(params) }, (found) => (found ?? []).map((one: any) => ({
  ...personFrom(one), lark: String(one.lark_user_id ?? ''), ...(one.name_en && { english: one.name_en }), ...(one.email && { email: one.email })
})))
/** By all of a name, or by an email address: Feishu finds nobody by a part. */
export const peopleCalled = (space: string, names: string[]): Promise<Found[]> => searched({ project_key: space, user_keys: names })

type RawComment = { id: string; by: string; at: number; text: string; file: string }
/** Its time is by the clock of Beijing, which it does not say. */
const commentFrom = ({ comment_id: id, creator, created_at: at, content, file_url: file }: Record<string, string>): RawComment => ({
  id: required(id), by: required(creator), at: Date.parse(`${required(at).replace(' ', 'T')}+08:00`), text: content ?? '', file: file ?? ''
})
type CommentPage = { comments: RawComment[]; pages: number }
const commentsAt = (ref: DefectRef, page: number, since?: number): Promise<CommentPage> => ask(['comment', 'list'], { ...whichOne(ref), 'page-num': page, 'start-time': since }, ({ comments, pagination }) => ({
  comments: (comments ?? []).map(commentFrom), pages: pagination?.total_pages ?? 1
}))

/** Those since then, the oldest first, as the tool gives them: who wrote each is only a key. */
export async function rawComments(ref: DefectRef, since?: number): Promise<{ comments: RawComment[]; more: boolean }> {
  const first = await commentsAt(ref, 1, since)
  if (first.pages <= 1) return { comments: first.comments, more: false }
  const numbers = Array.from({ length: first.pages - 1 }, (_, index) => index + 2).slice(-COMMENT_PAGES)
  const rest = await Promise.all(numbers.map((number) => commentsAt(ref, number, since)))
  const withFirst = numbers[0] === 2
  return { comments: [...(withFirst ? first.comments : []), ...rest.flatMap(({ comments }) => comments)], more: !withFirst }
}

/** What whoever wrote them is called is another question to Feishu: they are as good without it, and do not wait for it. */
export async function commentsOf(ref: DefectRef): Promise<{ comments: Comment[]; more: boolean }> {
  const { comments, more } = await rawComments(ref)
  return { more, comments: comments.map(({ id, by, at, text, file }) => ({ id, by: { key: by, name: nameKnown(by) }, at, text, ...(file && { file: { name: '附件', address: file } }) })) }
}

/** A piece so large goes to the panel in one answer; Orca takes no more than 1 MB. */
const PIECE = 540_000
/** What is larger than this, people open in Feishu. */
const LARGEST = 12 * 1024 * 1024
/** Files that were downloaded a moment ago, by address: the next piece of one is asked for right after the one before. */
const downloaded = new Map<string, Promise<{ file: string; bytes: number; type: string; folder: string }>>()

/** A file or a picture on a defect, piece by piece. It goes to this person's panel and nowhere else. */
export async function pieceOf(ref: DefectRef, address: string, from: number): Promise<Piece> {
  if (!/^https:\/\//.test(address)) throw new ToolError('refused', '这不是飞书的附件')
  const known = downloaded.get(address) ?? download(ref, address)
  downloaded.set(address, known)
  known.catch(() => downloaded.delete(address))
  const { file, bytes, type } = await known
  if (bytes > LARGEST) throw new ToolError('refused', '这个文件太大了，到飞书里打开')
  const end = Math.min(from + PIECE, bytes)
  const chunks: Buffer[] = []
  if (end > from) for await (const chunk of createReadStream(file, { start: from, end: end - 1 })) chunks.push(chunk as Buffer)
  return { type, data: Buffer.concat(chunks).toString('base64'), next: end < bytes ? end : null }
}

async function download(ref: DefectRef, address: string) {
  const folder = await mkdtemp(path.join(tmpdir(), 'team-sessions-'))
  const file = path.join(folder, 'file')
  // Gone again soon: what stands on a defect does not stay on the disk.
  setTimeout(() => {
    downloaded.delete(address)
    void rm(folder, { recursive: true, force: true })
  }, 60_000).unref()
  const { mime_type: type } = await downloadTo(ref, address, file)
  return { file, folder, type: typeof type === 'string' ? type : 'application/octet-stream', bytes: (await stat(file)).size }
}

/** @returns what it is called, and of what kind it is */
export async function downloadTo(ref: DefectRef, address: string, file: string): Promise<{ name?: string; mime_type?: string }> {
  const { 'project-key': space, 'work-item-id': number } = whichOne(ref)
  const { failed, stdout } = await run(['attachment', '+download', address, `--project-key=${space}`, `--work-item-id=${number}`, `--output=${file}`], 60_000)
  if (failed) throw new ToolError('no_feishu', '这个文件没有下载下来')
  try {
    return JSON.parse(stdout)
  } catch {
    return {}
  }
}
