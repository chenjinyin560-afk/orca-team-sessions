/**
 * What the dialogs about one session, and the buttons that lead to them, ask the worker for: who may see a session of
 * one's own, where and with which agent a session can go on, and to show one in Orca. What is read goes into the records
 * and the store, like everything else that is read; a dialog keeps only what was changed in it.
 */
import type { Answer, Failure, Job, Shared, Way, Work } from '../../protocol'
import type { Asker } from '../ask'
import { fromDetails, isOnlyListed, sessionIdOf, withoutServer, withRecords, type Rec } from '../logic/records'
import { beforeSaving, requestOf, sharingOf, stopped, stopRequest, type ShareForm, type Target } from '../logic/share-form'
import type { Notice, State, Store } from '../store'

/** A session in this person's own files. */
export type Owned = Rec & { own: NonNullable<Rec['own']> }

/** What the form about sharing goes by, as the record has it now. */
export function targetOf({ title, own, id, visibility, role = 'view', grants = [], collected, envMissing, visits }: Owned): Target {
  return { title, hostId: own.hostId, sessionId: own.id, sharedId: id, access: { visibility, role, grants }, collected, envMissing, visits }
}

/**
 * What became of this job is said in the dialog that is open, which goes by it: why a session was not shared or not
 * continued, and that its owner is asked first. So it is not said on top as well, and the job is kept.
 */
export function saidInDialog({ dialog, records }: State, job: Job): boolean {
  const rec = dialog && 'key' in dialog ? records[dialog.key] : undefined
  if (!dialog || !rec) return false
  const { work } = job
  if (dialog.kind === 'share' && work.kind === 'share') {
    return rec.own?.hostId === work.hostId && rec.own.id === work.sessionId && (job.state === 'failed' || (job.state === 'done' && (job.result as Shared).id === null))
  }
  return dialog.kind === 'takeOver' && work.kind === 'takeOver' && work.id === rec.id && job.state === 'failed'
}

/** The copy that the open dialog asked for is open in its workspace: there is nothing more to choose there. */
export function endsDialog({ dialog, records }: State, { work, state }: Job): boolean {
  return dialog?.kind === 'takeOver' && work.kind === 'takeOver' && state === 'done' && work.id === records[dialog.key]?.id
}

/**
 * How pressing the form's button went, as far as the form goes on from it. `changedElsewhere`: what its owner changed
 * here was changed elsewhere meanwhile; having read that, the next press sends `form`. null: it was sent.
 */
export type Sent = { failure: Failure } | { form: ShareForm; changedElsewhere: string[] } | null

type Needs = {
  store: Store
  asker: Asker
  tell(tone: Notice['tone'], text: string): void
  begin(work: Work): Promise<unknown>
  /** Reads the list on screen anew. */
  readShown(): Promise<void>
}

export function createDialogActs({ store: { get, set }, asker, tell, begin, readShown }: Needs) {
  /** The newest question of each kind; an answer to an older one comes too late. */
  let newest = 0
  let newestAgents = 0

  const owned = (key: string): Owned | null => {
    const rec = get().records[key]
    return rec?.own ? rec as Owned : null
  }
  const closeShare = (key: string) => {
    const { dialog } = get()
    if (dialog?.kind === 'share' && dialog.key === key) set({ dialog: null })
  }

  /** What only its owner is told about a session on the server: which colleagues may see it, who came by, whether the team stores it by itself. */
  async function readAccess(key: string): Promise<Failure | null> {
    const id = get().records[key]?.id
    if (!id) return null
    const answer = await asker.ask('session.get', { id })
    if (!answer.ok) return answer
    const details = answer.value
    set(({ records }) => {
      const before = records[key]
      // Meanwhile it may be on the server under another name, or not at all: then this answer is about what is no more.
      if (before?.id !== id) return {}
      return { records: details ? withRecords(records, [fromDetails(before, details)]) : withoutServer(records, key) }
    })
    return null
  }

  /**
   * The button of the form about sharing. A session that is on the server is read anew first, so that nothing somebody
   * changed elsewhere is undone without a word. One that is not goes there: that takes long, and is begun as a job.
   */
  async function share(key: string, form: ShareForm): Promise<Sent> {
    const wasOnServer = Boolean(get().records[key]?.id)
    const failure = await readAccess(key)
    if (failure) return { failure }
    const rec = owned(key)
    if (!rec) return null
    if (wasOnServer && !rec.id) {
      tell('warn', `「${rec.title}」已经不在服务器上了，没有保存。还要共享的话，再点一次“共享”。`)
      return null
    }
    const target = targetOf(rec)
    const checked = beforeSaving(form, target, get().people)
    if (checked.changedElsewhere.length > 0) return checked
    const request = requestOf(checked.form, target, sharingOf(get().jobs, target))
    if (request.kind === 'share') await begin(request)
    if (request.kind !== 'setAccess') return null
    const answer = await asker.ask('session.setAccess', { id: request.id, access: request.access })
    if (!answer.ok) return { failure: answer }
    await readAccess(key)
    closeShare(key)
    tell('ok', target.access.visibility === 'private' ? `已共享「${rec.title}」。` : `已保存「${rec.title}」的共享设置。`)
    void readShown()
    return null
  }

  /** The session is for its owner alone again; what becomes of it on the server, the form has said before. */
  async function stopSharing(key: string, form: ShareForm): Promise<Failure | null> {
    const rec = owned(key)
    if (!rec?.id) return null
    const target = targetOf(rec)
    const request = stopRequest(form, target)
    const answer = request.kind === 'remove' ? await asker.ask('session.remove', { id: request.id })
      : request.kind === 'setAccess' ? await asker.ask('session.setAccess', { id: request.id, access: request.access }) : null
    if (!answer || !answer.ok) return answer
    await readAccess(key)
    closeShare(key)
    tell('ok', stopped(form, target))
    void readShown()
    return null
  }

  /** Where a session about `project` could be continued. `anew`: what was read for another session is not shown meanwhile. */
  async function readWorkspaces(project: string, anew = false): Promise<void> {
    const mine = ++newest
    set(({ workspaces }) => ({ workspaces: { value: anew ? null : workspaces.value, reading: true, failure: null } }))
    const answer = await asker.ask('workspaces.list', { project })
    if (mine !== newest) return
    set(({ workspaces }) => ({ workspaces: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...workspaces, reading: false, failure: answer } }))
  }

  /** Which agents Orca can start in a workspace. What was read for another one is not shown meanwhile. */
  async function readAgents(workspaceId: string): Promise<void> {
    const mine = ++newestAgents
    set(({ agents }) => ({ agents: { value: agents.workspaceId === workspaceId ? agents.value : null, reading: true, failure: null, workspaceId } }))
    const answer = await asker.ask('workspaces.agents', { workspaceId })
    if (mine !== newestAgents) return
    set({ agents: { value: answer.ok ? answer.value : null, reading: false, failure: answer.ok ? null : answer, workspaceId } })
  }

  /**
   * Has Orca bring something of a session to the front; nothing else of the same is asked for meanwhile. Why that did not
   * work is said in the row of one that Orca alone lists, as it can only be asked for there; of any other it is said on top.
   */
  async function bringing<T>(rec: Rec, ask: () => Promise<Answer<T>>): Promise<T | null> {
    const { key, title } = rec
    set(({ showing, notShown: { [key]: _, ...notShown } }) => ({ showing: [...showing, key], notShown }))
    const answer = await ask()
    set(({ showing }) => ({ showing: showing.filter((one) => one !== key) }))
    if (answer.ok) return answer.value
    if (isOnlyListed(rec)) set(({ notShown }) => ({ notShown: { ...notShown, [key]: answer } }))
    else tell('danger', `「${title}」没有在 Orca 里打开：${answer.text}。`)
    return null
  }

  /** A session of this person's: Orca opens it first if it is closed. `way`: in what, this once; else as this person has it for all. */
  async function showInOrca(key: string, way: Way = get().opensIn): Promise<void> {
    const rec = get().records[key]
    if (!rec?.mine || get().showing.includes(key)) return
    set(({ inChats: { [key]: _, ...inChats } }) => ({ inChats }))
    const { own, workspaceId = null, agent, title } = rec
    const found = await bringing(rec, () => (own ? asker.ask('session.show', { hostId: own.hostId, sessionId: own.id, way }) : asker.ask('session.openInOrca', { workspaceId, agent: agent.kind, sessionId: sessionIdOf(rec), way })))
    if (!found) return
    set(({ inChats }) => ({ inChats: { ...inChats, [key]: found } }))
    const { tab, inSettings, open } = get()
    const isInSight = open === key || (tab === 'mine' && !inSettings)
    if (!isInSight && found.said) tell('ok', `「${title}」：${found.said}。`)
  }

  /** Goes on with a copy of a session that was found in a chat. */
  async function copyInTerminal(key: string): Promise<void> {
    const { records: { [key]: rec }, inChats: { [key]: found }, showing } = get()
    const copy = found?.copy
    if (rec && copy && !showing.includes(key)) await bringing(rec, () => asker.ask('session.copyInTerminal', copy))
  }

  /** The folder that a session is about becomes a project of Orca's; where it was missing, it is said that it is there. */
  async function addFolder(key: string): Promise<void> {
    const rec = get().records[key]
    if (!rec || get().adding.includes(key)) return
    set(({ adding, notAdded: { [key]: _, ...notAdded } }) => ({ adding: [...adding, key], notAdded }))
    const answer = await asker.ask('session.addFolder', { agent: rec.agent.kind, sessionId: sessionIdOf(rec) })
    set(({ adding }) => ({ adding: adding.filter((one) => one !== key) }))
    if (!answer.ok) return set(({ notAdded }) => ({ notAdded: { ...notAdded, [key]: answer } }))
    const said = `文件夹 ${answer.value} 加到 Orca 里了。关掉刚才那个终端，再打开它，就是聊天`
    set(({ inChats, records }) => ({
      records: { ...records, [key]: { ...records[key], noWayIn: null } },
      inChats: inChats[key]?.folder ? { ...inChats, [key]: { said, copy: null } } : inChats
    }))
  }

  return { addFolder, readAccess, share, stopSharing, readWorkspaces, readAgents, showInOrca, copyInTerminal }
}
