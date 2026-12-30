/**
 * Starts an agent anew in a workspace, with a prompt, and looks whether it begins: in one of Orca's chats or in a terminal,
 * with a model if one is chosen. Orca's plugin interface knows nothing but terminals, and agents as they are; its command
 * does the rest, and is given no word of a session where Orca would type it for a shell to read.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import type { About } from '../host/reports/reports.mjs'
import { logged, wentWrong } from '../host/reports/why.mjs'
import { hasEnded } from './agent-ended'
import { ORCA, OrcaChats } from './orca-chats'
import { askOrcaFor, OrcaCommandError, worktreeOf } from './orca-command'
import type { Agent, HandedOff, Setup, Way } from './protocol'
import { until } from './until'

/** Orca waits a minute for an agent to be ready for its prompt, and then only notes that it did not get it. */
const BEGIN_LIMIT = 75_000
/** After so long without a sign of the agent it is looked, each time, whether that has ended already. */
const LOOK_AFTER = 10_000
/** The command waits for an agent in a terminal to be ready for its prompt, too. */
const LAUNCH_LIMIT = 150_000
/** Its answer was lost on the way. It can be asked for the same launch again, and says what became of that. */
const LOST = 'agent_session_operation_unknown'
/** With these nobody knows whether Orca started it. Whatever else it says no to, it did not do. */
const MAYBE_STARTED = ['cut_off', 'failed', LOST]
/** Orca does not start the agent with this model or this effort, though it lists them, or is too old to be told of one. */
const NOT_SO = ['invalid_argument', 'capability_unsupported', 'incompatible_runtime']

/** `prompt`: all that the agent is told; `line`: the same without a word of anybody else, in one line that a shell may read, asked for only when there is a shell; null where there is no such line, as that names a file which the agent there could not open. */
export type Told = { prompt: string; line: () => Promise<string | null> }
/** `behind`: nothing comes to the front, as nobody pressed anything for it just now. */
export type How = { way: Way; setup: Setup; behind?: boolean }
/** `opened`: null where Orca did not say. `said`: why that is not how it was asked for. `chat`, `terminalId`: what Orca calls the one that it is in. */
export type Begun = { opened: Way | null; began: HandedOff['began']; said: string; chat?: string; terminalId?: string }
/** `structured` is what Orca calls a chat. */
type Launched = { outcome: { kind: 'structured'; sessionId: string } | { kind: 'terminal'; handle: string } }

export class AgentStarter {
  readonly #orca: OrcaWorkerApi
  readonly #ask: typeof askOrcaFor
  readonly #chats: Pick<OrcaChats, 'say'>

  constructor(orca: OrcaWorkerApi, ask = askOrcaFor, chats: Pick<OrcaChats, 'say'> = new OrcaChats(ORCA, (line: string, about?: About) => logged(orca.log, line, about))) {
    this.#orca = orca
    this.#ask = ask
    this.#chats = chats
  }

  /** What Orca says no to is tried with less: without the model, or in a terminal. It is started once at most, also when nobody hears what became of it. */
  async start(workspaceId: string, agent: Agent, told: Told, { way, setup, behind = false }: How, said = ''): Promise<Begun> {
    if (way === 'terminal' && !setup.model) return { opened: 'terminal', ...await this.#inTerminal(workspaceId, agent, told.prompt, behind), said }
    const less = (how: How, why: string) => this.start(workspaceId, agent, told, { ...how, behind }, said || why)
    const line = way === 'terminal' ? await told.line() : null
    if (way === 'terminal' && line === null) return less({ way, setup: {} }, '那台电脑上的终端里没法替你选模型，用的是它默认的')
    try {
      const { outcome } = await this.#byCommand('--agent', agent.kind, '--worktree', worktreeOf(workspaceId), ...(behind ? [] : ['--focus']), '--surface', way,
        ...(setup.model ? ['--model', setup.model.id] : []), ...(setup.effort ? ['--effort', setup.effort.id] : []), ...(line !== null ? ['--prompt', line] : []))
      if (outcome.kind === 'structured') return { opened: 'chat', began: await this.#tell(outcome.sessionId, agent, told.prompt), said, chat: outcome.sessionId }
      if (way === 'chat') return { opened: 'terminal', began: 'unsure', said: said || `Orca 没有给 ${agent.name} 开聊天，开的是终端` }
      return { opened: 'terminal', began: await this.#begins(workspaceId, outcome.handle), said, terminalId: outcome.handle }
    } catch (error) {
      if (!(error instanceof OrcaCommandError)) throw error
      const { code, message } = error
      logged(this.#orca.log, `Orca 没有启动 ${agent.kind}（${way}，${setup.model?.id ?? '默认模型'}）：${code}：${message}`, { what: `Orca 没有启动 ${agent.kind}（${way}，${setup.model ? '选了模型' : '默认模型'}）`, error })
      if (MAYBE_STARTED.includes(code)) return { opened: null, began: 'unsure', said }
      if (setup.model && NOT_SO.includes(code)) return less({ way, setup: {} }, `Orca 没有接受选的模型${setup.effort ? '和推理强度' : ''}，用的是它默认的`)
      if (way === 'chat') return less({ way: 'terminal', setup }, `Orca 没有给 ${agent.name} 开聊天，所以开在了终端里`)
      return less({ way, setup: {} }, '选的模型没有用上，用的是它默认的')
    }
  }

  #byCommand(...words: string[]): Promise<Launched> {
    const launch = (...more: string[]) => this.#ask<Launched>(LAUNCH_LIMIT, 'agent', 'launch', ...words, ...more)
    return launch().catch((error: OrcaCommandError) => {
      const { operationId } = (error.data ?? {}) as { operationId?: string }
      if (error.code !== LOST || !operationId) throw error
      return launch('--retry-launch', operationId)
    })
  }

  /** A chat takes the prompt before its agent is there, and shows it: that is all there is to see to. */
  #tell(id: string, agent: Agent, prompt: string): Promise<HandedOff['began']> {
    return this.#chats.say({ id }, prompt).then(() => 'yes', (error: Error) => {
      wentWrong(this.#orca.log, `没能把提示送进 ${agent.kind} 的聊天`, error)
      return 'unsure'
    })
  }

  /** By the plugin interface, as Orca's own hand-off to another agent does it: how the prompt gets to the agent, Orca knows for each. */
  async #inTerminal(workspaceId: string, agent: Agent, prompt: string, behind: boolean): Promise<Pick<Begun, 'began' | 'terminalId'>> {
    const terminalId = await this.#launch(workspaceId, agent, prompt, behind)
    return terminalId ? { began: await this.#begins(workspaceId, terminalId), terminalId } : { began: 'no' }
  }

  /** Its terminal, in front; null when Orca did not start it. A terminal that did not come to the front runs all the same. */
  async #launch(workspaceId: string, agent: Agent, prompt: string, behind: boolean): Promise<string | null> {
    const started = await this.#orca.host.call('agent.launch', { workspaceId, agent: agent.kind, prompt }).catch((error: Error & { code?: string }) => {
      logged(this.#orca.log, `Orca 没有启动 ${agent.kind}：${error.code ?? error.name}`, { what: `Orca 没有启动 ${agent.kind}`, error: { code: error.code ?? error.name } }) // its words can have the prompt in them
      return null
    })
    if (!started || behind) return started?.terminalId ?? null
    await this.#orca.host.call('terminal.focus', { terminalId: started.terminalId }).catch((error: Error) => wentWrong(this.#orca.log, `没能转到 ${agent.kind} 的终端`, error))
    return started.terminalId
  }

  /**
   * Whether the agent is seen to work, which it does once it has its prompt. Orca tells a plugin nothing else of that: it
   * notes a prompt that did not arrive in the plugin's log alone. An agent that does not say what it is at is never seen.
   * One that ended is told from one that waits: into the shell that is left nobody must paste the prompt.
   */
  async #begins(workspaceId: string, terminalId: string): Promise<'yes' | 'unsure' | 'ended'> {
    const isWorking = async () => (await this.#orca.host.call('agents.list', { workspaceId })).agents.some((one) => one.terminalId === terminalId && one.state === 'working')
    try {
      for (const end = Date.now() + BEGIN_LIMIT; Date.now() < end;) {
        if (await until(LOOK_AFTER, isWorking)) return 'yes'
        if (await this.#hasEnded(terminalId)) return 'ended'
      }
    } catch (error) {
      wentWrong(this.#orca.log, '没能问到那个 AI 工具在不在干活', error)
    }
    return 'unsure'
  }

  /** Where the terminal cannot be read, it is not known to have ended. */
  #hasEnded(terminalId: string): Promise<boolean> {
    return hasEnded(terminalId).catch((error: Error) => {
      wentWrong(this.#orca.log, '没能看那个终端里还有没有 AI 工具', error)
      return false
    })
  }
}
