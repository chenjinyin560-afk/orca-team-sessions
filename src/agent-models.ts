/** With which models Orca can start an agent, and how hard those can be told to think. Orca's command tells: it asks the agent itself, which can take long and is not done again for a while. */
import { logged } from '../host/reports/why.mjs'
import { askOrca, inWorkspace, type OrcaCommandError } from './orca-command'
import type { Model, Setup } from './protocol'

const KEPT_FOR = 10 * 60_000
/** So long somebody who copies a session waits at most to have it looked whether what they chose is still there. */
const LOOK_LIMIT = 6_000
const AT_ONCE = 3
/** Orca lists these by their English names; in its own window it has them like this. */
const EFFORTS: Record<string, string> = { low: '低', medium: '中', high: '高', xhigh: '极高', max: '最大' }

type Listed = { models: { id: string; label: string; isDefault?: boolean; efforts?: { value: string; label: string }[] }[] }

export class AgentModels {
  readonly #ask: typeof askOrca
  readonly #log: (line: string) => void
  /** By workspace and agent, what Orca said, or is about to say. */
  readonly #known = new Map<string, { at: number; models: Promise<Model[]> }>()

  /** Of so many that go on at once, when each is done. */
  readonly #turns: Promise<unknown>[] = Array.from({ length: AT_ONCE }, () => Promise.resolve())
  #next = 0

  constructor(log: (line: string) => void, ask = askOrca) {
    this.#ask = ask
    this.#log = log
  }

  /** @returns none for an agent that Orca starts as it is */
  of(workspaceId: string, agent: string): Promise<Model[]> {
    const key = `${agent} ${workspaceId}`
    const known = this.#known.get(key)
    if (known && Date.now() - known.at < KEPT_FOR) return known.models
    const models = this.#inTurn(() => this.#read(workspaceId, agent))
    this.#known.set(key, { at: Date.now(), models })
    models.catch(() => this.#known.delete(key))
    return models
  }

  /** A search looks through the models of every agent: each is a program that is started, and starts the agent maybe. */
  #inTurn(read: () => Promise<Model[]>): Promise<Model[]> {
    const at = this.#next++ % AT_ONCE
    const models = this.#turns[at].then(read)
    this.#turns[at] = models.catch(() => {})
    return models
  }

  async #read(workspaceId: string, agent: string): Promise<Model[]> {
    const { models } = await this.#ask<Listed>('agent', 'models', '--agent', agent, ...inWorkspace(workspaceId)).catch((error: OrcaCommandError) => {
      if (error.code === 'capability_unsupported') return { models: [] }
      logged(this.#log, `没能问 Orca ${agent} 有哪些模型：${error.code}：${error.message}`, { what: `没能问 Orca ${agent} 有哪些模型`, error })
      throw new Error(error.code === 'cut_off' || error.code === 'model_catalog_timeout' ? 'Orca 没有及时回答' : 'Orca 没有答上来')
    })
    return models.map(({ id, label, isDefault = false, efforts = [] }) => (
      { id, name: label, isDefault, efforts: efforts.map(({ value, label: name }) => ({ id: value, name: EFFORTS[value] ?? name })) }
    ))
  }

  /**
   * What was chosen, some time ago maybe, without what is not there any more. Where that cannot be found out soon, it is
   * taken as it is. @returns `said`: what is left out, and that the agent's own takes its place
   */
  async fitting(workspaceId: string, agent: string, setup: Setup): Promise<{ setup: Setup; said: string }> {
    const { model, effort } = setup
    if (!model) return { setup: {}, said: '' }
    const models = await Promise.race([this.of(workspaceId, agent).catch(() => null), new Promise<null>((resolve) => void setTimeout(() => resolve(null), LOOK_LIMIT).unref())])
    if (!models) return { setup, said: '' }
    const found = models.find(({ id }) => id === model.id)
    if (!found) return { setup: {}, said: `模型 ${model.name} 现在没有了，用的是它默认的` }
    if (!effort || found.efforts.some(({ id }) => id === effort.id)) return { setup, said: '' }
    return { setup: { model }, said: `${model.name} 现在没有“${effort.name}”这一档推理强度，用的是它默认的` }
  }
}
