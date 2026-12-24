/** The work of a session goes from one person to another: it is given, taken, gone on with in a copy, given back and taken in; and what somebody left behind is gone through. */
import { sourceOf } from '../../agents'
import { saidBy, type Handing } from '../../hand-to-session'
import type { Shared, TakenOver } from '../../protocol'
import type { InboxItem, LeftSession, Pass, PassStep } from '../../session-circle/protocol'
import { opened as emptyForm, toTakeOver, type TakeOverForm } from '../logic/take-over-form'
import type { Rec } from '../logic/records'
import type { State } from '../store'
import type { Base, Needs } from './base'
import { jobEnded } from './job-ended'
import { passOf, type GoesOn } from './state'

const PUT_IN_BOX = '写好在框里了，看一眼再发送'

/** What a colleague said about a hand-over, as the server has it by now. */
type Said = Partial<Pass> & { stays?: boolean; permit?: string }
type Copying = NonNullable<ReturnType<typeof toTakeOver>>
type Around = { readInbox: () => Promise<void>; away: (items: InboxItem[]) => void; handToSession: (handing: Handing) => Promise<boolean>; showInBox: (about: string) => Promise<void> }

export function createPassingActs({ store, asker, clock, tell, begin, openSession, readWorkspaces, readAgents }: Needs, { get, set, openDialog, closeDialog, recOf, doing }: Base, { readInbox, away, handToSession, showInBox }: Around) {
  const step = (pass: string, which: PassStep, then?: (said: Said) => void) => doing(`${which} ${pass}`, () => asker.ask('session-circle.step', { id: pass, step: which }), then)

  const did = (work: Parameters<typeof jobEnded>[1]) => jobEnded({ store, begin }, work)

  /** One that is only on this computer goes to the server with it: that takes a moment, and is a job as every sharing. The server opens it to the colleague and gives them the work in one step. */
  async function passOn(key: string, { to, words, goes }: { to: { id: string; name: string }; words: string; goes: string[] }): Promise<void> {
    const rec = store.get().records[key]
    const what = `pass ${key}`
    if (!rec || get().doing.includes(what)) return
    const passed = () => {
      away(get().inbox.filter(({ kind, sessionId }) => kind === 'pass-refused' && sessionId === rec.id))
      void readInbox()
      closeDialog()
      tell('ok', `交给 ${to.name} 了。他接手、做完，都会告诉你。`)
    }
    if (rec.id) return void await doing(what, () => asker.ask('session-circle.pass', { id: rec.id!, userId: to.id, words, goes }), passed)
    if (!rec.own) return tell('danger', '这个会话插件读不到，交不出去。在 Orca 里打开它，再试一次。')
    set(({ doing: now }) => ({ doing: [...now, what] }))
    const ended = await did({
      kind: 'share', title: rec.title, hostId: rec.own.hostId, sessionId: rec.own.id,
      access: { visibility: 'people', role: 'view', grants: [{ userId: to.id, role: 'view' }], pass: { userId: to.id, words, goes } }
    })
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }))
    if (ended?.state !== 'done') return // why is told on top, as of every sharing
    const { id, passId } = ended.result as Shared
    // Where the answer was lost, the server tells whether the work of it went to them as well.
    if (id && !passId) await readInbox()
    if (id && (passId || passOf(get(), id))) passed()
    else if (id) tell('warn', `「${rec.title}」共享给 ${to.name} 了，但没有交出去：他还不知道要接着做。再点一次“交给同事”。`)
    else tell('warn', `「${rec.title}」还没有交出去，也没有给他看：点“共享”看一眼要先确认什么，弄好了再交。`)
  }

  /** In one copy, whichever computer this is: where there is one already, that is opened. */
  async function goOn(pass: Pass): Promise<void> {
    if (pass.sourceId) return showCopy(pass)
    const { id, sessionId, title, from, words } = pass
    await copyAndHand(sessionId, title, { about: `pass ${id}`, words: '接着做没做完的，要做什么在下面。', said: saidBy(from.name, words), asks: words, pass: id })
  }

  function showCopy({ sourceId, copyId, title }: Said): void {
    const own = Object.values(store.get().records).find((rec) => rec.mine && rec.own?.id === sourceId)
    const key = own?.key ?? copyId
    if (key) openSession(key)
    else tell('warn', `「${title}」你已经在接着做了。到“我的”里找那个会话；做完了，在“待办”里也能点“交回”。`)
  }

  /** The server lets one computer make the copy. @returns null where it did not, which is told */
  const take = (pass: string): Promise<Said | null> => new Promise((resolve) => void step(pass, 'take', resolve).then((isTaken) => {
    if (!isTaken) resolve(null)
  }))

  /** The sessions of somebody who left of which there is a copy here, and the server has not heard that yet. */
  const copied = new Set<string>()
  const isLeftNoMore = (id: string) => set(({ left }) => ({ left: left.filter((one) => one.id !== id) }))

  /** It counts as gone on with once there is a copy. Where that is not noted at the server, its row stays, and a press there makes no other one. */
  function goOnLeft(session: LeftSession): void {
    const { id, title } = session
    if (copied.has(id)) return void sayOfLeft(session, 'taken').then((isNoted) => isNoted && copied.delete(id))
    if (get().doing.includes(`left ${id}`)) return
    set(({ doing: now }) => ({ doing: [...now, `left ${id}`] }))
    void copyAndHand(id, title, { about: `left ${id}`, words: '接着上面没做完的做。先说一下做到哪了，还差什么。', left: id }).finally(() => set(({ doing: now }) => ({ doing: now.filter((one) => one !== `left ${id}`) })))
  }

  /** @returns whether the server has it */
  const sayOfLeft = ({ id }: LeftSession, what: 'taken' | 'done' | 'back') => doing(`left ${id}`, () => asker.ask('session-circle.decideLeft', { id, what }), () => what !== 'back' && isLeftNoMore(id))

  function copyOfLeft(left: string, title: string, { notNoted }: TakenOver): void {
    if (!notNoted) return isLeftNoMore(left)
    copied.add(left)
    tell('warn', `「${title}」已经复制好了，但没能记下你接手了：${notNoted}。它还在留下的会话里，再点一次“接着做”只是重新记一次，不会再复制。`)
  }

  /** Nothing is to be done about these; which can have been pressed by mistake. */
  async function putLeftAway(sessions: LeftSession[]): Promise<void> {
    const areNoted = await Promise.all(sessions.map((one) => sayOfLeft(one, 'done')))
    const over = sessions.filter((_, at) => areNoted[at])
    if (over.length > 0) tell('ok', over.length === 1 ? `「${over[0].title}」不用管了。` : `${over.length} 个会话都不用管了。`, { name: '撤销', act: () => void bringLeftBack(over) })
  }

  async function bringLeftBack(sessions: LeftSession[]): Promise<void> {
    await Promise.all(sessions.map((one) => sayOfLeft(one, 'back')))
    await readInbox()
  }

  /**
   * Goes on with a colleague's work: a copy of the session, with what this person chose for copies the last time. By itself
   * only an exact one on this computer is made, in which nobody says anything before this person does. An agent that begins
   * anew begins at once, with what the colleague wrote: so 复制会话 shows that first, with all of it filled in.
   */
  async function copyAndHand(sessionId: string, title: string, goesOn: GoesOn): Promise<void> {
    const going = `go ${sessionId}`
    if (get().doing.includes(going)) return
    openSession(sessionId)
    set(({ doing: now }) => ({ doing: [...now, going] }))
    await copyThere(sessionId, title, goesOn).finally(() => set(({ doing: now }) => ({ doing: now.filter((one) => one !== going) })))
  }

  async function copyThere(sessionId: string, title: string, goesOn: GoesOn): Promise<void> {
    const rec = await untilRead(sessionId)
    if (!rec) return tell('warn', `「${title}」现在打不开。等一会儿在“团队”里找到它，点“复制会话”接着做。`)
    const { work, form } = await guess(rec)
    if (work) return copyAs(work, goesOn)
    store.set({ dialog: { kind: 'takeOver', key: rec.key, goesOn: { ...goesOn, form } } })
  }

  /**
   * Makes the copy, of what was guessed or of what was chosen in 复制会话. What is still to do, an agent that begins anew is
   * told with the record; for an exact copy the worker puts it into the box, also when the panel is closed by then. What became of the copy itself is told on top, as of every one.
   */
  async function copyAs(work: Copying, { about, words, said, asks, pass, left }: GoesOn): Promise<void> {
    const taken = pass ? await take(pass) : undefined
    if (taken === null) return
    if (taken && !taken.permit) {
      closeDialog()
      return showCopy(taken)
    }
    void readInbox()
    // Into a copy on another computer nothing can be put from here, as only this person has it: the dialog says so.
    const isExactHere = work.gets === 'exact' && isHere(work.workspaceId)
    const says = isExactHere ? { says: { about, words, ...(said && { along: [said] }) } } : {}
    const ended = await did({ ...work, ...says, ...(asks && { asks }), ...(taken && { pass: { id: pass!, permit: taken.permit! } }), ...(left && { left }) })
    if (ended?.state !== 'done') return
    if (left) copyOfLeft(left, work.title, ended.result as TakenOver)
    if (isExactHere) await showInBox(about)
  }

  async function untilRead(sessionId: string): Promise<Rec | undefined> {
    for (let tries = 0; tries < 20 && !recOf(sessionId); tries++) await new Promise<void>((resolve) => { clock.later(500, resolve) })
    return recOf(sessionId)
  }

  const isHere = (workspaceId: string) => Boolean(store.get().workspaces.value?.find(({ id }) => id === workspaceId)?.here)

  /** @returns `work`: null where this person is to look first; `form`: as far as it can be guessed what they want */
  async function guess(rec: Rec): Promise<{ work: Copying | null; form: Partial<TakeOverForm> }> {
    await readWorkspaces(rec.project)
    const state = store.get()
    const session = { id: rec.id!, title: rec.title, project: rec.project, branch: rec.branch, owner: rec.owner, mine: rec.mine, ownerLeft: rec.ownerLeft, agent: rec.agent }
    const known = (now: State) => ({
      choices: now.workspaces.value ?? [], agents: now.agents.value, agentsFailure: now.agents.failure?.text, connected: true, last: now.lastCopy, modelsOf: () => null
    })
    const place = toTakeOver(emptyForm(), session, { ...known(state), agents: [{ ...rec.agent, isDefault: true }] })?.workspaceId
    if (!place) return { work: null, form: {} }
    await readAgents(place)
    const work = toTakeOver({ ...emptyForm(), workspaceId: place }, session, known(store.get()))
    if (work?.gets === 'exact' && isHere(place)) return { work, form: {} }
    return { work: null, form: { workspaceId: place, ...(work?.gets === 'exact' && { gets: 'latest' }) } }
  }

  function giveBack(pass: Pass, line: string, branch: string): void {
    void doing(`giveBack ${pass.id}`, () => asker.ask('session-circle.giveBack', { id: pass.id, line, branch }), () => {
      closeDialog()
      tell('ok', `交回了，${pass.back.name} 会收到。`)
      void readInbox()
    })
  }

  /**
   * What a colleague gave back goes into the box of the session it came from: whether its agent hears of it, its owner says.
   * Only once it is kept there is it taken in at the server. Until then the row stays, and a second press finds the same in the box.
   */
  async function takeIn({ id, sessionId, to, line, branch }: Pass): Promise<void> {
    const what = `takeIn ${id}`
    if (get().doing.includes(what)) return
    set(({ doing: now }) => ({ doing: [...now, what] }))
    const answer = await asker.ask('session.get', { id: sessionId })
    const session = answer.ok ? answer.value : null
    const isThere = session?.hostId && session.sourceId ? await handToSession({
      about: `back ${id}`, title: session.title, words: `${to.name} 接着做完了，交回来的结果在下面。`, along: [saidBy(to.name, `${line}${branch ? `\n分支：${branch}` : ''}`)],
      into: { session: { workspaceId: null, agent: session.agent.kind, sessionId: sourceOf(session.sourceId).id, title: session.title, hostId: session.hostId } }
    }) : false
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }))
    if (!isThere) return tell('warn', '还没有收下：没能把结论放进原来会话的框里。等一会儿再点一次；不用告诉那边的 AI，就点“知道了”。')
    if (!await step(id, 'accept')) return void readInbox() // it stands in the box, and in 待办 as well until the server knows
    tell('ok', `收下了。${PUT_IN_BOX}，这个会话的 AI 就知道了。`)
    void readInbox()
  }

  /** To somebody else than whoever could not take it: what was said the last time stands there again. */
  async function passAgain(item: InboxItem, words: string): Promise<void> {
    const sessionId = item.sessionId!
    if (!recOf(sessionId)) openSession(sessionId)
    const rec = await untilRead(sessionId)
    if (rec) openDialog({ kind: 'pass', key: rec.key, words })
    else tell('warn', '那个会话现在打不开，等一会儿再点一次。')
  }

  return {
    passOn: (key: string, how: Parameters<typeof passOn>[1]) => void passOn(key, how),
    recall: (pass: Pass) => void step(pass.id, 'recall', ({ stays }) => {
      tell('ok', stays ? `收回来了。${pass.to.name} 仍然看得到这个会话：本来就共享给他，或者你后来又改过共享。` : '收回来了。')
      void readInbox()
    }),
    poke: (pass: Pass) => void step(pass.id, 'poke', () => {
      tell('ok', `提醒 ${pass.to.name} 了。`)
      void readInbox()
    }),
    refusePass: (pass: Pass) => void step(pass.id, 'refuse', () => {
      tell('ok', `告诉 ${pass.back.name} 了。`)
      void readInbox()
    }),
    passAgain: (item: InboxItem, words: string) => void passAgain(item, words), copyAs,
    goOn: (pass: Pass) => void goOn(pass), giveBack, goOnLeft, putLeftAway: (sessions: LeftSession[]) => void putLeftAway(sessions), takeIn: (pass: Pass) => void takeIn(pass),
    /** It was read, and the session's agent need not hear of it. */
    putGivenAway: (pass: Pass) => void step(pass.id, 'accept', () => void readInbox())
  }
}
