/** What the page 技能 keeps: what was read of the skills and MCP servers here and in the team, and what somebody is at. */
import type { Choices, How, Kind, LocalServer, LocalSkill, ServersView, ShownFile, SkillsView, Suggestion, SuggestionInFull, TeamServer, TeamSkill, Version } from '../../skills/protocol'
import type { Person } from '../../protocol'
import { unread, type Read } from '../store'

/** Whose things are on screen, which is the switch under the tabs: those of this computer, of the team, or what an administrator looks after. */
export type Side = 'local' | 'team' | 'admin'
/** Skills and MCP servers stand in one list, which can be narrowed down to one of the two. */
export type Filter = 'all' | Kind
export const KINDS: Kind[] = ['skill', 'mcp']
/** What was done and can be taken back; it stands over the list for a while. */
export type Way = { name: string; act: () => void }
export type Said = { id: number; text: string; way?: Way }

export type SkillsState = {
  skills: Read<SkillsView>
  servers: Read<ServersView>
  filter: Filter
  find: string
  /** Rows of the team are being chosen; those of this computer can be at any time. */
  isPicking: boolean
  /** By their keys here, by their ids in the team: no two of these are alike. */
  picked: string[]
  files: Record<string, Read<ShownFile[]>>
  /** What waits for an administrator, with all that is in it, and the versions of what the team has; each by its id. */
  suggestions: Record<string, Read<SuggestionInFull>>
  versions: Record<string, Read<Version[]>>
  /** What goes on with one now, by its key or its id, in the words that stand on its button. */
  doing: Record<string, string>
  choices: Read<Choices>
  /** For whom and where the next one is installed; null until somebody has looked at it: then it is as the last time. */
  how: How | null
  said: Said | null
}

export const initial: SkillsState = {
  skills: unread(), servers: unread(), filter: 'all', find: '', isPicking: false, picked: [], files: {}, suggestions: {}, versions: {}, doing: {}, choices: unread(), how: null, said: null
}

export type Local = LocalSkill | LocalServer
export type Shared = TeamSkill | TeamServer

const viewOf = ({ skills, servers }: SkillsState, kind: Kind) => (kind === 'mcp' ? servers.value : skills.value)
export const localOf = (state: SkillsState, kind: Kind): Local[] => viewOf(state, kind)?.local ?? []
export const teamOf = (state: SkillsState, kind: Kind): Shared[] => viewOf(state, kind)?.team ?? []
export const sharedIn = (state: SkillsState, id: string | undefined): Shared | undefined => KINDS.flatMap((kind) => teamOf(state, kind)).find((one) => one.id === id)
/** For an administrator: all that wait. For anybody else: what they suggested themselves and nobody has looked at. */
export const waitingOf = (state: SkillsState, kind: Kind): Suggestion[] => {
  const view = viewOf(state, kind)
  return view ? (view.isAdmin ? view.waiting : view.own.filter((one) => one.state === 'open')) : []
}
/** As the server said it; it asks again for everything that only an administrator does. */
export const isAdminIn = ({ skills, servers }: SkillsState): boolean => Boolean((skills.value ?? servers.value)?.isAdmin)
export const adminsIn = ({ skills, servers }: SkillsState): Person[] => (skills.value ?? servers.value)?.admins ?? []
export const isServer = (one: Local | Shared): one is LocalServer | TeamServer => 'line' in one
export const kindOf = (one: Local | Shared): Kind => (isServer(one) ? 'mcp' : 'skill')
