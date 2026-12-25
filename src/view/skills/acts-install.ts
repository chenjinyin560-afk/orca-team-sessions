/**
 * Onto this person's computers and off them. A press does it at once wherever nothing is lost by that, and it can be taken
 * back; it is asked first where something would run here, where a key is needed, or where something of theirs would go.
 */
import { goneWords } from '../../../host/mcp/gone-words.mjs'
import { forAll } from '../../../host/skills/for-all.mjs'
import type { How, InstalledNow, Kind, OnComputer, TeamSkill } from '../../skills/protocol'
import type { Base } from './acts-base'
import type { UseActs } from './acts-use'
import { isServer, localOf, teamOf, type Local, type Shared } from './state'
import { isToBeSeen } from './words'

/** Several at once: those that somebody has to look at first, or fill in something for. */
export type ManyAbout = { kind: Kind; ids: string[]; done: string[] }
/** How it went with one of several. `done`: of a server, what became of it on each computer. */
export type Went = { isThere: boolean; done?: InstalledNow[] }
/** A newer version that somebody has to look at first. `rest`: those that come after it. */
export type UpdateAbout = { id: string; rest?: { kind: Kind; id: string }[] }

export function createInstallActs({ get, set, ask, tell, around, say, during, told, howNow }: Base, { useNow }: UseActs) {
  /** Of words alone, with nothing of its name in the way, one press is enough, with the choice of the last time. Else it is looked at first. */
  async function installNow(one: TeamSkill, chosen = howNow()): Promise<void> {
    set({ choosing: null })
    const how = one.needed && chosen.where !== 'once' ? forAll(chosen) : chosen
    if (isToBeSeen(one)) return around.openPageDialog('skills', 'install', { id: one.id, how })
    if (how.where === 'once') return useNow({ kind: 'skill', id: one.id, once: one.fingerprint }, one)
    const look = await during(one.id, '正在安装…', () => ask('skills.look', { id: one.id, how }), `没有装上 ${one.name}`)
    if (!look) return
    if (look.toSee) return around.openPageDialog('skills', 'install', { id: one.id, how })
    await install(one, { how })
  }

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
    const what = { id: one.id, fingerprint: one.fingerprint, how, needed: one.needed, ...(as && { as }), ...(replaces && { replaces }), ...(seen && { seen }) }
    const isThere = told(await during(one.id, '正在安装…', () => ask('skills.install', what), `没有装上 ${one.name}`), `${one.name} 没有装上`)
    if (isThere) say(`装好了 ${as ?? one.title}`, { name: '现在就用', act: () => void useNow({ kind: 'skill', id: one.id }) })
    return isThere
  }

  /** What does not change what runs is brought up to date with one press. */
  async function updateNow(one: Local): Promise<void> {
    const shared = teamOf(get(), isServer(one) ? 'mcp' : 'skill').find(({ id }) => id === one.id)
    if (!shared) return tell('warn', `${one.name} 已经不在团队里了，没有新版`)
    if (isServer(shared)) return around.openPageDialog('skills', 'updateServer', { id: shared.id })
    const look = await during(shared.id, '正在更新…', () => ask('skills.look', { id: shared.id, how: howNow() }), `没有更新 ${one.name}`)
    if (!look) return
    if (look.toSee) return around.openPageDialog('skills', 'update', { id: shared.id })
    await update(shared as TeamSkill)
  }

  async function update(one: TeamSkill, replaces = false): Promise<boolean> {
    const done = await during(one.id, '正在更新…', () => ask('skills.update', { id: one.id, fingerprint: one.fingerprint, replaces }), `没有更新 ${one.name}`)
    const isThere = told(done, `${one.name} 没有更新`)
    if (isThere) say(`${one.name} 换成新版了${one.note ? `：${one.note}` : ''}`, { name: '换回旧的', act: () => void putBack(one.name, done!) })
    return isThere
  }

  /** What was looked at is done with, and the next one is shown; after the last one there is no dialog any more. */
  function lookAtNext([next, ...rest]: NonNullable<UpdateAbout['rest']>): void {
    if (next) around.openPageDialog('skills', next.kind === 'mcp' ? 'updateServer' : 'update', { id: next.id, rest } satisfies UpdateAbout)
    else around.closeDialog()
  }

  /** What is of words alone goes on to its new version now. Those that have to be looked at come one after the other. */
  async function updateMany(all: Local[]): Promise<void> {
    set({ picking: false, picked: [] })
    const [done, left] = [[] as string[], [] as { kind: Kind; id: string }[]]
    for (const { id } of all) {
      const shared = [...teamOf(get(), 'skill'), ...teamOf(get(), 'mcp')].find((one) => one.id === id)
      if (!shared) continue
      const look = isServer(shared) ? null : await ask('skills.look', { id: shared.id, how: howNow() })
      if (!look?.ok || look.value.toSee) left.push({ kind: shared.kind, id: shared.id })
      else if (await update(shared as TeamSkill)) done.push(shared.name)
    }
    if (done.length > 0) say(`更新了 ${done.length} 个${left.length > 0 ? `，还有 ${left.length} 个要你看一眼` : ''}`)
    if (left.length > 0) lookAtNext(left)
  }
  const updateAll = () => updateMany(localOf(get(), 'skill').filter(({ state }) => state === 'update'))

  async function leave(one: Shared): Promise<void> {
    const answer = await ask('skills.leave', { id: one.id, version: one.version })
    if (answer.ok) say('留着你的，这一版不再提醒')
    else tell('danger', answer.text)
  }

  /** On every computer where that was `done`, and on no other. */
  async function putBack(name: string, done: OnComputer[]): Promise<void> {
    const computers = done.filter(({ text }) => text === null).map(({ place }) => place)
    const answer = await ask('skills.putBack', { name, computers })
    if (!answer.ok) tell('danger', `没有换回来：${answer.text}`)
    else if (told(answer.value, `${name} 没有换回来`)) say(`${name} 换回原来那一份了`)
  }

  async function rearrange(one: Local, how: How): Promise<void> {
    set({ choosing: null })
    const isThere = told(await during(one.key, '正在改…', () => ask('skills.rearrange', { id: one.id!, how }), `没有改 ${one.name} 装在哪`), `${one.name} 没有改好`)
    if (isThere) say(`${one.name} 改好了`)
  }

  /** This person's own server that one of the team took the place of is there again. */
  async function putBackServer(one: Local): Promise<void> {
    const done = await during(one.key, '正在换回…', () => ask('skills.putBackServer', { id: one.id! }), `没有换回来 ${one.name}`)
    if (!done) return
    around.closeBeside()
    if (done.left.length > 0) tell('warn', `${done.left.join('、')} 的配置里没能放回你原来的 ${one.name}。它还存在这台电脑的 ~/.orca-team-sessions/replaced/mcp 里`)
    if (done.lost) around.openPageDialog('skills', 'lostKeys', { name: one.name, ...done.lost })
    else say(`${one.name} 换回你原来的了，新的会话里生效`)
  }

  /** Several at once: what is of words alone and in nobody's way goes in now, the others stand in one dialog, each with why. */
  async function installMany(kind: Kind, ids: string[]): Promise<void> {
    set({ picking: false, picked: [] })
    const [done, left] = [[] as string[], [] as string[]]
    for (const id of ids) {
      const one = teamOf(get(), kind).find((each) => each.id === id)
      if (!one || one.here !== 'no') continue
      if (isServer(one) || isToBeSeen(one as TeamSkill)) {
        left.push(id)
        continue
      }
      const how = one.needed ? forAll(howNow()) : howNow()
      const look = await ask('skills.look', { id, how })
      if (look.ok && !look.value.toSee && await install(one as TeamSkill, { how })) done.push(one.name)
      else left.push(id)
    }
    if (left.length > 0) around.openPageDialog('skills', 'many', { kind, ids: left, done } satisfies ManyAbout)
    else if (done.length > 1) say(`装好了 ${done.length} 个`)
  }

  async function remove(one: Local): Promise<void> {
    const isMcp = isServer(one)
    const done = await during(one.key, '正在移除…', () => (isMcp ? ask('skills.removeServer', { id: one.id! }) : ask('skills.remove', { id: one.id! })), `没有移除 ${one.name}`)
    if (!told(done, `${one.name} 没有移除`)) return
    around.closeBeside()
    if (isServer(one)) {
      const { text, isAllGone } = goneWords(one.name, one.keys.length > 0, done!)
      if (isAllGone) say(text)
      else tell('warn', text)
    } else say(`${one.name} 移除了`, { name: '撤销', act: () => void putBack(one.name, done!) })
  }

  return { installNow, install, freeName, installMany, updateNow, update, updateMany, updateAll, lookAtNext, leave, putBack, putBackServer, rearrange, remove }
}
