/** What stands behind the ⋯ of a skill or an MCP server, in its row and at the head of its page. */
import type { Kind } from '../../skills/protocol'
import type { App } from '../acts'
import type { Entry, MenuShown } from '../menus/entries'
import type { Own } from '../shell/page'
import type { SkillsActs } from './acts'
import { isAdminIn, isServer, kindOf, localOf, teamOf, type Local, type Shared, type SkillsState } from './state'
import { canRemove, giveWord } from './words'

type Mine = Own<SkillsState, SkillsActs>
const group = (...entries: (Entry | false | null | undefined)[]): Entry[] => entries.filter((entry) => Boolean(entry)) as Entry[]

/** `what`: `skill local <key>` or `mcp team <id>`. */
export function menuOf(own: Mine, app: App, what: string): MenuShown | null {
  const [kind, side, id] = [...what.split(' ').slice(0, 2), what.split(' ').slice(2).join(' ')] as [Kind, string, string]
  const local = localOf(own.state, kind).find((one) => (side === 'local' ? one.key === id : one.id === id))
  const shared = teamOf(own.state, kind).find((one) => one.id === (side === 'local' ? local?.id : id))
  const one = side === 'local' ? local : shared
  if (!one) return null
  const groups = side === 'local' ? ofLocal(own, local!, shared) : ofShared(own, shared!, local)
  return { label: one.title ?? one.name, groups: groups.filter((entries) => entries.length > 0) }
}

function ofLocal({ state, acts }: Mine, one: Local, shared: Shared | undefined): Entry[][] {
  const isAway = one.key.startsWith('away ')
  const isAdmin = isAdminIn(state)
  return [
    group(shared && moves(acts, one, shared), one.hasOwn && putsBack(acts, one)),
    group(
      ['none', 'returned', 'changed'].includes(one.state) && { label: giveWord(isAdmin, one.state === 'changed'), act: () => void acts.shareNow([one.key]) },
      // Somebody who has made it better, or goes on with what is no longer in the team.
      !isServer(one) && !isAway && (one.state === 'edited' || one.state === 'stopped' || one.isEdited) && { label: isAdmin ? '发布我改的这份' : '把我改的提给管理员', act: () => void acts.shareNow([one.key]) },
      (one.state === 'suggested' || one.state === 'returned') && { label: '不提了', act: () => void acts.takeBackSuggestion(one.suggestion!) },
      !isAway && { label: isServer(one) ? '打开配置文件' : '打开文件夹', act: () => void acts.showFolder(one.key), ...(isServer(one) && one.inOrca && one.agents.length === 0 && { why: '它在 Orca 自己的列表里：Orca 的“设置 → MCP 服务器”' }) },
      { label: '复制名字', copies: one.name }
    ),
    group(shared && isAdmin && takenOff(acts, shared)),
    group(canRemove(one) && removed(acts, one))
  ]
}

function ofShared({ state, acts }: Mine, one: Shared, local: Local | undefined): Entry[][] {
  return [
    group(local && moves(acts, local, one), local?.hasOwn && putsBack(acts, local)),
    group({ label: '复制名字', copies: one.name }),
    group(isAdminIn(state) && takenOff(acts, one)),
    group(local && canRemove(local) && removed(acts, local))
  ]
}

/** What can be done with one of the team's that is on this computer, right where it says so; nothing where it is no copy of the team's. */
export function withInstalled({ state, acts }: Mine, one: Shared): Entry[] {
  const local = localOf(state, kindOf(one)).find(({ id }) => id === one.id)
  return local && canRemove(local) ? group(removed(acts, local), moves(acts, local, one)) : []
}

/** For which agents, where, and on which computers it is to be from now on. */
const moves = (acts: SkillsActs, one: Local, shared: Shared): Entry | false => canRemove(one) && one.state !== 'stopped' && { label: '改装法…', act: () => acts.openInstall(shared, { how: one.how ?? acts.howNow(), isMoving: true }) }
/** Only where something of their own is put by. */
const putsBack = (acts: SkillsActs, one: Local): Entry => ({ label: '换回我原来的', act: () => void acts.putBackOwn(one) })
/** From every computer that it is on. */
function removed(acts: SkillsActs, one: Local): Entry {
  const computers = [...new Set(one.lines.map(({ computer }) => computer))]
  return { label: computers.length > 1 ? `从 ${computers.length} 台电脑卸载` : `从${computers[0] ?? '这台电脑'}卸载`, danger: true, act: () => void acts.remove(one) }
}
/** What the team provides itself stays: it is what everybody's agents know the team by. */
const takenOff = (acts: SkillsActs, one: Shared): Entry | false => !one.isTeams && { label: '下架…', danger: true, act: () => acts.takeOff([one.id]) }
