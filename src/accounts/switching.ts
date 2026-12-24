/**
 * Another account for an agent. That is Orca's to do, with its own command (`orca account select`): the chats of Claude and
 * Codex go on with it from the next message on; of what is open in terminals, Orca asks in its own window whether to begin
 * them anew. What had stopped because the account before was used up is told to go on, as Orca's window offers it as well.
 */
import { askOrca } from '../orca-command'
import { askRuntime } from '../orca-runtime'
import { listIn, numberIn, recordIn, textIn } from './unknown'

/** Whose sessions follow, and whose stopped ones Orca can have go on (`accounts.usageLimitedAgents` in its source). */
const FOLLOWS = ['claude', 'codex']
const GOES_ON = ['claude', 'codex', 'antigravity']
/** To look for them, and to have them go on: each is started anew for it. With the choosing before that, the panel is still waiting for the answer. */
const [LOOK_LIMIT, GO_LIMIT] = [10_000, 25_000]

export const follows = (agent: string): boolean => FOLLOWS.includes(agent)

export async function chooseAccount(agent: string, accountId: string | null): Promise<void> {
  await askOrca('account', 'select', '--agent', agent, '--account', accountId ?? 'system')
}

/** @returns how many go on. Where Orca is set to do that by itself, or is too old for it, there is nothing to do here */
export async function goOnWith(agent: string, accountId: string | null, log: (line: string) => void): Promise<number> {
  if (!GOES_ON.includes(agent)) return 0
  try {
    const params = { provider: agent, accountId }
    const { action, switchedAt, agents } = recordIn(await askRuntime('accounts.usageLimitedAgents', params, LOOK_LIMIT))
    const cutIds = listIn(agents).map(recordIn).filter(({ eligible }) => eligible === true).map(({ cutId }) => textIn(cutId)).filter(Boolean)
    if (action !== 'offer' || cutIds.length === 0 || !numberIn(switchedAt)) return 0
    await askRuntime('accounts.continueLimitedAgents', { ...params, switchedAt, cutIds }, GO_LIMIT)
    return cutIds.length
  } catch (error) {
    log(`换了账号，没能让停在上限的会话接着做：${(error as Error).message}`)
    return 0
  }
}
