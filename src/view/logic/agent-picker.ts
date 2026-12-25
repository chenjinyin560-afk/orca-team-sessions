/** Choosing an agent, one of its models and how hard that is to think: what the closed line says, and what a search finds. */
import type { Agent, Model, Setup } from '../../protocol'

/** What an agent does by itself, where nothing is chosen. */
export const BY_ITSELF = '默认'

/** As one reads it on the closed line, behind the agent's name. */
export const setupWords = ({ model, effort }: Setup): string[] => (model ? [model.name, ...(effort ? [effort.name] : [])] : [])

/**
 * What was chosen, some time ago maybe, as far as it is there now. `models`: null while nobody knows which there are; then
 * it is taken to be there. What is gone is as if nothing had been chosen, and nobody has to be told: the line shows it.
 */
export function fitting({ model, effort }: Setup, models: Model[] | null): Setup {
  if (!model) return {}
  if (!models) return { model, ...(effort && { effort }) }
  const found = models.find(({ id }) => id === model.id)
  if (!found) return {}
  const level = found.efforts.find(({ id }) => id === effort?.id)
  return { model: { id: found.id, name: found.name }, ...(level && { effort: level }) }
}

export type Found = { agent: Agent; model: Model | null }

/** Every agent and every model whose names have all of these words in them, an agent before its models. `modelsOf`: those that are known by now. */
export function found(query: string, agents: Agent[], modelsOf: (agent: string) => Model[] | null): Found[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const has = (...names: string[]) => words.every((word) => names.some((name) => name.toLowerCase().includes(word)))
  return agents.flatMap((agent) => [
    ...(has(agent.name, agent.kind) ? [{ agent, model: null }] : []),
    ...(modelsOf(agent.kind) ?? []).filter((model) => has(agent.name, agent.kind, model.name, model.id)).map((model) => ({ agent, model }))
  ])
}
