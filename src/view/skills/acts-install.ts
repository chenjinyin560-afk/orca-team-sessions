/**
 * Onto this person's computers and off them. For whom, where and on which computers is always seen before it is done, with
 * what would run and what is in the way. What is taken away or replaced can be had back.
 */
import { goneWords, othersKeepIt } from '../../../host/mcp/gone-words.mjs'
import type { How, InstalledNow, Kind, OnComputer, TeamSkill } from '../../skills/protocol'
import type { Base } from './acts-base'
import { isServer, KINDS, kindOf, localOf, sharedIn, type Local, type Shared } from './state'

/** `from`: the agent and the workspace of the session that this is done from; they stand in front. `isMoving`: it is here already, and is to be for other agents or somewhere else from now on. */
export type InstallAbout = { id: string; how: How; from?: { agent?: string; workspaceId?: string }; isMoving?: boolean }
/** Several at once: those that somebody has to look at first, or fill in something for. */
export type ManyAbout = { ids: string[]; done: string[] }
/** How it went with one of several. `done`: of a server, what became of it on each computer. */
export type Went = { isThere: boolean; done?: InstalledNow[] }
/** A newer version that somebody has to look at first. `rest`: those that come after it. */
export type UpdateAbout = { id: string; rest?: { kind: Kind; id: string }[] }

export function createInstallActs({ get, set, ask, tell, around, say, during, notAsSeen, told, howNow }: Base) {
  const openInstall = (one: Shared, more: Partial<InstallAbout> = {}) => around.openPageDialog('skills', kindOf(one) === 'mcp' ? 'addServer' : 'install', { id: one.id, how: howNow(), ...more } satisfies InstallAbout)

  /** For whoever keeps their own of the same name as well: what the colleague's is called then. '' when that cannot be found out. */
  async function freeName(id: string, name: string, how: How): Promise<string> {
    for (let nth = 2; nth < 10; nth++) {
      const look = await ask('skills.look', { id, how, as: `${name}-${nth}` })
      if (!look.ok) return ''
      if (look.value.clashes.every(({ clash }) => clash.state === 'free' || clash.state === 'same')) return `${name}-${nth}`
    }
    return ''
  }

  /** `one` and `how`: just as they were shown. */
  async function install(one: TeamSkill, { how, as, replaces, seen }: { how: How; as?: string; replaces?: boolean; seen?: Record<string, string> }): Promise<boolean> {
    const what = { id: one.id, fingerprint: one.fingerprint, how, ...(as && { as }), ...(replaces && { replaces }), ...(seen && { seen }) }
    const isThere = told(await during(one.id, '正在安装…', () => ask('skills.install', what), `没有装上 ${one.name}`), `${one.name} 没有装上`)
    if (isThere) say(`装好了 ${as ?? one.title}`)
    return isThere
  }

  /** What does not change what runs is brought up to date with one press; else what is different is seen first. */
  async function updateNow(id: string): Promise<void> {
    const one = sharedIn(get(), id)
    if (!one) return tell('warn', '它已经不在团队里了，没有新版')
    if (isServer(one)) return around.openPageDialog('skills', 'updateServer', { id })
    const look = await during(id, '正在更新…', () => ask('skills.look', { id, how: howNow() }), `没有更新 ${one.title}`)
    if (!look) return
    if (look.toSee) return around.openPageDialog('skills', 'update', { id })
    await update(one as TeamSkill)
  }

  async function update(one: TeamSkill, replaces = false): Promise<boolean> {
    const done = await during(one.id, '正在更新…', () => ask('skills.update', { id: one.id, fingerprint: one.fingerprint, replaces }), `没有更新 ${one.title}`)
    const isThere = told(done, `${one.title} 没有更新`)
    if (isThere) say(`${one.title} 换成新版了${one.note ? `：${one.note}` : ''}`, { name: '换回旧的', act: () => void putBack(one.name, done!) })
    return isThere
  }

  /** What was looked at is done with, and the next one is shown; after the last one there is no dialog any more. */
  function lookAtNext([next, ...rest]: NonNullable<UpdateAbout['rest']>): void {
    if (next) around.openPageDialog('skills', next.kind === 'mcp' ? 'updateServer' : 'update', { id: next.id, rest } satisfies UpdateAbout)
    else around.closeDialog()
  }

  /** What is of words alone goes on to its new version now. Those that have to be looked at come one after the other. */
  async function updateMany(ids: string[]): Promise<void> {
    set({ isPicking: false, picked: [] })
    const [done, left] = [[] as string[], [] as { kind: Kind; id: string }[]]
    for (const id of ids) {
      const one = sharedIn(get(), id)
      if (!one) continue
      const look = isServer(one) ? null : await ask('skills.look', { id, how: howNow() })
      if (!look?.ok || look.value.toSee) left.push({ kind: one.kind, id })
      else if (await update(one as TeamSkill)) done.push(one.title)
    }
    if (done.length > 0) say(`更新了 ${done.length} 个${left.length > 0 ? `，还有 ${left.length} 个要你看一眼` : ''}`)
    if (left.length > 0) lookAtNext(left)
  }

  /** On every computer where that was `done`, and on no other. */
  async function putBack(name: string, done: OnComputer[]): Promise<void> {
    const computers = done.filter(({ text }) => text === null).map(({ place }) => place)
    const answer = await ask('skills.putBack', { name, computers })
    if (!answer.ok) tell('danger', `没有换回来：${answer.text}`)
    else if (told(answer.value, `${name} 没有换回来`)) say(`${name} 换回原来那一份了`)
  }

  async function rearrange(one: Shared, how: How): Promise<boolean> {
    const isThere = told(await during(one.id, '正在改…', () => ask('skills.rearrange', { id: one.id, how }), `没有改 ${one.title} 装在哪`), `${one.title} 没有改好`)
    if (isThere) say(`${one.title} 改好了`)
    return isThere
  }

  /** This person's own that one of the team took the place of is there again. */
  async function putBackOwn(one: Local): Promise<void> {
    if (isServer(one)) return putBackServer(one)
    const name = one.title ?? one.name
    const isThere = told(await during(one.key, '正在换回…', () => ask('skills.putBackOwn', { id: one.id! }), `没有换回来 ${name}`), `${name} 没有换回来`)
    if (!isThere) return
    around.closeBeside()
    say(`${name} 换回你原来的了`)
  }

  async function putBackServer(one: Local): Promise<void> {
    const done = await during(one.key, '正在换回…', () => ask('skills.putBackServer', { id: one.id! }), `没有换回来 ${one.name}`)
    if (!done) return
    around.closeBeside()
    if (done.left.length > 0) tell('warn', `${done.left.join('、')} 的配置里没能放回你原来的 ${one.name}。它还存在这台电脑的 ~/.orca-team-sessions/replaced/mcp 里`)
    if (done.lost) around.openPageDialog('skills', 'lostKeys', { name: one.name, ...done.lost })
    else say(`${one.name} 换回你原来的了，新的会话里生效`)
  }

  /** Several at once: what is of words alone and in nobody's way goes in now, as the last one did; the others stand in one dialog, each with why. */
  async function installMany(ids: string[]): Promise<void> {
    set({ isPicking: false, picked: [] })
    const [done, left] = [[] as string[], [] as string[]]
    for (const id of ids) {
      const one = sharedIn(get(), id)
      if (!one || one.here !== 'no') continue
      const how = howNow()
      const look = isServer(one) || !(one as TeamSkill).isWords ? null : await ask('skills.look', { id, how })
      if (look?.ok && !look.value.toSee && await install(one as TeamSkill, { how })) done.push(one.title)
      else left.push(id)
    }
    if (left.length > 0) around.openPageDialog('skills', 'many', { ids: left, done } satisfies ManyAbout)
    else if (done.length > 1) say(`装好了 ${done.length} 个`)
  }

  /** @returns what became of it on each computer; null where it is on all of them still */
  async function remove(one: Local): Promise<OnComputer[] | null> {
    const [isMcp, name] = [isServer(one), one.title ?? one.name]
    const done = await during(one.key, '正在移除…', async () => await notAsSeen(kindOf(one), [one.key]) ?? (isMcp ? ask('skills.removeServer', { id: one.id! }) : ask('skills.remove', { id: one.id! })), `没有移除 ${name}`)
    if (!told(done, `${name} 没有移除`)) return null
    around.closeBeside()
    if (isServer(one)) {
      const { text, isAllGone, command } = goneWords(name, one.keys.length > 0, done!)
      if (isAllGone) say(text)
      else tell('warn', text, undefined, command)
    } else say(`${name} 移除了`, { name: '撤销', act: () => void putBack(one.name, done!) })
    return done
  }

  async function removeMany(keys: string[]): Promise<void> {
    set({ picked: [] })
    const gone: OnComputer[][] = []
    for (const one of KINDS.flatMap((kind) => localOf(get(), kind)).filter(({ key }) => keys.includes(key))) {
      const done = await remove(one)
      if (done) gone.push(done)
    }
    // It takes the place of what was said of each: that a key is in somebody else's copy still is not to be lost with that.
    if (gone.length > 1) say([`移除了 ${gone.length} 个`, othersKeepIt(gone.flat())].filter(Boolean).join('。'))
  }

  return { openInstall, install, freeName, installMany, updateNow, update, updateMany, lookAtNext, putBackOwn, rearrange, remove, removeMany }
}
