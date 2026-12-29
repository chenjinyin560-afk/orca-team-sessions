/** The mark of an agent in front of a line, for a session with it. While it runs, something goes round it. */
import type { Agent } from '../../protocol'
import { html } from '../lib/preact-htm.mjs'
import { AgentMark } from '../parts/agent-marks'

export function AgentLead({ agent, isRunning = false }: { agent: Agent; isRunning?: boolean }) {
  const words = isRunning ? `${agent.name}，正在运行` : agent.name
  return html`<span class=${`tool u-agent ${isRunning ? 'u-runs' : ''}`} role="img" aria-label=${words} title=${words}><${AgentMark} agent=${agent} /></span>`
}
