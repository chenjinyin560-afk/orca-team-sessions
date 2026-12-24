/** Where something new begins that is handed to a session: with what this person chose the last time, as far as it is still there. */
import type { OrcaWorkerApi } from 'orca/worker'
import { CLAUDE } from '../agents'
import type { Computers } from '../computers'
import type { Start } from '../hand-to-session'
import type { InstalledAgent, Setup, Way, WorkspaceChoice } from '../protocol'

/** `setups`: by agent. */
export type Chosen = { agent: string | null; way: Way; setups: Record<string, Setup>; workspaceId: string | null }
/** 复制会话 has the same line to choose from: what was chosen there last holds here until something is chosen here. */
type OfPanel = { lastCopy?: Pick<Chosen, 'agent' | 'way' | 'setups'> }

export async function chosenIn(orca: OrcaWorkerApi, chosen: Chosen | undefined): Promise<Chosen> {
  if (chosen) return chosen
  const { lastCopy } = (await orca.storage.get('panel').catch(() => null) ?? {}) as OfPanel
  return { agent: lastCopy?.agent ?? null, way: lastCopy?.way ?? 'chat', setups: lastCopy?.setups ?? {}, workspaceId: null }
}

export const chosenWith = (before: Chosen, { agent, way, setup, workspace }: Start): Chosen => (
  { agent: agent.kind, way, setups: { ...before.setups, [agent.kind]: setup }, workspaceId: workspace?.id ?? before.workspaceId }
)

/** By the name of a project, or by the last part of its repository's address. */
const nameOfProject = (project: string) => project.replace(/\.git$/, '').split(/[/\\:]/).filter(Boolean).at(-1)?.toLowerCase() ?? ''

/**
 * Only where it is not known which project it is about is it guessed by what is in front: work in the wrong one is worse than one question.
 * @param workspaceId the one that somebody chose for just this
 */
export async function startIn(orca: OrcaWorkerApi, computers: Computers, chosen: Chosen, project?: string, workspaceId?: string): Promise<Start> {
  const [choices, front] = await Promise.all([computers.workspaces(project ?? ''), orca.host.call('workspace.readContext').catch(() => null)])
  const fitting = project ? choices.filter((one) => nameOfProject(one.project) === nameOfProject(project)) : choices
  const at = (id?: string | null) => fitting.find((one) => one.id === id)
  const workspace = at(workspaceId) ?? at(chosen.workspaceId) ?? at(front?.workspaceId) ?? (project ? fitting[0] : undefined) ?? null
  return withAgent(computers, chosen, workspace)
}

async function withAgent(computers: Computers, chosen: Chosen, workspace: WorkspaceChoice | null): Promise<Start> {
  const agents = workspace ? await computers.agents(workspace.id).catch(() => null) : null
  const agent: InstalledAgent = agents?.find(({ kind }) => kind === chosen.agent) ?? agents?.find(({ isDefault }) => isDefault) ?? agents?.[0] ?? { ...CLAUDE, isDefault: false }
  return {
    agent: { kind: agent.kind, name: agent.name }, way: agent.noChat ? 'terminal' : chosen.way, setup: chosen.setups[agent.kind] ?? {},
    workspace: workspace && { id: workspace.id, name: `${workspace.project} / ${workspace.name}` }
  }
}
