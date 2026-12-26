import { isClaude, OTHERS, sourceOf } from '../host/agents.mjs'
import { BLOCKS } from './blocks.mjs'
import { Refusal } from './http.mjs'

/**
 * What the server can do beyond what the released one did comes in blocks, and each has a name here. Whoever runs the
 * server turns one off by itself while it runs, with `node server/switch.mjs off <name>`: its routes are not there
 * then, as on a server from before there was that block, and a plugin that asks what the server can do does not
 * offer what needs them. What a block decided before still holds, and what it does to keep people safe goes on.
 *
 * Each agent but Claude has a block with its name, which has that agent's sessions shared like Claude's. While it is off,
 * no more of them are shared, nobody writes into those that are, and nothing more of them is taken in. What is stored can be
 * read as before by whoever may, and is brought up to date once it is on again.
 *
 * Those with a folder of their own are in `blocks.mjs`.
 */
export const FEATURES = ['safety', 'queue', ...BLOCKS.map(({ name }) => name), ...OTHERS]

/** What it can do besides, that nobody turns off: `earlier`, take in a session as far as it was said last, and what was said before in pieces. */
export const CAN = ['earlier']

/** @param {import('./store.mjs').Store} store */
export function createFeatures(store) {
  // For every login, also that of a computer: each program has to know what it can ask for. What is turned off is told, too:
  // a program that finds a block in neither knows that this server is from before it.
  const routes = [['GET', '/api/features', {}, () => ({ features: FEATURES.filter((name) => !isOff(name)), off: FEATURES.filter(isOff), can: CAN })]]
  return { routes, isOff, optionsOf, requireTaken }

  function isOff(name) {
    return store.featuresOff().includes(name)
  }

  /** What every route of a block has among its options: it is not there while the block is turned off. */
  function optionsOf(name) {
    return { off: () => isOff(name) }
  }

  /** Whether the server takes sessions of its agent now. */
  function isTaken(sourceId) {
    const { agent } = sourceOf(sourceId)
    return isClaude(agent) || (FEATURES.includes(agent.kind) && !isOff(agent.kind))
  }

  /**
   * Refuses whatever adds to a session, or lets more people at it, when it does not. What takes something away goes on.
   * @param {string} [then] what follows for whoever reads it, as the end of the sentence; without it, it is about what a computer brings
   */
  function requireTaken(sourceId, then) {
    if (isTaken(sourceId)) return
    const { name } = sourceOf(sourceId).agent
    throw new Refusal(409, 'agent_off', then ? `管理员关掉了 ${name} 会话的共享，${then}` : `团队服务器现在不收 ${name} 的会话`)
  }
}
