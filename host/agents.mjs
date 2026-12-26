/**
 * Which agent a session is of, for the program on a computer, the worker, the panel and the team server alike.
 *
 * It stands in the name that a session has on the server: Claude's go by the name that they have in Claude Code's files,
 * those of any other agent have that agent's kind in front, `codex:01a0…`. Only this file writes such a name or takes
 * one apart. An older server or plugin knows nothing of this, and takes every session for one of Claude's.
 *
 * The kinds are Orca's words. The names are the ones that Orca's own session history shows (AI_VAULT_AGENT_LABELS in its
 * source), so that people read the same name in both places. A kind that is not here yet goes by what Orca calls it.
 */
const NAMES = new Map(Object.entries({
  claude: 'Claude', codebuddy: 'CodeBuddy', qoder: 'Qoder', codex: 'Codex', hermes: 'Hermes', pi: 'Pi', omp: 'OMP', 'prime-agent': 'Prime Agent',
  cursor: 'Cursor', gemini: 'Gemini', antigravity: 'Antigravity', rovo: 'Rovo Dev', copilot: 'GitHub Copilot', opencode: 'OpenCode', opencode2: 'OpenCode 2',
  zcode: 'ZCode', grok: 'Grok', openclaw: 'OpenClaw', devin: 'Devin', droid: 'Droid', cline: 'Cline', kimi: 'Kimi', muse: 'Muse', jcode: 'Jcode', kiro: 'Kiro',
  dsh: 'DeepSeek Harness'
}))
const WITH_KIND = /^([a-z][a-z0-9-]*):(.+)$/

/** @param {string} kind @returns {{ kind: string, name: string }} */
export const agentOf = (kind) => ({ kind, name: NAMES.get(kind) ?? kind })
export const CLAUDE = agentOf('claude')
/** The kinds of all others that are known here. */
export const OTHERS = [...NAMES.keys()].filter((kind) => kind !== CLAUDE.kind)

/** Why the sessions of an agent cannot be shared, whatever computer they are on; '' for one that can be: those of all that have a name here are read, see sessions.mjs. @param {string} kind */
export const whyNotRead = (kind) => (NAMES.has(kind) ? '' : '插件还不认识这种会话')

/** @param {{ kind: string }} agent */
export const isClaude = ({ kind }) => kind === CLAUDE.kind

/**
 * Those whose past sessions Orca can go on with in one of its chats (CLI_CONVERSATION_ADOPTING_AGENTS of
 * structured-agent-cli-conversation-adoption.ts in its source). Whether it can with a session, Orca itself is asked at the
 * time: by this goes only what people read before that, and that nothing is added to Orca for one that it will not open.
 */
const GO_ON_IN_CHATS = new Set([CLAUDE.kind, 'codex', 'antigravity', 'copilot', 'droid', 'dsh', 'grok', 'hermes', 'kimi', 'omp', 'opencode', 'opencode2', 'pi'])
/** @param {{ kind: string }} agent */
export const goesOnInChat = ({ kind }) => GO_ON_IN_CHATS.has(kind)

/**
 * @param {{ kind: string }} agent
 * @param {string} id what the session is called in that agent's own files
 */
export const sourceIdOf = (agent, id) => (isClaude(agent) ? id : `${agent.kind}:${id}`)

/** @param {string} sourceId @returns {{ agent: { kind: string, name: string }, id: string }} the same taken apart */
export function sourceOf(sourceId) {
  const [, kind, id] = WITH_KIND.exec(sourceId) ?? []
  return kind ? { agent: agentOf(kind), id } : { agent: CLAUDE, id: sourceId }
}
