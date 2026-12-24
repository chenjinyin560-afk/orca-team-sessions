/** Who may do what with a message that waits: decided here and nowhere else. And why something was not done, in words. */
import { Refusal } from './http.mjs'

/** Orca's own words, where it has them. */
const REFUSED = {
  gone: '此消息已发送',
  removed: '这条已经不在排队里了',
  stale: '队列在此移动前发生了变化，请再移一次',
  changed: '你编辑时此消息已更改',
  not_editable: '此消息无法编辑',
  agreed: '会话的主人同意的就是这几个字，不能再改。要换一句的话，删掉它另写一条',
  other_words: '这条刚被改过，先看一眼现在写的是什么',
  cleaned: '这条里有去掉的密码，或者只有那台电脑上才看得到的文件夹，在这里改会把它们弄丢。可以删掉它重写，会话的主人也可以到 Orca 里改',
  waiting: '智能体正在等会话的主人批准或者回答，这时谁的话都送不进去。等他处理完再试',
  stopped: '会话的主人停止了智能体，要等他点“继续”',
  outside: '这个会话现在在 Orca 外面开着，排着的先不送，免得两边一起往一个会话里写。主人在那边关掉它以后，再试',
  elsewhere: '主人的 Orca 现在找不到这个会话的排队，过一会儿再试'
}
export const refusal = (code) => new Refusal(409, code, REFUSED[code] ?? '主人的 Orca 没有答应')

export const NOT_DONE = '这一步没有做'

/** By these, something that waits goes into the session. */
const GOES_IN = ['now', 'resume']

/** @param {import('./store.mjs').Store} store @param {(sourceId: string, then: string) => void} requireTaken see features.mjs */
export function createRules(store, requireTaken) {
  return { isOwner, mayWrite, whyNot, mayDo, requireOn, requireStill }

  /** Into the sessions of an agent that is turned off nothing more goes. What waits can be changed and taken out. */
  function requireOn({ sourceId }, needed) {
    if (GOES_IN.includes(needed)) requireTaken(sourceId, '排着的先不送进去')
  }

  function isOwner(user, session) {
    return session.ownerId === user.id
  }

  function mayWrite(userId, session) {
    return ['edit', 'owner'].includes(store.roleOf(userId, session)) && !store.findUser(userId)?.leftAt
  }

  /** Why somebody who wrote there may not any more. */
  function whyNot(userId, session) {
    if (store.findUser(userId)?.leftAt) return '你已经不在团队里'
    return store.roleOf(userId, session) ? `${session.owner} 已经改成只能看` : '这个会话不再共享给你，或者已经从服务器删掉'
  }

  /**
   * What this person may do with one message: its session's owner all with all; whoever may write there, with their own;
   * whoever may only look, nothing. A setting that has the owner agree first to what others write belongs here as well:
   * nobody but the owner may have a message go now then. So it is after the owner stopped the agent (`isStopped`).
   * @param {{ by: { id: string } | null, from?: string, text?: string | null, step?: string, goesIn?: boolean, cleaned?: boolean, fixed?: boolean, isAgreed?: boolean }} message
   *   `isAgreed`: the owner let in these very words, and whoever wrote them cannot have others go in for that
   */
  function mayDo(user, session, { by, from, text, step, goesIn, cleaned, fixed, isAgreed }, isStopped = false) {
    if (!isOwner(user, session) && !(by?.id === user.id && mayWrite(user.id, session))) return []
    if (step) return step === 'in' ? [] : ['delete']
    if (goesIn) return []
    const isFixed = fixed || (isAgreed && !isOwner(user, session))
    const all = from !== 'person' || cleaned || isFixed || text === null ? ['now', 'move', 'delete'] : ['now', 'move', 'edit', 'delete']
    return isStopped && !isOwner(user, session) ? all.filter((one) => one !== 'now') : all
  }

  /**
   * What somebody asked for is about to be done by the Orca of the session's owner, some time after they were let ask for
   * it. Throws if they may not have it done any more.
   * @param {{ id: string, hostId: string, sourceId: string }} sent the session as it was then
   * @param {object | null} card the message it is about; null for the queue as a whole @param {string} needed as in `mayDo`
   */
  function requireStill(user, sent, card, needed, isStopped) {
    // Who is not at a panel of theirs has no login that this came from: see messenger.mjs.
    const author = user.mayStill ? user.mayStill() : store.whoHas(user.token)
    if (!author || author.hasLeft) throw new Refusal(403, 'forbidden', `${author ? '你已经不在团队里' : '你的登录已经失效'}，${NOT_DONE}`)
    const session = store.getSession(sent.id)
    if (!session || !(isOwner(user, session) || mayWrite(user.id, session))) throw new Refusal(403, 'forbidden', `${session ? whyNot(user.id, session) : '这个会话已经从服务器删掉'}，${NOT_DONE}`)
    if (session.hostId !== sent.hostId || session.sourceId !== sent.sourceId) throw new Refusal(409, 'elsewhere', `${session.owner} 换了一个地方接着用这个会话，${NOT_DONE}`)
    requireOn(session, needed)
    if (card && !mayDo(user, session, card, isStopped).includes(needed)) throw refusal(isStopped ? 'stopped' : 'not_editable')
  }
}
