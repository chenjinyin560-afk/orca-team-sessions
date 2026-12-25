/**
 * What the dialogs about one session, and the buttons that lead to them, ask the worker for: who may see a session of
 * one's own, where and with which agent a session can go on, and to show one in Orca. What is read goes into the records
 * and the store, like everything else that is read; a dialog keeps only what was changed in it.
 */
import type { Answer, Asking, Change, Counted, Failure, InChat, Job, Model, Shared, Work } from '../../protocol'
import type { Asker } from '../ask'
import { paced, type Clock } from '../clock'
import { handOver } from '../hand-over'
import { fromDetails, isOnlyListed, isCalled, sessionIdOf, sharedKeyOf, withoutServer, withRecords, type Rec } from '../logic/records'
import { beforeSaving, requestOf, sharingOf, stopped, stopRequest, type ShareForm, type Target } from '../logic/share-form'
import type { LastCopy } from '../logic/take-over-form'
import type { OffServer } from '../off-server'
import { unsharedIn } from '../../unshared'
import { pageIn } from '../shell/pages'
import type { Notice, Read, State, Store } from '../store'

/** A session in this person's own files. */
export type Owned = Rec & { own: NonNullable<Rec['own']> }

/** What the form about sharing goes by, as the record has it now. */
export function targetOf({ agent, title, own, id, stored, visibility, role = 'view', grants = [], envMissing }: Owned): Target {
  return { agent, title, hostId: own.hostId, sessionId: own.id, sharedId: id, stored, access: { visibility, role, grants }, envMissing }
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
  return dialog.kind === 'takeOver' && work.kind === 'takeOver' && isCalled(rec, work.id) && job.state === 'failed'
}

/** The copy that the open dialog asked for is open in its workspace: there is nothing more to choose there. */
export function endsDialog({ dialog, records }: State, { work, state }: Job): boolean {
  const rec = dialog?.kind === 'takeOver' ? records[dialog.key] : undefined
  return rec !== undefined && work.kind === 'takeOver' && state === 'done' && isCalled(rec, work.id)
}

/**
 * How pressing the form's button went, as far as the form goes on from it. `changedElsewhere`: what its owner changed
 * here was changed elsewhere meanwhile; having read that, the next press sends `form`. null: it was sent.
 */
export type Sent = { failure: Failure } | { form: ShareForm; changedElsewhere: string[] } | null

/** Something that was left alone here was decided anew; it can have been the last press here, if nobody heard how that went. */
const DECIDED_ELSEWHERE = '给谁看、能做什么，刚刚改过，可能是在另一个窗口里。这次还没有保存，这里已经换成现在的样子。'

/** While the dialog about sharing is open, what it shows is read anew this often at most. */
const FOLLOW_EVERY = 3_000

type Needs = {
  store: Store
  asker: Asker
  clock: Clock
  tell(tone: Notice['tone'], text: string): void
  begin(work: Work): Promise<unknown>
  offServer: OffServer
  /** The server has this session no longer: says what did not arrive in it. */
  tellOfWords(id: string): void
  /** Reads the list on screen anew. */
  readShown(): Promise<void>
}

export function createDialogActs({ store: { get, set }, asker, clock, tell, begin, offServer: { goesOn, stopsHere }, tellOfWords, readShown }: Needs) {
  /** The newest question of each kind; an answer to an older one comes too late. */
  let newest = 0
  let newestAgents = 0

  const owned = (key: string): Owned | null => {
    const rec = get().records[key]
    return rec?.own ? rec as Owned : null
  }
  /** Once it is shared, or is no longer, a session goes by another key, see own-keys.ts. */
  const closeShare = (key: string) => {
    const { dialog } = get()
    if (dialog?.kind === 'share' && sharedKeyOf(dialog.key) === sharedKeyOf(key)) set({ dialog: null })
  }

  /** What only its owner is told about a session on the server: which colleagues may see it, and whether the team stores it by itself. */
  async function readAccess(key: string): Promise<Failure | null> {
    const id = get().records[key]?.id
    if (!id) return null
    const answer = await asker.ask('session.get', { id })
    if (!answer.ok) return answer
    const details = answer.value
    const before = get().records[key]
    // Meanwhile it may be on the server under another name, or not at all: then this answer is about what is no more.
    if (before?.id !== id) return null
    if (!details) tellOfWords(id) // before it is known by another name
    if (!details && goesOn(key)) return null
    set(({ records }) => ({ records: details ? withRecords(records, [fromDetails(before, details)]) : withoutServer(records, key) }))
    return null
  }

  /** null: its computer did not say. */
  async function readAsking({ hostId, id }: Owned['own']): Promise<Asking | null> {
    const answer = await asker.ask('session.asking', { hostId, sessionId: id })
    return answer.ok ? answer.value : null
  }

  /** null: its computer did not say. */
  async function readCode({ hostId, id }: Owned['own']): Promise<Counted | null> {
    const answer = await asker.ask('session.code', { hostId, sessionId: id })
    return answer.ok ? answer.value : null
  }

  /** What the open dialog about sharing goes by, read anew; what was chosen in it stays. */
  const refreshSharing = paced(clock, FOLLOW_EVERY, () => {
    const { dialog } = get()
    if (dialog?.kind === 'share') void readAccess(dialog.key)
  })
  /** Something changed at the worker: who may see it may not be what the open dialog about sharing says any more. */
  function followSharing(change: Change): void {
    if (get().dialog?.kind !== 'share') return
    if (change.what === 'sessions' && change.mine) refreshSharing()
  }

  /**
   * The button of the form about sharing. A session that is on the server is read anew first, and the server takes it only
   * on top of what was read: nothing that was decided elsewhere is undone without a word, also not a moment ago. One that is
   * not goes there: that takes long, and is begun as a job.
   */
  async function share(key: string, form: ShareForm): Promise<Sent> {
    const before = get().records[key]
    const wasOnServer = Boolean(before?.id)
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
    if (before?.decision !== undefined && rec.decision !== before.decision) return { form: checked.form, changedElsewhere: [DECIDED_ELSEWHERE] }
    const request = requestOf(checked.form, target, sharingOf(get().jobs, target))
    if (request.kind === 'share') await begin(request)
    if (request.kind !== 'setAccess') return null
    const answer = await asker.ask('session.setAccess', { id: request.id, access: request.access, ...(rec.decision !== undefined && { decision: rec.decision }) })
    if (!answer.ok) return { failure: answer }
    const notRead = await readAccess(key)
    if (answer.value === 'changed') {
      const now = owned(key)
      if (notRead || !now) return notRead && { failure: notRead }
      const again = beforeSaving(checked.form, targetOf(now), get().people)
      return { form: again.form, changedElsewhere: again.changedElsewhere.length > 0 ? again.changedElsewhere : [DECIDED_ELSEWHERE] }
    }
    closeShare(key)
    tell('ok', target.access.visibility === 'private' ? `已共享「${rec.title}」。` : `已保存「${rec.title}」的共享设置。`)
    void readShown()
    return null
  }

  /** The session is for its owner alone again; what becomes of it on the server, the form has said before. */
  async function stopSharing(key: string): Promise<Failure | null> {
    const rec = owned(key)
    if (!rec?.id && !rec?.stored) return null
    const target = targetOf(rec)
    const request = stopRequest(target)
    if (request.kind !== 'remove' && request.kind !== 'setAccess') return null
    stopsHere(request.id, true)
    const answer = request.kind === 'remove' ? await asker.ask('session.remove', { id: request.id, ...(request.ifPrivate && { ifPrivate: true }) })
      : await asker.ask('session.setAccess', { id: request.id, access: request.access })
    // Where the answer alone was lost, it is known all the same that it is not there any more.
    const isGone = rec.id !== null && !Object.values(get().records).some(({ id }) => id === rec.id)
    if (!answer.ok && !isGone) {
      stopsHere(request.id, false)
      void readAccess(key) // it may be another one than what was asked about
      return answer
    }
    await readAccess(key)
    closeShare(key)
    tell('ok', stopped(target))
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
   * The keyboard follows there. @returns what is to be said of it all the same
   */
  async function bringing(rec: Rec, ask: () => Promise<Answer<InChat | null>>): Promise<InChat | null> {
    const { key, title, own } = rec
    set(({ showing, notShown: { [key]: _, ...notShown } }) => ({ showing: [...showing, key], notShown }))
    const asked = ask()
    // On another computer nobody knows for a while that it is open: asked again, Orca might open it a second time.
    const isHere = !own || unsharedIn(rec.ownId ?? '')?.hostId === null || own.hostId === get().computers.value?.find(({ place }) => place === 'local')?.hostId
    if (isHere) void handOver(clock, asked.then(({ ok }) => ok), ask)
    const answer = await asked
    set(({ showing }) => ({ showing: showing.filter((one) => one !== key) }))
    if (answer.ok) return answer.value
    if (isOnlyListed(rec)) set(({ notShown }) => ({ notShown: { ...notShown, [key]: answer } }))
    else tell('danger', `「${title}」没有在 Orca 里打开：${answer.text}。`)
    return null
  }

  /** A session of this person's: Orca opens it first if it is closed, in a chat, or in a terminal what it has no chat for. */
  async function showInOrca(key: string): Promise<void> {
    const rec = get().records[key]
    if (!rec?.mine || get().showing.includes(key)) return
    set(({ inChats: { [key]: _, ...inChats } }) => ({ inChats }))
    const { own, workspaceId = null, agent, title } = rec
    const found = await bringing(rec, () => (own ? asker.ask('session.show', { hostId: own.hostId, sessionId: own.id }) : asker.ask('session.openInOrca', { workspaceId, agent: agent.kind, sessionId: sessionIdOf(rec) })))
    if (!found) return
    set(({ inChats }) => ({ inChats: { ...inChats, [key]: found } }))
    const { tab, inSettings, open } = get()
    const isInSight = open === key || (pageIn(get()) === 'sessions' && tab === 'mine' && !inSettings)
    if (!isInSight && found.said) tell('ok', `「${title}」：${found.said}。`)
  }

  /** Why a press on its row did nothing, where no way leads to it from here. */
  const sayNotOpened = (key: string, why: string) => set(({ notShown }) => ({ notShown: { ...notShown, [key]: { ok: false, kind: 'failed', text: why } } }))

  /** To where Orca said that one waits for this person, on a computer whose program cannot be asked. */
  async function goToWaiting(key: string): Promise<void> {
    const rec = get().records[key]
    if (!rec?.isAt) return
    const answer = await asker.ask('session.goTo', { ...rec.isAt, agent: rec.agent.kind, sessionId: sessionIdOf(rec) })
    if (answer.ok) return
    tell('warn', `没有转到「${rec.title}」：${answer.text}。`)
    void readShown()
  }

  /** Which models an agent can be started with in a workspace. Asked for once: whoever looks again while that is not known, or known, has the same; after a failure it is asked for anew. */
  async function readModels(workspaceId: string, agent: string): Promise<void> {
    const key = `${agent} ${workspaceId}`
    const now = get().models[key]
    if (now?.reading || now?.value) return
    const put = (models: Read<Model[]>) => set((state) => ({ models: { ...state.models, [key]: models } }))
    put({ value: null, reading: true, failure: null })
    const answer = await asker.ask('workspaces.models', { workspaceId, agent })
    put(answer.ok ? { value: answer.value, reading: false, failure: null } : { value: null, reading: false, failure: answer })
  }

  /** What does not come along with a session, by what the worker knows it by; null where nobody can say. */
  async function readLeftBehind(id: string): Promise<void> {
    const answer = await asker.ask('session.leftBehind', { id })
    set(({ leftBehind }) => ({ leftBehind: { ...leftBehind, [id]: answer.ok ? answer.value : null } }))
  }

  return {
    readLeftBehind, readModels, keepLastCopy: (lastCopy: LastCopy) => set({ lastCopy }),
    readAccess, readAsking, readCode, refreshSharing, followSharing, share, stopSharing, readWorkspaces, readAgents, showInOrca, sayNotOpened, goToWaiting
  }
}
