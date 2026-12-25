/**
 * What this person changes in Feishu Project, in their own name and only when they press for it: a status, the text of a
 * defect, a comment. Each time it is read once more right before, as somebody else can be faster: then nothing is
 * written, and it says who it was. Of two that write in the same second Feishu keeps the later one, which nothing here
 * can prevent; what was there before stands in its records.
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { cleanTextAgain } from '../../../host/clean.mjs'
import { picturesAsText, type FileHere } from './attach'
import type { Ask, DefectRef, Filled, InFeishu, Move, Moved, Moves, NoteSaved, Said } from './protocol'
import { markOf, named, peopleCalled, stateOf, whichOne } from './read'
import { eventsOf, type Event } from './records'
import { linesOnlyIn, withMentions } from './rich-text'
import type { Form } from './space'
import { ask, ToolError, write } from './tool'

/** The most used first: whoever repairs or tests goes there nearly every time. */
const USUAL = [/fixed|已修复|已解决/i, /closed|已关闭|关闭/i, /re-?open|重新打开/i, /delay|延期|推迟/i, /change request|需求变更/i]
const rank = (name: string) => {
  const at = USUAL.findIndex((usual) => usual.test(name))
  return at === -1 ? USUAL.length : at
}
/** How a file for the tool names a defect. */
export const inFile = (ref: DefectRef) => ({ project_key: ref.space, work_item_id: whichOne(ref)['work-item-id'] })

type Transition = { id: number | string; state_key: string; state_name: string; confirm_form: { class?: string; key?: string }[] | null }
type Transitions = { state_key: string; state_name: string; transition: Transition[] | null }

const transitions = (ref: DefectRef): Promise<Transitions> => ask(['workflow', 'list-state-transitions'], whichOne(ref), (answer: Transitions) => {
  if (typeof answer.state_key !== 'string') throw new TypeError()
  return answer
})

/** Where this defect can go from where it is now. Feishu does not look at who asks: it may still say no to one of these. */
export async function movesOf(ref: DefectRef): Promise<Moves> {
  const { state_key: key, state_name: name, transition } = await transitions(ref)
  const moves = (transition ?? []).map(({ id, state_key: to, state_name: called }): Move => ({ id: String(id), to: { key: to, name: called } }))
  return { from: { key, name }, moves: moves.sort((a, b) => rank(a.to.name) - rank(b.to.name)) }
}

export type Item = { class?: string; form_item_type?: string; key?: string; field_key?: string; finished?: boolean }

/**
 * What a status asks for. Two places say it, and not the same: what stands on its form may be left empty, and only what
 * Feishu lists as required keeps the defect from going there.
 */
export async function asksOf(form: Form, ref: DefectRef, to: string, moveId: string): Promise<Ask[]> {
  const [required, { transition }] = await Promise.all([
    ask(['workflow', 'list-state-required'], { ...whichOne(ref), 'state-key': to, mode: 'unfinished' }, (answer) => Object.values(answer ?? {}).flatMap((value) => (Array.isArray(value) ? value as Item[] : []))),
    transitions(ref)
  ])
  const onForm = transition?.find(({ id }) => String(id) === moveId)?.confirm_form ?? []
  const needed = required.filter(({ finished }) => finished !== true).flatMap((item) => askFor(form, item, true))
  const others = onForm.flatMap((item) => askFor(form, item, false)).filter(({ key }) => !needed.some((other) => other.key === key))
  // What may be left empty, and cannot be filled in here, is not worth a word.
  return [...needed, ...others.filter(({ kind }) => kind !== 'other')]
}

/** One, or none where it is nothing that can be spoken of. */
export function askFor(form: Form, { class: sort, form_item_type: type, key: called, field_key: field }: Item, isNeeded: boolean): Ask[] {
  const key = field ?? called
  if (!key) return []
  if (sort === 'role' || type === 'role') {
    const role = form.roles.find(({ id }) => key.endsWith(id))
    return role ? [{ key: role.id, name: role.name, isRole: true, isNeeded, kind: 'person' }] : []
  }
  const known = form.fields.find((one) => one.key === key || key.endsWith(one.key))
  if (!known) return isNeeded ? [{ key, name: '一栏', isRole: false, isNeeded, kind: 'other' }] : []
  const base = { key: known.key, name: known.name, isRole: false, isNeeded }
  if (/^(select|radio|tree-select)$/.test(known.type)) return [{ ...base, kind: 'choice', choices: known.options }]
  if (/^(user|multi-user)$/.test(known.type)) return [{ ...base, kind: 'person' }]
  if (/^(text|multi-text|multi-pure-text)$/.test(known.type)) return [{ ...base, kind: 'text' }]
  if (known.key === form.within.key || (known.type === 'workitem_related_select' && /迭代/.test(known.name))) return [{ ...base, kind: 'iteration' }]
  return [{ ...base, kind: 'other' }]
}

/** What goes into a field, as Feishu wants it: always one string, a list written as JSON. */
export function valueFor(form: Form, { key, value }: Pick<Filled, 'key' | 'value'>): string {
  const type = form.fields.find((field) => field.key === key)?.type ?? ''
  if (type === 'multi-user') return JSON.stringify([value])
  // A number for Feishu, and one that can be too long for a number here.
  if (type === 'workitem_related_multi_select' && /^\d+$/.test(value)) return `[${value}]`
  return value
}

/** Whoever changed something last that `isIt`, for who was faster. Who it was is not worth failing for. */
export async function lastWho(ref: DefectRef, isIt: (event: Event) => boolean): Promise<{ by: InFeishu | null; at: number | null }> {
  const last = (await eventsOf(ref, Date.now() - 24 * 3_600_000).catch((): Event[] => [])).findLast(isIt)
  if (!last) return { by: null, at: null }
  const who = last.by ? await named([last.by]).catch(() => null) : null
  return { by: (last.by && who?.get(last.by)) || null, at: last.at }
}

/** Puts there first what a status asks for. */
async function fillIn(form: Form, ref: DefectRef, filled: Filled[]): Promise<void> {
  const [roles, fields] = [filled.filter(({ isRole }) => isRole), filled.filter(({ isRole }) => !isRole)]
  await write(['workitem', 'update'], {
    ...inFile(ref),
    ...(fields.length > 0 && { fields: fields.map((one) => ({ field_key: one.key, field_value: valueFor(form, one) })) }),
    ...(roles.length > 0 && { role_operate: roles.map(({ key, value }) => ({ op: 'add', role_key: key, user_keys: [value] })) })
  }).catch((error: ToolError) => {
    if (error.code === 'unsure') throw error
    throw new ToolError(error.code, `要填的没有写进去，状态也没有改：${error.message}`)
  })
}

/**
 * Changes a status. What is to be filled in goes there first, as the tool cannot do both at once: when only that worked,
 * it says so. The way that is taken leads from the status that this person saw: Feishu refuses it once that is another.
 */
export async function moveTo(form: Form, ref: DefectRef, { from, move, filled, asIs = false }: { from: string; move: Move; filled: Filled[]; asIs?: boolean }): Promise<Moved> {
  if (!asIs && hasPassword(wordsIn(filled))) throw new ToolError('password', '填的里面像是有密码，没有写上去，状态也没有改。单子上谁都看得到，去掉再改')
  const before = await stateOf(ref)
  const raced = async (to: string): Promise<Moved> => ({ outcome: 'raced', to, ...await lastWho(ref, ({ kind }) => kind === 'state') })
  if (before.state.key !== from) return raced(before.state.name)
  const given = filled.filter(({ value }) => value.trim())
  if (given.length > 0) await fillIn(form, ref, given)
  const failure = await write(['workflow', 'transition-state'], { ...inFile(ref), transition_id: move.id }).then(() => null, (error: ToolError) => error)
  const after = await stateOf(ref).catch(() => null)
  // Also when nothing was heard of it: what it is at now says whether it was done.
  if (after ? after.state.key === move.to.key : !failure) return { outcome: 'moved', to: after?.state.name ?? move.to.name, waits: after?.waits ?? [] }
  if (after && after.state.key !== from) return raced(after.state.name)
  if (failure && failure.code !== 'refused') throw given.length === 0 ? failure : new ToolError(failure.code, `填的已经写进去了，状态${failure.code === 'unsure' ? '改了没有还不知道' : '没有改'}：${failure.message}`)
  return { outcome: given.length > 0 ? 'half' : 'refused', why: failure?.message ?? '飞书没有报错，但是状态没有变', waits: after?.waits ?? before.waits }
}

const noteOf = (key: string, ref: DefectRef): Promise<string> => ask(['workitem', 'get'], { ...whichOne(ref), fields: key }, ({ work_item_fields: fields }) => (
  String(fields.find((field: { key: string }) => field.key === key)?.value ?? '')
))

/**
 * Feishu puts the new text in the place of the old one as a whole, and tells nobody that somebody else changed it a moment
 * ago. `before`: the text that this person had on screen, where that is still known; `signed`: who adds something, and when,
 * to the minute, or to the second.
 * What is added goes under whatever stands there by now: nobody's words are in its way. Feishu has no way to add only
 * that; so it is looked at a moment later whether it is there still, as somebody else can have saved the whole at the
 * same second without it. It is known by how it is signed: where they added something in the same minute already, by the second.
 */
export async function saveNote(form: Form, ref: DefectRef, { way, text, mark, asIs = false }: { way: 'add' | 'edit'; text: string; mark: string; asIs?: boolean }, before: string | null, signed: (isExact: boolean) => string): Promise<NoteSaved> {
  const key = form.note?.key
  if (!key) throw new ToolError('refused', '这个空间的缺陷没有备注这一栏')
  const now = await noteOf(key, ref)
  if (way === 'edit' && markOf(now) !== mark) {
    const who = await lastWho(ref, (event) => event.kind === 'field' && event.key === key)
    return { outcome: 'raced', ...who, note: now, mark: markOf(now), added: before === null ? '' : linesOnlyIn(now, before), gone: before === null ? '' : linesOnlyIn(before, now) }
  }
  if (!asIs && hasPassword(way === 'add' ? text : linesOnlyIn(text, now))) throw new ToolError('password', '新写的里面像是有密码，没有存。单子上谁都看得到，去掉再存')
  const signature = signed(lettersOf(now).includes(lettersOf(signed(false))))
  const note = way === 'add' ? [now.trimEnd(), `${text.trim()}\n${signature}`].filter(Boolean).join('\n\n') : text
  await write(['workitem', 'update'], { ...inFile(ref), fields: [{ field_key: key, field_value: note }] })
  if (way === 'add') await sleep(A_MOMENT)
  // Feishu may write it a little otherwise than it was given: what stands there is what the next change goes by.
  const saved = await noteOf(key, ref).catch(() => note)
  if (way === 'add' && !lettersOf(saved).includes(lettersOf(signature))) return { outcome: 'lost', ...await lastWho(ref, (event) => event.kind === 'field' && event.key === key), note: saved, mark: markOf(saved) }
  return { outcome: 'saved', note: saved, mark: markOf(saved) }
}
/** Between reading the text and writing the whole of it anew, a computer takes about so long. */
const A_MOMENT = 1_500
const lettersOf = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '')

/** Whether there is a password in it that can be told by how it is written. */
export const hasPassword = (text: string): boolean => cleanTextAgain(text) !== text
/** What somebody typed into fields: as many people read it there as in the text. */
export const wordsIn = (filled: Filled[]): string => filled.filter(({ kind }) => kind === 'text').map(({ value }) => value).join('\n')

/** What somebody is about to say, less the passwords in it. What stands in the place of one can look like another together with the word after it: they are looked for until none is found. */
function withoutPasswords(text: string): { text: string; removed: number } {
  let left = text
  for (let next = cleanTextAgain(left); next !== left; next = cleanTextAgain(left)) left = next
  const taken = (one: string) => one.split('[REDACTED').length
  return { text: left, removed: left === text ? 0 : Math.max(taken(left) - taken(text), 1) }
}

/** Writes a comment, with its pictures under the words. A mention and a notice are two things to Feishu: whoever is spoken to gets both. */
export async function say(ref: DefectRef, text: string, mentions: InFeishu[], asIs: boolean, pictures: FileHere[]): Promise<Said> {
  const clean = withoutPasswords(text)
  if (clean.removed > 0 && !asIs) return { outcome: 'cleaned', ...clean }
  const spokenTo = mentions.filter(({ name }) => text.includes(`@${name}`))
  const found = spokenTo.length > 0 ? await peopleCalled(ref.space, spokenTo.map(({ key }) => key)) : []
  const known = found.filter(({ key, lark }) => lark && spokenTo.some((one) => one.key === key))
  const notify = spokenTo.map(({ key }) => key)
  // Where one of them does not get there, nothing is written.
  const content = [withMentions(text, known), ...await picturesAsText(ref, pictures)].filter(Boolean).join('\n\n')
  await write(['comment', 'add'], { ...inFile(ref), content, ...(notify.length > 0 && { notify_user_list: notify, notify_user_type: 'user_key' }) })
  return { outcome: 'written', told: spokenTo.map(({ name }) => name) }
}
