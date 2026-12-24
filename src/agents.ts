/**
 * Which agent a session is of. Orca gives the kind alone (`codex`); the names are the ones that Orca's own session history
 * shows for it (AI_VAULT_AGENT_LABELS in Orca's source), so that people read the same name in both places. A kind that is
 * not here yet goes by what Orca calls it.
 */
import type { Agent } from './protocol'

const NAMES = new Map(Object.entries({
  claude: 'Claude', codebuddy: 'CodeBuddy', qoder: 'Qoder', codex: 'Codex', hermes: 'Hermes', pi: 'Pi', omp: 'OMP', 'prime-agent': 'Prime Agent',
  cursor: 'Cursor', gemini: 'Gemini', antigravity: 'Antigravity', rovo: 'Rovo Dev', copilot: 'GitHub Copilot', opencode: 'OpenCode', opencode2: 'OpenCode 2',
  zcode: 'ZCode', grok: 'Grok', openclaw: 'OpenClaw', devin: 'Devin', droid: 'Droid', cline: 'Cline', kimi: 'Kimi', muse: 'Muse', jcode: 'Jcode', kiro: 'Kiro',
  dsh: 'DeepSeek Harness'
}))

export const agentOf = (kind: string): Agent => ({ kind, name: NAMES.get(kind) ?? kind })

/**
 * What tells a session from all others, as two agents may call theirs the same. Both versions of OpenCode keep them in one
 * place, and Orca names a session after the one here and after the other there: so for Orca they count as one
 * (`aiVaultHistoryAgents` in its source), and here as well. `kind` is null where Orca does not say whose it is.
 */
export const nameOf = (kind: string | null, sessionId: string) => `${kind === 'opencode2' ? 'opencode' : kind} ${sessionId}`

/** Their sessions go on from a file, not by a name, so that Orca opens none of them for a plugin (plugin-agent-resume-key.ts in its source). */
const FROM_A_FILE = new Set(['pi', 'prime-agent', 'rovo', 'openclaw', 'cline'])
export const goesOnByName = (kind: string) => !FROM_A_FILE.has(kind)

/** Where people open themselves what a plugin cannot. At first it shows only the sessions of the workspace in front. */
export const IN_HISTORY = '在 Orca 右边栏的“智能体会话历史”里选“全部”，找到它，从那里打开'

/** Those in whose own files the worker finds the folder that a session is about; how, is in session-files.ts. */
const TRACED = ['codex', 'claude', 'codebuddy', 'qoder', 'droid', 'copilot', 'pi', 'omp', 'prime-agent'] as const
export type Traced = (typeof TRACED)[number]
export const isTraced = (kind: string): kind is Traced => TRACED.some((one) => one === kind)

/**
 * What Orca calls the runs that its bots start by themselves, up to several a day, which Orca itself counts as “never
 * chats” (bot-look-around-runner.ts, bot-memory-tidy-up-reply.ts and bot-background-run-records.ts in its source): a look
 * at what waits for this person, and a tidy-up of the bot's memory.
 */
const BOT_RUNS = { agents: ['claude', 'codex'], titles: ['Look around', 'Tidy-up'] }

/**
 * Whether a session that Orca lists is such a run. Orca knows, and tells a plugin nothing but the title: so a session of
 * this person's own that is called exactly so is taken for one as well. That is why they are only folded away, and never left out.
 */
export const isBotRun = ({ agent, title }: { agent: Agent; title: string }) => BOT_RUNS.agents.includes(agent.kind) && BOT_RUNS.titles.includes(title)

/** The one whose files the program on each computer reads. So every session that is on the team server is of this one. */
export const CLAUDE = agentOf('claude')
