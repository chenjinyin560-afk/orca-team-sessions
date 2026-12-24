/**
 * What can be done about a session, a person or a computer, for every place that offers it: a button takes its name, what
 * it does and what it says meanwhile from here, so that no two places come to call one thing by two names.
 */
import { isClaude } from '../../agents'
import type { Computer } from '../../protocol'
import type { App } from '../acts'
import { doingWords, goingOn } from './jobs'
import { hasOwnOrca } from './own-computers'
import { EVERY_ONE } from './own-view'
import { isOnlyListed, isShared, type Rec } from './records'
import { passedOnWords } from './shared-with'
import { isOpen } from './states'
import { COPY } from './take-over-form'
import { isAsking, waitsHint } from './waiting'
import { whyNotOpened } from './what-is-listed'

/** `going`: what is said while it goes on, when it cannot be asked for again; '' while it does not. `hint`: what it does, for who points at its button. */
export type Offer = { name: string; act: () => void; going: string; hint?: string }

/** Who may see a session of one's own. */
export function sharing({ state, acts }: App, rec: Rec): Offer {
  const uploading = rec.own && goingOn(state.jobs, 'share', `${rec.own.hostId}/${rec.own.id}`)
  return { name: isShared(rec) ? '共享设置' : '共享', act: () => acts.openDialog({ kind: 'share', key: rec.key }), going: uploading ? doingWords(uploading) : '' }
}

/** A copy of a session's conversation, to go on with by oneself. */
export const copying = ({ acts }: App, { key }: Rec): Offer => ({ ...COPY, act: () => acts.openDialog({ kind: 'takeOver', key }), going: '' })

/**
 * One's own session in Orca itself, which opens it if it is closed; null where Orca cannot do that from here. It is
 * offered before a copy, which is seldom what is wanted there. One that Orca alone lists opens nowhere else, so that its
 * name need not say where; whether there is a way at all, `whyNotOpened` knows.
 */
export function showing({ state, acts }: App, rec: Rec): Offer | null {
  const { key, here } = rec
  // What a program ran on another computer, only that one's Orca can open.
  if (isOnlyListed(rec) ? passedOnWords(rec) !== '' : !here) return null
  const act = () => void acts.showInOrca(key)
  const isGoing = state.showing.includes(key)
  if (isOpen(rec.state)) return { name: '转到', hint: '这个会话正开着，转到它那里', act, going: isGoing ? '正在转到…' : '' }
  // One that the panel can read opens here as well: that is its 打开.
  return { name: rec.canOpen ? '在 Orca 里打开' : '打开', hint: '在 Orca 里打开这个会话', act, going: isGoing ? '正在打开…' : '' }
}

/** Of one's own session that Orca cannot open from here: on which computer it is; '' of every other one. */
export function whereElse({ state }: App, { own, here }: Rec): string {
  if (!own || here !== false) return ''
  const name = state.computers.value?.find(({ hostId }) => hostId === own.hostId)?.name
  return `它在你的另一台电脑${name ? `「${name}」` : ''}上，到那边打开`
}

/** What can be done with a session of one's own, for its row in 我的 once that is unfolded: what is not there now is left out. */
export function offersOf(app: App, rec: Rec): Offer[] {
  const open = { name: '打开', act: () => app.acts.openSession(rec.key), going: '' }
  return [(whyNotOpened(rec) ? null : showing(app, rec)) ?? (rec.canOpen ? open : null), rec.own && sharing(app, rec), rec.canOpen && copying(app, rec)].filter((one) => Boolean(one)) as Offer[]
}

/**
 * The other way than the one that this person has for all sessions, this once. Null for one that is open, which `showing`
 * goes to wherever that is, and for one that is known to be in a chat: of that only a copy goes on in a terminal.
 */
export function showingElsewhere(app: App, rec: Rec): Offer | null {
  const { state, acts } = app
  const show = showing(app, rec)
  if (!show || isOpen(rec.state) || state.inChats[rec.key]?.copy) return null
  const way = state.opensIn === 'chat' ? 'terminal' : 'chat'
  return { ...show, name: way === 'chat' ? '在聊天里打开' : '在终端里打开', act: () => void acts.showInOrca(rec.key, way) }
}

/**
 * One's own session whose agent waits for its owner: to where it runs, as that is answered in Orca alone, which takes it
 * for a chat only from its own window or a paired phone. null where Orca cannot get there from here.
 */
export function confirming(app: App, rec: Rec): Offer | null {
  if (!rec.mine || rec.state !== 'waiting') return null
  const goTo = rec.isAt && { act: () => void app.acts.goToWaiting(rec.key), going: '' }
  const show = goTo ?? (whyNotOpened(rec) ? null : showing(app, rec))
  return show && { ...show, name: isAsking(rec.doing) ? '去回答' : isClaude(rec.agent) ? '去批准' : '去看看', hint: waitsHint(rec) }
}

/** A copy, in a terminal, of a session that is in one of Orca's chats; null unless it was opened or found there, and where Orca does not do that with its agent. */
export function continuing({ state, acts }: App, { key }: Rec): Offer | null {
  if (!state.inChats[key]?.copy) return null
  return { name: '在终端里接着聊', hint: '开一个终端，接着聊它的一份副本；原来的聊天不变', act: () => void acts.copyInTerminal(key), going: state.showing.includes(key) ? '正在打开…' : '' }
}

/** The last part of a folder's name, which people know it by. */
const lastOf = (folder: string) => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? folder

/** The folder of a session becomes a project of Orca's, so that there is a chat for it. */
export function addingFolder({ state, acts }: App, { key }: Rec, folder: string): Offer {
  return { name: `把文件夹 ${lastOf(folder)} 加到 Orca`, hint: folder, act: () => void acts.addFolder(key), going: state.adding.includes(key) ? '正在加…' : '' }
}

/** What the dialog about sharing calls it, where it is asked once more before it is done. */
export const STOP_SHARING = '停止共享'

/** The sessions of one person only, or everybody's again where only theirs are listed. */
export function onlyOf({ state, acts }: App, { id, name }: { id: string; name: string }): Offer {
  const isChosen = state.narrowing.ownerId === id
  return { name: isChosen ? '看所有人的会话' : `只看 ${name} 的会话`, act: () => acts.listOnly({ ownerId: isChosen ? undefined : id }), going: '' }
}

const CLEAR = '清除筛选'
/** Every filter off, of the team's list and of 我的; the words searched for stay. */
export const clearingOwn = ({ state, acts }: App): Offer => ({ name: CLEAR, act: () => acts.viewOwn({ ...EVERY_ONE, words: state.ownView.words }), going: '' })
export const clearing = ({ acts }: App): Offer => (
  { name: CLEAR, act: () => acts.narrow({ ownerId: undefined, project: undefined, agent: undefined, running: undefined, everyones: undefined }), going: '' }
)

/**
 * This computer is connected by the plugin itself, unless its owner joined without; the others through a workspace that
 * Orca has open there. One that was connected keeps its system account until it is disconnected, also while it is not
 * connected. One with an Orca of its own connects by itself as soon as that runs: it can only be given up, once it is
 * there no longer. What cannot be done about it is null: without a folder
 * of it open in Orca there is no way there.
 */
export function offersFor(computer: Computer, { state, acts }: App): Record<'connect' | 'disconnect' | 'update', Offer | null> {
  const { place, hostId, name, online, outdated, needsFolder } = computer
  const isReached = place !== 'local' && !hasOwnOrca(computer)
  const connecting = goingOn(state.jobs, 'connect', place)
  const connect = () => void acts.begin({ kind: 'connect', title: name, place })
  const isDisconnecting = state.settings.doing.includes(`disconnect ${place}`)
  return {
    connect: !online && !needsFolder && (isReached || !state.status.value!.connects) ? { name: '连接', act: connect, going: connecting ? doingWords(connecting) : '' } : null,
    disconnect: hostId && (isReached || (hasOwnOrca(computer) && !online)) ? { name: '断开', hint: '断开后，这个系统账号可以给别的同事连接', act: () => acts.openDialog({ kind: 'disconnect', place }), going: isDisconnecting ? '正在断开…' : '' } : null,
    update: outdated ? { name: '更新', hint: '重新连接一次，换成新版程序；会话不受影响', act: connect, going: connecting ? '正在更新…' : '' } : null
  }
}
