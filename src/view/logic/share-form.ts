/**
 * Who may see one of this person's sessions and what they may do in it: what the form shows, what it asks the worker
 * for, and what it says before a session stops being shared.
 */
import { goesOnInChat } from '../../agents'
import type { Access, Agent, Person, Role, Shared, Visibility } from '../../protocol'

/** `short`: beside a name, where the two stand next to each other. */
export const ROLES: Record<Role, { label: string; short: string; about: string }> = {
  view: { label: '只能看，也能接管', short: '只能看', about: '接管是带走对话，用他自己的 AI 继续，不会动到你的电脑' },
  edit: { label: '还能往里发话', short: '能发话', about: '他的话直接进这个会话，和你自己输入的一样；会话关着时，会在你的电脑上先打开它。一直有效，直到你改掉' }
}
/** What is said of the second one for an agent whose past sessions Orca does not open in a chat, the only place where words get into them. */
const OPEN_IN_CHAT = '他的话直接进这个会话，和你自己输入的一样；这种 AI 的旧会话 Orca 开不成聊天，要你自己在 Orca 的聊天里开着它时才送得进去。一直有效，直到你改掉'
export const rolesFor = (agent: Agent): typeof ROLES => (goesOnInChat(agent) ? ROLES : { ...ROLES, edit: { ...ROLES.edit, about: OPEN_IN_CHAT } })
/** Whom a session is for. */
export const SEEN_BY: Record<Visibility, string> = { private: '只有我', people: '指定同事', team: '全团队' }
/** For a colleague who is not chosen. */
export const NOT_GIVEN = '不给看'

/**
 * Why its owner is asked before a session is shared: a project's `.env` is gone, or (`oldProgram`) the program on its
 * computer could not look, see `Shared`. `short` is for a sentence, the other two for the form. Both panels say it so.
 */
export const whyAsked = ({ oldProgram, accountUnread }: Pick<Shared, 'oldProgram' | 'accountUnread'> = {}) => (oldProgram ? {
  short: '那台电脑上的程序是旧版，不会先检查项目的 .env 还读不读得到；读不到的话，里面的密码认不出来',
  title: '那台电脑上的程序是旧版，不会先检查项目的 .env 还读不读得到',
  text: '要是已经读不到，里面的密码就认不出来，对话里出现过的话，同事会直接看到。先看一遍对话，确认没有密码再共享。'
} : accountUnread ? {
  short: '那台电脑上有个记着这个 AI 工具账号的文件读不了，里面的密钥认不出来',
  title: '记着这个 AI 工具账号的文件读不了，里面的密钥认不出来',
  text: '那个文件在，但是插件没有权限读。对话里要是出现过它的密钥，同事会直接看到。先看一遍对话，确认没有密钥再共享；也可以先把文件的权限改好。'
} : {
  short: '它的项目文件夹不在了，.env 已经读不到，里面的密码可能认不出来',
  title: '这个项目的 .env 已经读不到，里面的密码可能认不出来',
  text: '会话用过的项目文件夹已经不在了。对话里如果出现过那里的密码，同事会直接看到。先看一遍对话，确认没有密码再共享。'
})

/**
 * One of this person's sessions as its record has it now. `sharedId`: what the server calls it once it is there; `stored`: see `OwnSession`.
 * `access`: `private` while nobody else may see it. `envMissing`: passwords from a project's `.env` may be left in what the server has of it.
 */
export type Target = {
  agent: Agent; title: string; hostId: string; sessionId: string; sharedId: string | null; stored?: string; access: Access; envMissing?: boolean
}

/** One thing the worker is doing or has done, kept there until what became of it was read; as far as it is read here. */
type Kept = { state: 'running' | 'done' | 'failed'; work: { kind: string }; failure?: { text: string } }
/** No id: nothing is shared yet, and its owner has to say that they want it all the same; `whyAsked` says why. */
export type ShareResult = Shared
/** A session on its way to the server, or what became of the last try: the worker's job that shares it. */
export type Sharing = Kept & { work: { kind: 'share'; hostId: string; sessionId: string; access: Access }; result?: ShareResult }

/** The job that shares this session, and no other one's. */
export function sharingOf(jobs: Kept[], { hostId, sessionId }: Target): Sharing | undefined {
  return jobs.filter((job): job is Sharing => job.work.kind === 'share').findLast(({ work }) => work.hostId === hostId && work.sessionId === sessionId)
}

const wasAsked = (job: Sharing | undefined) => job?.state === 'done' && job.result?.id === null

/** Only what was changed in the form; in `grants`, null takes a colleague's access away. `isRead`: see `Access`. */
export type Edits = { visibility?: 'team' | 'people'; role?: Role; grants?: Record<string, Role | null>; isRead?: boolean }
/**
 * `seen`: the access as it was when the form was opened, or when its owner was last told what changed elsewhere.
 * `isStopping`: the question before a session stops being shared is on screen.
 */
export type ShareForm = { seen: Access; edits: Edits; isStopping: boolean }

/** @param job see `sharingOf`: what it was asked to do and has not done, being at it still or having failed, stands in the form as it was chosen */
export function opened({ sharedId, access }: Target, job?: Sharing): ShareForm {
  const isOpen = job !== undefined && !sharedId && (job.state !== 'done' || wasAsked(job))
  return { seen: access, edits: isOpen ? asEdits(job.work.access) : {}, isStopping: false }
}

const asEdits = ({ visibility, role, grants, isRead }: Access): Edits => (
  { visibility: visibility === 'team' ? 'team' : 'people', role, grants: Object.fromEntries(grants.map((grant) => [grant.userId, grant.role])), ...(isRead !== undefined && { isRead }) }
)

export function edited(form: ShareForm, { grants, ...rest }: Edits): ShareForm {
  return { ...form, edits: { ...form.edits, ...rest, ...(grants && { grants: { ...form.edits.grants, ...grants } }) } }
}

const roleIn = ({ grants }: Access, userId: string): Role | null => grants.find((grant) => grant.userId === userId)?.role ?? null

/** What the record says now, with what was changed in the form on top: what was left alone follows the record. */
export function accessIn({ edits }: ShareForm, now: Access): Access {
  const given = edits.grants ?? {}
  const others = now.grants.filter(({ userId }) => !(userId in given))
  const mine = Object.entries(given).flatMap(([userId, role]) => (role ? [{ userId, role }] : []))
  return { visibility: edits.visibility ?? now.visibility, role: edits.role ?? now.role, grants: [...others, ...mine], ...(edits.isRead !== undefined && { isRead: edits.isRead }) }
}

/**
 * For the whole team, whoever was let write by name may go on, until their owner takes that back: it is not taken from anybody
 * without a word. Whether it is read at night was only asked on screen of one for the whole team.
 */
function asSent({ isRead, ...access }: Access): Access {
  if (access.visibility !== 'team') return access
  const writers = access.grants.filter(({ role }) => role === 'edit').map(({ userId }) => userId)
  return { ...access, ...(writers.length > 0 && { writers }), ...(isRead !== undefined && { isRead }) }
}

/**
 * `why`: what is missing as long as the button cannot be pressed. `uploading`: said while a session that is not on the
 * server yet goes there. `problem`: why the last try to put it there came to nothing, or may have.
 */
export type FormShown = {
  title: string
  access: Access
  colleagues: { id: string; name: string; role: Role | null }[]
  /** Those who may write into it all the same, though the whole team may only read it. */
  stillWrite: { id: string; name: string }[]
  envWarning: { title: string; text: string } | null
  button: { text: string; disabled: boolean }
  why: string
  uploading: string
  problem: string
  canStop: boolean
  /** It is there, and nobody else may see it: its owner can have it deleted. */
  canForget: boolean
}

/**
 * @param people everyone in the team; `me` is left out
 * @param job see `sharingOf`
 * @param saving what the form asked for last, for a session that is on the server, is not answered yet
 */
export function formShown(form: ShareForm, target: Target, people: Person[], me: string, job: Sharing | undefined, saving = false): FormShown {
  const access = accessIn(form, target.access)
  const colleagues = people.filter(({ id }) => id !== me).map(({ id, name }) => ({ id, name, role: roleIn(access, id) }))
  const isShared = target.access.visibility !== 'private'
  const isUploading = job?.state === 'running'
  const hasWarning = wasAsked(job) || Boolean(target.envMissing && !isShared)
  const why = whyNot(access, colleagues)
  return {
    title: isShared ? '共享设置' : '共享这个会话',
    access, colleagues, why, stillWrite: stillWriting(access, colleagues),
    envWarning: hasWarning ? whyAsked(job?.result) : null,
    button: { text: isUploading ? '正在上传…' : saving ? '正在保存…' : hasWarning ? '仍然共享' : isShared ? '保存' : '共享', disabled: isUploading || saving || why !== '' },
    uploading: isUploading ? '正在上传，长的会话要等一会儿。可以先去做别的，传完会告诉你。' : '',
    problem: job?.state === 'failed' ? job.failure?.text ?? '' : '',
    canStop: isShared && !saving,
    canForget: !isShared && isStored(target) && !isUploading
  }
}

/** The server has something of it for its owner alone, from when it stored sessions by itself. */
export const isStored = ({ access, sharedId, stored }: Pick<Target, 'access' | 'sharedId' | 'stored'>): boolean => stored !== undefined || (sharedId !== null && access.visibility === 'private')

const stillWriting = ({ visibility, role }: Access, colleagues: FormShown['colleagues']) => (visibility === 'team' && role === 'view' ? colleagues.filter((one) => one.role === 'edit') : [])

function whyNot({ visibility }: Access, colleagues: { role: Role | null }[]): string {
  if (visibility === 'private') return '还没选给谁看。'
  if (visibility === 'team') return ''
  if (colleagues.length === 0) return '团队里还没有别的同事。'
  return colleagues.some(({ role }) => role) ? '' : '还没选给哪位同事看。'
}

/**
 * Before the form is sent: what its owner changed here and someone changed elsewhere meanwhile, in words. Having
 * read them, the next press sends what the form says.
 * @returns the form to go on with; with no `changedElsewhere`, it can be sent at once
 */
export function beforeSaving(form: ShareForm, { access: now }: Target, people: Person[]): { form: ShareForm; changedElsewhere: string[] } {
  const { seen, edits } = form
  const nameOf = (userId: string) => people.find(({ id }) => id === userId)?.name ?? '一位同事'
  const wordFor = (role: Role | null) => (role ? ROLES[role].label : NOT_GIVEN)
  const lines: string[] = []
  const note = <T>(what: string, mine: T | undefined, [before, theirs]: T[], word: (value: T) => string) => {
    if (mine !== undefined && theirs !== before && theirs !== mine) lines.push(`${what}在别处改成了“${word(theirs)}”，你这里选的是“${word(mine)}”。`)
  }
  note('“给谁看”', edits.visibility, [seen.visibility, now.visibility], (value) => SEEN_BY[value])
  note('全团队能做什么，', edits.role, [seen.role, now.role], wordFor)
  for (const [userId, mine] of Object.entries(edits.grants ?? {})) note(`${nameOf(userId)} 能做什么，`, mine, [roleIn(seen, userId), roleIn(now, userId)], wordFor)
  return { form: { ...form, seen: now }, changedElsewhere: lines }
}

/** `share` takes long, and is for the worker to begin and go on with; the other two it answers at once. */
export type ShareRequest =
  | { kind: 'share'; title: string; hostId: string; sessionId: string; access: Access; confirmed?: boolean }
  | { kind: 'setAccess'; id: string; access: Access }
  | { kind: 'remove'; id: string; ifPrivate?: true }

/**
 * What pressing the button asks the worker for. A session that is not on the server yet goes there; `confirmed` only
 * with the warning on screen that the last try led to.
 */
export function requestOf(form: ShareForm, { title, sharedId, hostId, sessionId, access: now }: Target, job: Sharing | undefined): ShareRequest {
  const access = asSent(accessIn(form, now))
  if (sharedId) return { kind: 'setAccess', id: sharedId, access }
  return { kind: 'share', title, hostId, sessionId, access, ...(wasAsked(job) && { confirmed: true }) }
}

/** What to say when a computer has answered; `caution` alone where it shared nothing, for an owner who is elsewhere by then. What of the code nobody else has was said before: see `notPushedWords`. */
export function shareTold(title: string, { id, removed, oldProgram, accountUnread }: ShareResult): { told: string; caution: string } {
  if (!id) return { told: '', caution: `「${title}」还没有共享：${whyAsked({ oldProgram, accountUnread }).short}。还要共享的话，再点一次“共享”。` }
  const leftOut = removed === null ? '，这次不知道去掉了几处密钥或账号信息' : removed ? `，去掉了 ${removed} 处密钥或账号信息` : ''
  return { told: `已共享「${title}」${leftOut}。`, caution: '' }
}

/** Asks before a session stops being shared, or before one that is only stored is deleted from the server. */
export const askedToStop = (form: ShareForm): ShareForm => ({ ...form, isStopping: true })
export const keptShared = (form: ShareForm): ShareForm => ({ ...form, isStopping: false })

/** What is done with a session that is only stored: for the menu, the dialog and what became of it. */
export const FORGET = '从服务器删掉'
/** `name`: what the button does. `stays`: what colleagues have of it all the same. */
export type StoppingShown = { name: string; text: string; stays: string }

export function stoppingShown(form: ShareForm, target: Target): StoppingShown | null {
  if (!form.isStopping) return null
  const stays = '同事已经接管走的，收不回来。里面要是有密码，请把密码改掉。'
  if (isStored(target)) return { name: FORGET, text: '服务器上的这一份马上删掉。它现在只有你自己看得到。你电脑上的会话不受影响。', stays }
  return { name: '停止共享', text: '停止共享会从团队服务器删掉这个会话，你电脑上的不受影响。', stays }
}

/** Made private, it is deleted from the server. */
export function stopRequest(target: Target): ShareRequest {
  const id = target.sharedId ?? target.stored!
  return isStored(target) ? { kind: 'remove', id, ifPrivate: true } : { kind: 'setAccess', id, access: { ...target.access, visibility: 'private', grants: [] } }
}

export const stopped = (target: Target): string => (isStored(target)
  ? `已从服务器删掉「${target.title}」。你电脑上的不受影响。`
  : `已停止共享「${target.title}」，同事不能再看了。服务器上的那份已经删掉。`)
