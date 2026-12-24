/** What the page 技能 keeps: what was read of the skills and MCP servers here and in the team, and what somebody is at. */
import type { Choices, How, Kind, LocalServer, LocalSkill, ServersView, ShownFile, SkillsView, Suggestion, SuggestionInFull, TeamServer, TeamSkill, Version } from '../../skills/protocol'
import type { Person } from '../../protocol'
import { unread, type Read } from '../store'

/** Which half is on screen, by its switch, is the panel's to know: `skills` or `mcp`. The other switch is the page's own: what is on this computer, or what the team has. */
export type Side = 'local' | 'team'
/** What was done and can be taken back, or leads on; it stands over the list for a while. */
export type Way = { name: string; act: () => void }
export type Said = { id: number; text: string; ways: Way[] }

export type SkillsState = {
  skills: Read<SkillsView>
  servers: Read<ServersView>
  side: Side
  find: string
  /** Rows are being chosen. `picked`: those of this computer by their keys, those of the team by their ids. */
  picking: boolean
  picked: string[]
  folded: string[]
  /** What Orca, the agents and plugins bring along is told. */
  isRestOpen: boolean
  files: Record<string, Read<ShownFile[]>>
  /** What waits for an administrator, with all that is in it, and the versions of what the team has; each by its id. */
  suggestions: Record<string, Read<SuggestionInFull>>
  versions: Record<string, Read<Version[]>>
  /** The group in Feishu that something was told in last. */
  group: string
  /** What goes on with one now, by its key or its id, in the words that stand on its button. */
  doing: Record<string, string>
  choices: Read<Choices>
  /** For whom and where the next one is installed; null until somebody has looked at it: then it is as the last time. */
  how: How | null
  /** The row under which that is being chosen; or, with `isMoving`, where one that is installed is to be from now on. */
  choosing: { id: string; isMoving?: true } | null
  said: Said | null
}

export const initial: SkillsState = {
  skills: unread(), servers: unread(), side: 'local', find: '', picking: false, picked: [], folded: [], isRestOpen: false, files: {}, suggestions: {}, versions: {}, group: '', doing: {}, choices: unread(), how: null, choosing: null, said: null
}

export const kindOf = (half: string): Kind => (half === 'mcp' ? 'mcp' : 'skill')
export type Local = LocalSkill | LocalServer
export type Shared = TeamSkill | TeamServer

const viewOf = ({ skills, servers }: SkillsState, kind: Kind) => (kind === 'mcp' ? servers.value : skills.value)
export const localOf = (state: SkillsState, kind: Kind): Local[] => viewOf(state, kind)?.local ?? []
export const teamOf = (state: SkillsState, kind: Kind): Shared[] => viewOf(state, kind)?.team ?? []
/** For an administrator: all that wait. For anybody else: what they suggested themselves and nobody has looked at. */
export const waitingOf = (state: SkillsState, kind: Kind): Suggestion[] => {
  const view = viewOf(state, kind)
  return view ? (view.isAdmin ? view.waiting : view.own.filter((one) => one.state === 'open')) : []
}
/** As the server said it; it asks again for everything that only an administrator does. */
export const isAdminIn = ({ skills, servers }: SkillsState): boolean => Boolean((skills.value ?? servers.value)?.isAdmin)
export const adminsIn = ({ skills, servers }: SkillsState): Person[] => (skills.value ?? servers.value)?.admins ?? []
export const isServer = (one: Local | Shared): one is LocalServer | TeamServer => 'line' in one
