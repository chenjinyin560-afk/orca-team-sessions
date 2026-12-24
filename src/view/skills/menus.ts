/** What stands behind the ⋯ of a skill or an MCP server, in its row and at the head of its page. */
import type { Kind, TeamSkill } from '../../skills/protocol'
import type { App } from '../acts'
import type { Entry, MenuShown } from '../menus/entries'
import type { Own } from '../shell/page'
import type { SkillsActs } from './acts'
import { adminsIn, isAdminIn, isServer, localOf, teamOf, type Local, type Shared, type SkillsState } from './state'
import { canRemove, giveWord, troubleTo } from './words'

type Mine = Own<SkillsState, SkillsActs>
const group = (...entries: (Entry | false | null | undefined)[]): Entry[] => entries.filter((entry) => Boolean(entry)) as Entry[]
const isInstalled = ({ state }: Local) => ['installed', 'update', 'edited', 'stopped'].includes(state)

/** `what`: `skill local <key>` or `mcp team <id>`. */
export function menuOf(own: Mine, app: App, what: string): MenuShown | null {
  const [kind, side, id] = [...what.split(' ').slice(0, 2), what.split(' ').slice(2).join(' ')] as [Kind, string, string]
  const local = localOf(own.state, kind).find((one) => (side === 'local' ? one.key === id : one.id === id))
  const shared = teamOf(own.state, kind).find((one) => one.id === (side === 'local' ? local?.id : id))
  const one = side === 'local' ? local : shared
  if (!one) return null
  const groups = side === 'local' ? ofLocal(own, app, local!, shared, kind) : ofShared(own, app, shared!, local, kind)
  return { label: one.title ?? one.name, groups: groups.filter((entries) => entries.length > 0) }
}

function ofLocal({ state, acts }: Mine, app: App, one: Local, shared: Shared | undefined, kind: Kind): Entry[][] {
  if (one.state === 'taken') return [group({ label: '知道了', act: () => acts.known(one.id!) }, { label: '复制名字', copies: one.name })]
  const isAway = one.key.startsWith('away ')
  const isAdmin = isAdminIn(state)
  return [
    group(
      { label: '用到会话里', act: () => void acts.useOne(one) },
      kind === 'skill' && isInstalled(one) && one.state !== 'stopped' && !shared?.needed && { label: '改装法…', act: () => acts.choose(one.key, true) },
      kind === 'mcp' && isInstalled(one) && shared && !shared.needed && { label: '改装法…', act: () => app.acts.openPageDialog('skills', 'addServer', { id: shared.id, how: one.how ?? acts.howNow(), isMoving: true }) }
    ),
    group(
      ['none', 'returned', 'changed'].includes(one.state) && { label: giveWord(isAdmin, one.state === 'changed'), act: () => void acts.shareNow(kind, [one.key]) },
      // Somebody who has made it better, or goes on with what is no longer in the team.
      kind === 'skill' && !isAway && (one.state === 'edited' || one.state === 'stopped' || one.isEdited) && { label: isAdmin ? '发布我改的这份' : '把我改的提给管理员', act: () => void acts.shareNow(kind, [one.key]) },
      one.state === 'suggested' && { label: '不提了', act: () => void acts.takeBackSuggestion(one.suggestion!) },
      one.state === 'update' && { label: '更新', act: () => void acts.updateNow(one) },
      !isAway && { label: isServer(one) ? '打开配置文件' : '打开文件夹', act: () => void acts.showFolder(one.key), ...(isServer(one) && one.inOrca && one.agents.length === 0 && { why: '它在 Orca 自己的列表里：Orca 的“设置 → MCP 服务器”' }) },
      { label: '复制名字', copies: one.name }
    ),
    group(shared && isInstalled(one) && doesNotWork(state, app, shared), ...(shared && isAdmin ? toOthers(acts, shared) : [])),
    group(shared && isAdmin && takenOff(acts, shared)),
    group(
      isServer(one) && one.hasOwn && !shared?.needed && { label: '换回我原来的', act: () => void acts.putBackServer(one) },
      canRemove(one, shared ? [shared] : []) && removed(acts, one)
    )
  ]
}

/** From every computer that it is on. */
function removed(acts: SkillsActs, one: Local): Entry {
  const computers = [...new Set(one.lines.map(({ computer }) => computer))]
  return { label: computers.length > 1 ? `从 ${computers.length} 台电脑移除` : `从${computers[0] ?? '这台电脑'}移除`, danger: true, act: () => void acts.remove(one) }
}
const doesNotWork = (state: SkillsState, app: App, one: Shared): Entry => ({ label: `不好用，告诉 ${troubleTo(one, adminsIn(state), app.state.status.value?.me?.id)}…`, act: () => app.acts.openPageDialog('skills', 'trouble', { id: one.id }) })

function ofShared({ state, acts }: Mine, app: App, one: Shared, local: Local | undefined, kind: Kind): Entry[][] {
  return [
    group(one.here !== 'no' && { label: '用到会话里', act: () => void acts.useOne(one) }, one.here === 'no' && kind === 'skill' && { label: '只这一次，用到会话里', act: () => void acts.installNow(one as TeamSkill, { ...acts.howNow(), where: 'once' }) }),
    group(one.here === 'update' && local && { label: '更新', act: () => void acts.updateNow(local) }, { label: '复制名字', copies: one.name }),
    group(one.here !== 'no' && doesNotWork(state, app, one), ...(isAdminIn(state) ? toOthers(acts, one) : [])),
    group(isAdminIn(state) && takenOff(acts, one)),
    group(local && canRemove(local, [one]) && removed(acts, local))
  ]
}

const toOthers = (acts: SkillsActs, one: Shared): Entry[] => (acts.hasGroups() && one.state === 'shared' ? [{ label: '告诉大家…', act: () => acts.tellGroup([one.id]) }] : [])
/** What the team provides itself stays: it is what everybody's agents know the team by. */
const takenOff = (acts: SkillsActs, one: Shared): Entry | false => !one.isTeams && { label: '下架…', danger: true, act: () => acts.takeOff([one.id]) }
