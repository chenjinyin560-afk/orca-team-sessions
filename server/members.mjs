/** Who is in the team: joining, signing in again, and leaving. */
import { Refusal, text } from './http.mjs'
import { LIFETIME } from './invitations.mjs'
import { INSTALL_FROM } from './joining/install-from.mjs'
import { cleanName, nameFrom } from './names.mjs'

/** For one's own other computer; what lets a colleague in, `invitations.mjs` says. */
const SELF_LIFETIME = 7 * 86_400_000
/** Whoever has a code to sign in again becomes that person, and ends their other logins: it is passed on and used right away. */
const RELOGIN_LIFETIME = 3_600_000
/** Which of these it was, nobody can tell: a code that is over is not kept. */
const BAD_CODE = '这个码不能用：可能没有粘贴完整，或者已经用过、过期、作废了。请发码给你的管理员再生成一个'

/**
 * A code for someone the team knows: to sign in again when their login is lost, or to come back when they have left.
 * Whoever gives it out decides that it goes to that person; having the same name is not enough.
 * @param {{ id: string, leftAt: number | null } | undefined} person
 */
export function codeForKnown(store, person) {
  if (!person) throw new Refusal(400, 'bad_input', '没有找到这位同事')
  return { code: store.addCode('relogin', person.id, RELOGIN_LIFETIME), hasLeft: person.leftAt !== null }
}

/** As strong as those that are made here; undefined from a plugin that has none of its own. */
function tokenFrom(value) {
  if (value !== undefined && !/^ots_[\w-]{43}$/.test(value)) throw new Refusal(400, 'bad_input', 'token 不对')
  return value
}

/** @param {{ store: import('./store.mjs').Store, invitations: ReturnType<typeof import('./invitations.mjs').createInvitations>, live: import('./live.mjs').Live, setupCode: string | null, tell: Function, noteDeed: Function, giveUp: (hostId: string) => void, leaves: ReturnType<typeof import('./leaving.mjs').createLeaving>['leaves'],
 *   requireRead: ReturnType<typeof import('./leaving.mjs').createLeaving>['requireRead'], hasPage: () => boolean }} server `hasPage`: whether there is a page now for whoever is invited, see `joining` */
export function createMembers({ store, invitations, live, setupCode, tell, noteDeed, giveUp, leaves, requireRead, hasPage }) {
  return { whose, join, invite, callOff, remove, promote, demote, relogin }

  /**
   * What a code is good for, without using it up: `new`, whoever has it is new in the team and needs a name; `known`, it is a
   * login of the one with this `id` and `name`, who may be somebody else than has it here: they are asked before it is used.
   * null: for nothing, or it is none of these, as the one that the first administrator has. `isNamed`: whether `name` is
   * theirs, by the rule for names that holds here. That somebody hears all this tells them nothing new: with the same code
   * they could sign in as that person.
   */
  function whose({ code: typed, name }) {
    const code = text(typed, 'code')
    if (invitations.find(code)) return { kind: 'new' }
    const found = store.findCode('invite', code) ?? store.findCode('relogin', code)
    if (!found) return { kind: null }
    if (!found.userId) return { kind: 'new' }
    const person = store.findUser(found.userId)
    return { kind: 'known', id: person.id, name: person.name, isNamed: typeof name === 'string' && cleanName(name) === person.name }
  }

  /**
   * Only someone new needs a name; whoever signs in again keeps theirs. `as`: whose login they have said that this is, by
   * the id, or null for somebody new. Of anybody else's nothing is done then, and the code can still be used: what it ends
   * is that person's. A plugin from before does not say it.
   *
   * `token`: what they will sign in with, which they made up themselves and keep since before they asked. So when this answer
   * is lost they are in all the same, and asked once more with the same one, they are not let in a second time.
   */
  function join({ code: typed, name, as, token: chosen }) {
    const [code, token] = [text(typed, 'code'), tokenFrom(chosen)]
    if (token && store.whoHas(token)?.hasLeft === false) return { token }
    const letIn = (userId) => ({ token: store.addToken(userId, 'app', null, token) })
    if (setupCode && !store.hasUsers() && code === setupCode) return letIn(store.addUser(nameFrom(name), true))
    const { kind, id = null, name: theirs } = whose({ code })
    if (kind && as !== undefined && as !== id) throw new Refusal(409, 'not_theirs', kind === 'known' ? `这是 ${theirs} 的登录，不是刚才确认的那个人的，所以没有登录，这个码也没有用掉。重新贴一次` : '这个码是给新成员的，不是刚才确认的那个人的，所以没有登录。重新贴一次')
    const again = store.useCode('relogin', code)
    if (again) {
      signedOut(store.findUser(again.userId))
      return letIn(again.userId)
    }
    const invitation = invitations.find(code)
    const once = invitation ? undefined : store.findCode('invite', code)
    if (!invitation && !once) throw new Refusal(403, 'bad_code', BAD_CODE)
    const called = once?.userId ? null : nameFrom(name)
    const namesake = called && store.findUserByName(called)
    if (namesake) {
      throw new Refusal(409, 'name_taken', namesake.leftAt
        ? '这个名字以前有人用过，那位同事已经离开团队。如果就是你，请管理员在“成员”里点“让他回来”；不是的话换一个名字'
        : '这个名字已经有人用了。如果就是你，请管理员在“成员”里给你“重新登录码”；不是的话换一个名字')
    }
    if (once) store.useCode('invite', code)
    if (once?.userId) return letIn(once.userId)
    const newcomer = store.addUser(called, false)
    if (invitation) invitations.cameIn(invitation.id, newcomer)
    teamChanged()
    return letIn(newcomer)
  }

  /** Whoever signs in again: nothing from before works any more, also what someone had when they left. */
  function signedOut({ id, leftAt }) {
    store.signOutEverywhere(id)
    disconnect(id)
    if (leftAt) {
      store.comeBack(id)
      store.note(id, '回到了团队')
      teamChanged()
    }
  }

  /**
   * For new colleagues, or with `self` for this person's Orca on another computer. `hasPage`: whether it can be passed on as
   * the address of a page, which can be turned off at any time. `installFrom`: where a colleague gets the plugin. `id`: of an
   * invitation, which lets in whoever has it until it is over or called off; what is for oneself works once. `many`: the plugin
   * that asks knows of such ones. One from before says of each that it works once, and cannot call it off: so it gets one that does.
   */
  function invite(user, { self, many }) {
    if (!self && !user.isAdmin) throw new Refusal(403, 'forbidden', '只有管理员能邀请新同事')
    if (self) return { code: store.addCode('invite', user.id, SELF_LIFETIME), hasPage: hasPage() }
    const { id, code } = many ? invitations.make(user.id) : { code: store.addCode('invite', null, LIFETIME) }
    noteDeed(user, '生成了一个邀请码', [])
    return { ...(id && { id }), code, hasPage: hasPage(), installFrom: INSTALL_FROM }
  }

  /** Whoever has it does not get in any more. Another administrator can have done that a moment before: then it is so already. */
  function callOff(admin, id) {
    const invitation = invitations.list().find((one) => one.id === id)
    if (invitation && invitations.callOff(id)) noteCalledOff(admin, invitation)
  }

  /** `leaver`: it was called off as they came in by it, and have it still. */
  function noteCalledOff(admin, { by }, leaver = null) {
    const why = leaver ? `，${leaver.name} 是用它进来的` : ''
    noteDeed(admin, `作废了${by.id === admin.id ? '自己' : ` ${by.name} `}发的邀请码${why}`, [{ to: [by.id], text: `作废了你发的一个邀请码${why}。还没进来的人，要重新给一个` }])
  }

  /**
   * All that they have on the server goes with them (`leaves`), in one step with this. `goes`: how much of it the administrator has read
   * that this is; where it is not that, nobody is removed. The invitations
   * that they made as an administrator are called off as well, unless `keepsInvitations`; and so is the one that they came in
   * by, unless `keepsWayIn`: whoever has it still comes back by it under another name. No other one is touched.
   */
  function remove(admin, userId, { goes, keepsInvitations = false, keepsWayIn = false }) {
    const leaver = member(userId)
    if (leaver.id === admin.id) throw new Refusal(400, 'bad_input', '要选另一位同事')
    const wayIn = keepsWayIn ? undefined : invitations.list().find(({ joined }) => joined.some(({ id }) => id === leaver.id))
    requireRead(leaver, goes)
    store.inOneStep(() => {
      store.removeUser(leaver.id)
      if (leaver.isAdmin) invitations.endCodesMadeBy(leaver.id)
      if (!keepsInvitations) invitations.callOffAllOf(leaver.id, leaver.isAdmin)
      if (wayIn) invitations.callOff(wayIn.id)
      const shared = leaves(leaver, admin)
      noteDeed(admin, `移除了 ${leaver.name}${shared > 0 ? `，他共享的 ${shared} 个会话一起删掉了` : ''}`, [{ to: [leaver.id], text: '把你移出了团队' }])
      if (wayIn) noteCalledOff(admin, wayIn, leaver)
      store.afterwards(() => disconnect(leaver.id))
      teamChanged()
    })
  }

  function promote(admin, userId) {
    const { id, name } = member(userId)
    store.setAdmin(id, true)
    noteDeed(admin, `把 ${name} 设为管理员`, [{ to: [id], text: '把你设为管理员' }])
    live.close(`user:${id}`) // it asks who it is when it comes back
    teamChanged()
  }

  /** They stay in the team as anybody else, and what only administrators do is refused from now on. Somebody always looks after the team: the last one stays it. */
  function demote(admin, userId) {
    const { id, name, isAdmin } = member(userId)
    if (!isAdmin) return // another administrator was faster
    if (store.listMembers().filter((one) => one.isAdmin).length === 1) throw new Refusal(409, 'last_admin', '你是唯一的管理员，取消以后没有人能邀请同事、管成员。先把另一位同事设为管理员')
    store.inOneStep(() => {
      store.setAdmin(id, false)
      invitations.endCodesMadeBy(id)
    })
    noteDeed(admin, id === admin.id ? '不再当管理员' : `取消了 ${name} 的管理员身份`, [{ to: [id], text: '取消了你的管理员身份' }])
    live.close(`user:${id}`)
    teamChanged()
  }

  /** Using the code ends that person's other sign-ins, so it cannot be done behind their back. */
  function relogin(admin, userId) {
    const person = store.findUser(userId)
    const { code, hasLeft } = codeForKnown(store, person)
    invitations.noteMaker(code, admin.id)
    noteDeed(admin, hasLeft ? `让 ${person.name} 回来，生成了登录码` : `给 ${person.name} 生成了重新登录的邀请码`, hasLeft ? [] : [
      { to: [person.id], text: `给你生成了重新登录的邀请码。用了它，你现在的登录都会失效；如果你没有要过，请问一下 ${admin.name}` }
    ])
    return { code }
  }

  /** Everybody may have the members on screen, or the people to share with, and some have other sessions now. */
  function teamChanged() {
    tell(store.listUsers().map(({ id }) => id), 'sessions')
  }

  function member(id) {
    const found = store.listMembers().find((person) => person.id === id)
    if (!found) throw new Refusal(400, 'bad_input', '要选一位还在团队里的同事')
    return found
  }

  /** Their Orcas and their computers. */
  function disconnect(userId) {
    live.close(`user:${userId}`)
    for (const { id } of store.hostsOf(userId)) giveUp(id)
  }
}
