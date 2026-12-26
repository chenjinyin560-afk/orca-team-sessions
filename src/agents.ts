/** What Orca can do with the sessions of each agent. Which agent one is of, and what people call it: `host/agents.mjs`. */
import { CLAUDE } from '../host/agents.mjs'
import type { Agent } from './protocol'

export { agentOf, CLAUDE, goesOnInChat, isClaude, sourceIdOf, sourceOf, whyNotRead } from '../host/agents.mjs'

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
/** Those that are started in a terminal that goes to their folder, wherever that is, with what Orca's own history types there. Any other goes on in a workspace of that folder alone. */
export const isStartedInFolder = (kind: string): boolean => isTraced(kind) || !goesOnByName(kind)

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

/** Those in whose own files the program on a computer can write a session, so that the agent goes on with it as if it had been there. Of any other a new one begins with a record of it. */
const WRITTEN = new Set([CLAUDE.kind, 'codex'])
/** Whether a session of the one can go on as it is with the other: only an agent that wrote it can read it. */
export const goesOnAsItIs = (one: Agent, other: Agent) => one.kind === other.kind && WRITTEN.has(one.kind)
